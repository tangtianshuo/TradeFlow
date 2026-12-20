/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 审批服务：待审列表、决议（批准=任务完成采纳产出 / 拒绝=任务取消）与冻结侧建单
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, LessThanOrEqual } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { NotificationService } from '../../notification/notification.service'
import { AI_APPROVAL_STATUS, AI_APPROVAL_TIMEOUT_HOURS, AI_TASK_STATUS } from '../ai.constants'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { AiTaskService } from '../task/task.service'
import type { ApprovalHandleDto, ApprovalPageDto, ApprovalVo } from './dto/approval.dto'

@Injectable()
export class AiApprovalService {
  constructor(
    @InjectRepository(AiApprovalEntity)
    private readonly approvalRepository: Repository<AiApprovalEntity>,
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    private readonly taskService: AiTaskService,
    private readonly notifications: NotificationService,
  ) {}

  /** 分页查询审批单（默认查待审） */
  async getPage(dto: ApprovalPageDto, ownerUserId: string): Promise<PageResult<ApprovalVo>> {
    const qb = this.approvalRepository
      .createQueryBuilder('approval')
      .innerJoin(AiWorkerEntity, 'worker', 'worker.id = approval.workerId AND worker.ownerUserId = :ownerUserId', { ownerUserId })
      .orderBy('approval.createTime', 'ASC')

    qb.andWhere('approval.status = :status', { status: dto.status ?? AI_APPROVAL_STATUS.PENDING })
    if (dto.workerId)
      qb.andWhere('approval.workerId = :workerId', { workerId: dto.workerId })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const taskIds = [...new Set(list.map(item => item.taskId))]
    const tasks = taskIds.length > 0
      ? await this.taskRepository.find({ where: { id: In(taskIds) } })
      : []
    const taskMap = new Map(tasks.map(task => [task.id, task]))
    const workerNames = await this.loadWorkerNames(list.map(item => item.workerId))

    return {
      list: list.map(item => this.toVo(
        item,
        taskMap.get(item.taskId)?.title ?? '',
        workerNames.get(item.workerId) ?? '',
      )),
      total,
    }
  }

