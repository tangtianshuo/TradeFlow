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
import { OutboxService } from '../../../worker/outbox.service'
import { NotificationService } from '../../notification/notification.service'
import {
  AI_APPROVAL_KIND_CODE_EXEC,
  AI_APPROVAL_KIND_TASK_REPORT,
  AI_APPROVAL_STATUS,
  AI_APPROVAL_TIMEOUT_HOURS,
  AI_OUTBOX_TASKS,
  AI_TASK_RUN_KEY_PREFIX,
  AI_TASK_STATUS,
} from '../ai.constants'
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
    private readonly outboxService: OutboxService,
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

      const kind = approval.actionSnapshot?.kind === AI_APPROVAL_KIND_CODE_EXEC
        ? AI_APPROVAL_KIND_CODE_EXEC
        : AI_APPROVAL_KIND_TASK_REPORT
      if (kind === AI_APPROVAL_KIND_CODE_EXEC) {
        // 脚本审批：批准 = 任务回 RUNNING 并入队 resume（loop 以恢复模式重入，命中已批准脚本后执行）；
        // 拒绝 = 任务取消（脚本不可执行，主人诉求已在事件流留痕）
        if (approved) {
          task.status = AI_TASK_STATUS.RUNNING
          task.finishedAt = null
          await manager.getRepository(AiTaskEntity).save(task)
          await this.outboxService.enqueue(
            {
              taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
              idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${task.id}:resume:${approval.id}`,
              connectionKey: `ai-worker:${task.workerId}`,
              payload: { taskId: task.id, action: 'resume' },
            },
            manager,
          )
        }
        else {
          task.status = AI_TASK_STATUS.CANCELLED
          task.finishedAt = approval.decidedAt
          await manager.getRepository(AiTaskEntity).save(task)
        }
      }
      else {
        // 任务产出收尾：批准采纳产出（快照中带回 resultSummary），拒绝取消
        task.status = approved ? AI_TASK_STATUS.COMPLETED : AI_TASK_STATUS.CANCELLED
        task.finishedAt = approval.decidedAt
        if (approved && !task.resultSummary) {
          const snapshotSummary = approval.actionSnapshot.resultSummary
          task.resultSummary = typeof snapshotSummary === 'string' ? snapshotSummary : null
        }
        await manager.getRepository(AiTaskEntity).save(task)
      }

      await this.taskService.appendEvent(task.id, {
        approvalId: approval.id,
        kind,
        action: dto.action,
        approverId: operatorId,
        comment: approval.comment,
        message: kind === AI_APPROVAL_KIND_CODE_EXEC
          ? (approved ? '脚本已批准，任务恢复执行' : '脚本被拒绝，任务已取消')
          : null,
      }, 'approval', manager)
      await this.taskService.recordState(task, manager, approval)
    })
  }

  /** 查任务内已批准且未消费的脚本审批（脚本哈希匹配）：resume 后 run_script 再次调用时命中即执行。
   * 单任务审批单个位数，按 taskId+status 查后内存过滤快照字段，避免 jsonb 表达式查询 */
  async findApprovedScript(taskId: string, scriptHash: string, language: string): Promise<AiApprovalEntity | null> {
    const list = await this.approvalRepository.find({ where: { taskId, status: AI_APPROVAL_STATUS.APPROVED } })
    return list.find(item =>
      item.actionSnapshot?.kind === AI_APPROVAL_KIND_CODE_EXEC
      && item.actionSnapshot?.scriptHash === scriptHash
      && item.actionSnapshot.language === language
      && !item.actionSnapshot?.consumedAt,
    ) ?? null
  }

  /** 查任务内最新一笔已批准且未消费的脚本审批（resume 恢复提示注入脚本全文用） */
  async findLatestApprovedScript(taskId: string): Promise<AiApprovalEntity | null> {
    const list = await this.approvalRepository.find({ where: { taskId, status: AI_APPROVAL_STATUS.APPROVED } })
    return list
      .filter(item => item.actionSnapshot?.kind === AI_APPROVAL_KIND_CODE_EXEC && !item.actionSnapshot?.consumedAt)
      .sort((a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0))[0] ?? null
  }

  /** 标记脚本审批已消费（脚本已实际进入沙箱）；已被消费时返回 false。
   * loop 内工具顺序执行且 resume 单飞，find-then-save 的并发窗口不构成实际竞争 */
  async consumeApprovedScript(approvalId: string): Promise<boolean> {
    const approval = await this.approvalRepository.findOne({ where: { id: approvalId } })
    if (approval?.status !== AI_APPROVAL_STATUS.APPROVED || approval.actionSnapshot?.consumedAt != null)
      return false
    approval.actionSnapshot = { ...approval.actionSnapshot, consumedAt: new Date().toISOString() }
    await this.approvalRepository.save(approval)
    return true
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
      await this.taskService.recordState(task, manager, approval)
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
        await this.taskService.recordState(task, manager, current)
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
