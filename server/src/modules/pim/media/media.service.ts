/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 图片转存队列管理服务：支持任务分页检索与失败任务的单条/批量 Outbox 重试入队
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, FindOptionsWhere, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { PimMediaTaskEntity } from '../entities/pim-media-task.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_MEDIA_FETCH_TASK_TYPE, PIM_MEDIA_TASK_STATUS } from '../pim.constants'
import type {
  MediaBatchRetryResultVo,
  MediaTaskBatchRetryDto,
  MediaTaskPageDto,
  MediaTaskVo,
} from './dto/media.dto'

@Injectable()
export class PimMediaService {
  constructor(
    @InjectRepository(PimMediaTaskEntity)
    private readonly mediaTaskRepository: Repository<PimMediaTaskEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly outboxService: OutboxService,
  ) {}

  /** 分页查询图片转存任务与失败原因 */
  async getPage(dto: MediaTaskPageDto): Promise<PageResult<MediaTaskVo>> {
    const where: FindOptionsWhere<PimMediaTaskEntity> = {}
    if (dto.status !== undefined)
      where.status = dto.status
    if (dto.batchId)
      where.batchId = dto.batchId
    if (dto.skuId)
      where.skuId = dto.skuId

    const [list, total] = await this.mediaTaskRepository.findAndCount({
      where,
      skip: (dto.pageNo - 1) * dto.pageSize,
      take: dto.pageSize,
      order: { createTime: 'DESC' },
    })

    return { list: list.map(task => this.toVo(task)), total }
  }

  /** 单条重试失败的图片任务（同事务重置为 PENDING 并重新入队 Outbox） */
  async retryOne(id: string): Promise<void> {
    const task = await this.mediaTaskRepository.findOne({ where: { id } })
    if (!task) {
      throw businessError(PimErrorCode.MEDIA_TASK_NOT_EXISTS.message, {
        code: PimErrorCode.MEDIA_TASK_NOT_EXISTS,
      })
    }
    if (task.status !== PIM_MEDIA_TASK_STATUS.FAILED) {
      throw businessError(PimErrorCode.MEDIA_TASK_RETRY_INVALID.message, {
        code: PimErrorCode.MEDIA_TASK_RETRY_INVALID,
      })
    }

    await this.dataSource.transaction(async (manager) => {
      await this.requeueTask(manager, task)
    })
  }

  /** 批量重试失败的图片任务（支持按 ids 或 batchId 筛选） */
  async batchRetry(dto: MediaTaskBatchRetryDto): Promise<MediaBatchRetryResultVo> {
    if ((!dto.ids || dto.ids.length === 0) && !dto.batchId) {
      throw businessError('请至少提供任务 ID 列表或导入批次 ID', {
        code: PimErrorCode.MEDIA_TASK_RETRY_INVALID,
      })
    }

    const where: FindOptionsWhere<PimMediaTaskEntity> = {
      status: PIM_MEDIA_TASK_STATUS.FAILED,
    }
    if (dto.ids && dto.ids.length > 0)
      where.id = In(dto.ids)
    if (dto.batchId)
      where.batchId = dto.batchId

    const tasks = await this.mediaTaskRepository.find({ where })
    if (tasks.length === 0)
      return { retriedCount: 0 }

    await this.dataSource.transaction(async (manager) => {
      for (const task of tasks)
        await this.requeueTask(manager, task)
    })

    return { retriedCount: tasks.length }
  }

  private async requeueTask(manager: EntityManager, task: PimMediaTaskEntity): Promise<void> {
    const mediaRepo = manager.getRepository(PimMediaTaskEntity)
    const nextRetryCount = task.retryCount + 1

    const { task: outboxTask } = await this.outboxService.enqueue(
      {
        taskType: PIM_MEDIA_FETCH_TASK_TYPE,
        idempotencyKey: `pim:media:${task.id}:v${nextRetryCount}`,
        payload: {
          mediaTaskId: task.id,
          skuId: task.skuId,
          sourceUrl: task.sourceUrl,
        },
        connectionKey: null,
        isOutbound: false,
      },
      manager,
    )

    task.retryCount = nextRetryCount
    task.status = PIM_MEDIA_TASK_STATUS.PENDING
    task.lastError = null
    task.outboxTaskId = outboxTask.id
    await mediaRepo.save(task)
  }

  private toVo(task: PimMediaTaskEntity): MediaTaskVo {
    return {
      id: task.id,
      batchId: task.batchId,
      skuId: task.skuId,
      sourceUrl: task.sourceUrl,
      targetStorageKey: task.targetStorageKey,
      status: task.status,
      retryCount: task.retryCount,
      lastError: task.lastError,
      outboxTaskId: task.outboxTaskId,
      createTime: task.createTime,
      updateTime: task.updateTime,
    }
  }
}