  /** 决议审批：批准 = 任务完成（采纳产出）；拒绝 = 任务取消 */
  async handle(id: string, dto: ApprovalHandleDto, operatorId: string): Promise<void> {
    const original = await this.approvalRepository.findOne({ where: { id } })
    if (!original) {
      throw businessError(AiErrorCode.APPROVAL_NOT_EXISTS.message, { code: AiErrorCode.APPROVAL_NOT_EXISTS })
    }
    await this.taskService.assertOwner(original.workerId, operatorId)
    await this.taskService.withLockedTask(original.taskId, async (task, manager) => {
      const approvals = manager.getRepository(AiApprovalEntity)
      const approval = await approvals.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })
      if (approval?.status !== AI_APPROVAL_STATUS.PENDING || approval.createTime.getTime() <= Date.now() - AI_APPROVAL_TIMEOUT_HOURS * 3600000) {
        throw businessError(AiErrorCode.APPROVAL_STATUS_INVALID.message, { code: AiErrorCode.APPROVAL_STATUS_INVALID })
      }

      if (task.status !== AI_TASK_STATUS.AWAITING_APPROVAL) {
        throw businessError(AiErrorCode.TASK_STATUS_INVALID.message, { code: AiErrorCode.TASK_STATUS_INVALID })
      }

      const approved = dto.action === 'approve'
      approval.status = approved ? AI_APPROVAL_STATUS.APPROVED : AI_APPROVAL_STATUS.REJECTED
      approval.approverId = operatorId
      approval.decidedAt = new Date()
      approval.comment = dto.comment?.trim() ?? null
      await approvals.save(approval)

      // 任务收尾：批准采纳产出（快照中带回 resultSummary），拒绝取消
      task.status = approved ? AI_TASK_STATUS.COMPLETED : AI_TASK_STATUS.CANCELLED
      task.finishedAt = new Date()
      if (approved && !task.resultSummary) {
        const snapshotSummary = approval.actionSnapshot.resultSummary
        task.resultSummary = typeof snapshotSummary === 'string' ? snapshotSummary : null
      }
      await manager.getRepository(AiTaskEntity).save(task)

      await this.taskService.appendEvent(task.id, {
        approvalId: approval.id,
        action: dto.action,
        approverId: operatorId,
        comment: approval.comment,
      }, 'approval', manager)
    })
  }

  /** 冻结侧建单（executor 触达待审产出时调用）：任务进入待审批 + 事件留痕 */
  async createPending(taskId: string, workerId: string, actionSnapshot: Record<string, unknown>, screenshotRef?: string | null): Promise<string> {
    return this.taskService.withLockedTask(taskId, async (task, manager) => {
      if (task.status !== AI_TASK_STATUS.RUNNING || task.workerId !== workerId)
        throw businessError(AiErrorCode.TASK_STATUS_INVALID.message, { code: AiErrorCode.TASK_STATUS_INVALID })
      const approvals = manager.getRepository(AiApprovalEntity)
      task.status = AI_TASK_STATUS.AWAITING_APPROVAL
      task.finishedAt = null
      await manager.getRepository(AiTaskEntity).save(task)
      const approval = await approvals.save(
        approvals.create({
          taskId,
          workerId,
          actionSnapshot,
          screenshotRef: screenshotRef ?? null,
          status: AI_APPROVAL_STATUS.PENDING,
        }),
      )
      await this.taskService.appendEvent(taskId, { approvalId: approval.id, message: '产出待主人审批' }, 'system', manager)
      return approval.id
    })
  }

  async expirePending() {
    const cutoff = new Date(Date.now() - AI_APPROVAL_TIMEOUT_HOURS * 3600000)
    const due = await this.approvalRepository.find({
      where: { status: AI_APPROVAL_STATUS.PENDING, createTime: LessThanOrEqual(cutoff) },
      order: { createTime: 'ASC' }, take: 200,
    })
    for (const item of due) {
      await this.taskService.withLockedTask(item.taskId, async (task, manager) => {
        const approvals = manager.getRepository(AiApprovalEntity)
        const current = await approvals.findOne({ where: { id: item.id }, lock: { mode: 'pessimistic_write' } })
        if (current?.status !== AI_APPROVAL_STATUS.PENDING)
          return
        current.status = AI_APPROVAL_STATUS.EXPIRED
        current.decidedAt = new Date()
        await approvals.save(current)
        if (task.status !== AI_TASK_STATUS.AWAITING_APPROVAL)
          return
        task.status = AI_TASK_STATUS.CANCELLED
        task.finishedAt = current.decidedAt
        await manager.getRepository(AiTaskEntity).save(task)
        const summary = '审批超过 24 小时，任务已自动取消'
        await this.taskService.appendEvent(task.id, { approvalId: item.id, message: summary }, 'system', manager)
        const worker = await manager.getRepository(AiWorkerEntity).findOne({ where: { id: task.workerId } })
        if (worker) {
          await this.notifications.dispatchNotification({
            recipientUserId: worker.ownerUserId, eventType: 'ai.approval.expired', bizType: 'ai_task', bizId: task.id,
            title: 'AI 任务审批已过期', summary, deepLinkPath: '/ai/task', sendWecom: false,
          }, manager)
        }
      })
    }
    return due.length
  }

  /** 批量取员工名称 */
  private async loadWorkerNames(workerIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(workerIds)]
    if (unique.length === 0)
      return new Map()
    const workers = await this.workerRepository.find({ where: { id: In(unique) } })
    return new Map(workers.map(worker => [worker.id, worker.name]))
  }

  /** 白名单出参映射 */
  private toVo(approval: AiApprovalEntity, taskTitle: string, workerName: string): ApprovalVo {
    return {
      id: approval.id,
      taskId: approval.taskId,
      taskTitle,
      workerId: approval.workerId,
      workerName,
      actionSnapshot: approval.actionSnapshot,
      screenshotRef: approval.screenshotRef,
      status: approval.status,
      approverId: approval.approverId,
      decidedAt: approval.decidedAt,
      comment: approval.comment,
      createTime: approval.createTime,
    }
  }
}
