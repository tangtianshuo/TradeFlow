/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Outbox 异常队列运维服务：提供状态可观测查询、分页/详情脱敏检索及安全的重放/取消/批量取消操作
 */
import { Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { FindOptionsWhere, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxTaskEntity, OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import { OutboxService } from '../../../worker/outbox.service'
import { SystemErrorCode } from '../error-codes'
import type {
  OutboxBatchCancelDto,
  OutboxBatchCancelResultVo,
  OutboxStatusVo,
  OutboxTaskDetailVo,
  OutboxTaskPageDto,
  OutboxTaskVo,
} from './dto/outbox-ops.dto'

const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|credential|authorization|cookie|apikey|api_key|privatekey|private_key|accesskey|access_key/i

const CANCELLABLE_STATUSES: readonly OutboxTaskStatus[] = [
  OutboxTaskStatus.PENDING,
  OutboxTaskStatus.UNKNOWN,
  OutboxTaskStatus.DEAD,
]

const REPLAYABLE_STATUSES: readonly OutboxTaskStatus[] = [
  OutboxTaskStatus.DEAD,
  OutboxTaskStatus.UNKNOWN,
]

@Injectable()
export class OutboxOpsService {
  private readonly logger = new Logger(OutboxOpsService.name)

  constructor(
    @InjectRepository(OutboxTaskEntity)
    private readonly taskRepo: Repository<OutboxTaskEntity>,
    private readonly outboxService: OutboxService,
    private readonly configService: ConfigService,
  ) {}

  /** 查询 PAUSE_OUTBOUND 开关状态、各状态积压计数及最早待处理/异常时间戳 */
  async getStatus(): Promise<OutboxStatusVo> {
    const pauseOutbound = this.configService.get<boolean>('worker.pauseOutbound') ?? false
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000)

    const raw = await this.taskRepo
      .createQueryBuilder('t')
      .select('COUNT(*) FILTER (WHERE t.status = :pending)', 'pending')
      .addSelect('COUNT(*) FILTER (WHERE t.status = :processing)', 'processing')
      .addSelect('COUNT(*) FILTER (WHERE t.status = :unknown)', 'unknown')
      .addSelect('COUNT(*) FILTER (WHERE t.status = :dead)', 'dead')
      .addSelect('COUNT(*) FILTER (WHERE t.status = :succeeded AND t.resolvedAt >= :since24h)', 'succeeded24h')
      .addSelect('COUNT(*) FILTER (WHERE t.status = :cancelled AND t.resolvedAt >= :since24h)', 'cancelled24h')
      .addSelect('MIN(t.createTime) FILTER (WHERE t.status = :pending)', 'oldestPendingAt')
      .addSelect('MIN(t.updateTime) FILTER (WHERE t.status IN (:...exceptionStatuses))', 'oldestExceptionAt')
      .setParameters({
        pending: OutboxTaskStatus.PENDING,
        processing: OutboxTaskStatus.PROCESSING,
        unknown: OutboxTaskStatus.UNKNOWN,
        dead: OutboxTaskStatus.DEAD,
        succeeded: OutboxTaskStatus.SUCCEEDED,
        cancelled: OutboxTaskStatus.CANCELLED,
        exceptionStatuses: [OutboxTaskStatus.UNKNOWN, OutboxTaskStatus.DEAD],
        since24h,
      })
      .getRawOne<Record<string, unknown>>()

    return {
      pauseOutbound,
      counts: {
        pending: Number(raw?.pending ?? 0),
        processing: Number(raw?.processing ?? 0),
        unknown: Number(raw?.unknown ?? 0),
        dead: Number(raw?.dead ?? 0),
        succeeded24h: Number(raw?.succeeded24h ?? 0),
        cancelled24h: Number(raw?.cancelled24h ?? 0),
      },
      oldestPendingAt: this.toTimestampMs(raw?.oldestPendingAt),
      oldestExceptionAt: this.toTimestampMs(raw?.oldestExceptionAt),
    }
  }

  /** 分页查询 Outbox 任务（支持多维筛选，payload 脱敏） */
  async getPage(dto: OutboxTaskPageDto): Promise<PageResult<OutboxTaskVo>> {
    const where: FindOptionsWhere<OutboxTaskEntity> = {}
    const statusFilter = this.resolveStatusFilter(dto.status, dto.statuses)
    if (statusFilter !== undefined)
      where.status = statusFilter
    if (dto.taskType !== undefined)
      where.taskType = dto.taskType
    if (dto.connectionKey !== undefined)
      where.connectionKey = dto.connectionKey
    if (dto.isOutbound !== undefined)
      where.isOutbound = dto.isOutbound
    if (dto.idempotencyKey !== undefined)
      where.idempotencyKey = dto.idempotencyKey

    const [list, total] = await this.taskRepo.findAndCount({
      where,
      skip: (dto.pageNo - 1) * dto.pageSize,
      take: dto.pageSize,
      order: { updateTime: 'DESC', createTime: 'DESC' },
    })

    return {
      list: list.map(task => this.toVo(task)),
      total,
    }
  }

  /** 查看任务详情（payload 脱敏，完整保留 lastError 与租约信息） */
  async getDetail(id: string): Promise<OutboxTaskDetailVo> {
    const task = await this.getExistsTask(id)
    return this.toVo(task)
  }

  /** 人工核查后重放 DEAD / UNKNOWN 任务 */
  async replayTask(id: string, operatorId: string): Promise<void> {
    const task = await this.getExistsTask(id)
    if (!REPLAYABLE_STATUSES.includes(task.status)) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.message, {
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID,
      })
    }

    const updated = await this.outboxService.replayTask(id)
    if (!updated) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.message, {
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID,
      })
    }

    this.logger.log(`操作人 ${operatorId} 重放 Outbox 任务 ${id}（原状态 ${task.status}）`)
  }

  /** 人工取消 PENDING / DEAD / UNKNOWN 任务（强制填写原因） */
  async cancelTask(id: string, reason: string, operatorId: string): Promise<void> {
    const trimmedReason = reason?.trim()
    if (!trimmedReason) {
      throw businessError(SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED.message, {
        code: SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED,
      })
    }

    const task = await this.getExistsTask(id)
    if (!CANCELLABLE_STATUSES.includes(task.status)) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.message, {
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID,
      })
    }

    const auditReason = `操作人(${operatorId}): ${trimmedReason}`
    const updated = await this.outboxService.cancelTask(id, auditReason)
    if (!updated) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.message, {
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID,
      })
    }

    this.logger.log(`操作人 ${operatorId} 取消 Outbox 任务 ${id}，原因：${trimmedReason}`)
  }

  /** 批量取消历史待发或异常任务（用于恢复演练清理） */
  async batchCancelTasks(dto: OutboxBatchCancelDto, operatorId: string): Promise<OutboxBatchCancelResultVo> {
    const trimmedReason = dto.reason?.trim()
    if (!trimmedReason) {
      throw businessError(SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED.message, {
        code: SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED,
      })
    }

    const hasIds = Array.isArray(dto.ids) && dto.ids.length > 0
    const hasFilter = (
      dto.status !== undefined
      || dto.taskType !== undefined
      || dto.connectionKey !== undefined
      || dto.isOutbound !== undefined
      || dto.createdBefore !== undefined
    )
    if (!hasIds && !hasFilter)
      throw businessError('批量取消必须指定任务 ID 列表或至少一项筛选条件')

    if (dto.status !== undefined && !CANCELLABLE_STATUSES.includes(dto.status)) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.message, {
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID,
      })
    }

    const now = new Date()
    const qb = this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.CANCELLED,
        lastError: `操作人(${operatorId}): ${trimmedReason}`,
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: now,
        updater: operatorId,
      })
      .where('deleted_at IS NULL AND status IN (:...allowedStatuses)', {
        allowedStatuses: CANCELLABLE_STATUSES,
      })

    if (hasIds)
      qb.andWhere('id IN (:...ids)', { ids: dto.ids })
    if (dto.status !== undefined)
      qb.andWhere('status = :status', { status: dto.status })
    if (dto.taskType !== undefined)
      qb.andWhere('task_type = :taskType', { taskType: dto.taskType })
    if (dto.connectionKey !== undefined)
      qb.andWhere('connection_key = :connectionKey', { connectionKey: dto.connectionKey })
    if (dto.isOutbound !== undefined)
      qb.andWhere('is_outbound = :isOutbound', { isOutbound: dto.isOutbound })
    if (dto.createdBefore !== undefined)
      qb.andWhere('create_time <= :createdBefore', { createdBefore: dto.createdBefore })

    const result = await qb.execute()
    const cancelledCount = result.affected ?? 0

    this.logger.log(`操作人 ${operatorId} 批量取消 Outbox 任务 ${cancelledCount} 条，原因：${trimmedReason}`)
    return { cancelledCount }
  }

  private async getExistsTask(id: string): Promise<OutboxTaskEntity> {
    const task = await this.taskRepo.findOne({ where: { id } })
    if (!task) {
      throw businessError(SystemErrorCode.OUTBOX_TASK_NOT_EXISTS.message, {
        code: SystemErrorCode.OUTBOX_TASK_NOT_EXISTS,
      })
    }
    return task
  }

  private resolveStatusFilter(
    status?: number,
    statuses?: number[],
  ): FindOptionsWhere<OutboxTaskEntity>['status'] | undefined {
    const merged = new Set<number>()
    if (status !== undefined)
      merged.add(status)
    if (statuses) {
      for (const item of statuses)
        merged.add(item)
    }
    if (merged.size === 0)
      return undefined
    if (merged.size === 1)
      return [...merged][0]
    return In([...merged]) as never
  }

  private toTimestampMs(value: unknown): number | null {
    if (value === null || value === undefined)
      return null
    const time = new Date(value as string | Date).getTime()
    return Number.isNaN(time) ? null : time
  }

  private toVo(task: OutboxTaskEntity): OutboxTaskVo {
    return {
      id: task.id,
      taskType: task.taskType,
      idempotencyKey: task.idempotencyKey,
      connectionKey: task.connectionKey,
      isOutbound: task.isOutbound,
      payload: this.sanitizePayload(task.payload) as Record<string, unknown>,
      status: task.status,
      attempts: task.attempts,
      maxAttempts: task.maxAttempts,
      nextRunAt: task.nextRunAt,
      leaseOwner: task.leaseOwner,
      leaseUntil: task.leaseUntil,
      lastError: task.lastError,
      result: task.result,
      resolvedAt: task.resolvedAt,
      createTime: task.createTime,
      updateTime: task.updateTime,
    }
  }

  private sanitizePayload(value: unknown): unknown {
    if (Array.isArray(value))
      return value.map(item => this.sanitizePayload(item))
    if (value !== null && typeof value === 'object') {
      const sanitized: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(value as Record<string, unknown>))
        sanitized[key] = SENSITIVE_KEY_PATTERN.test(key) ? '******' : this.sanitizePayload(entry)
      return sanitized
    }
    return value
  }
}
