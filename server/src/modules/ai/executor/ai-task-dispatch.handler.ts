/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务派发 Outbox 处理器（ai.task.dispatch）：领取任务执行 agent loop，
 * 异常统一置任务失败终态并返回 succeeded（防 Outbox 自动重试重跑烧 token）
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { AgentLoopService } from './agent-loop.service'
import { AiOrchestratorService } from './ai-orchestrator.service'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { AI_OUTBOX_TASKS, AI_TASK_STATUS } from '../ai.constants'
import { AiApprovalService } from '../approval/approval.service'
import { AiChatService } from '../chat/chat.service'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiStreamService } from '../stream/ai-stream.service'
import { AiTaskService } from '../task/task.service'

@Injectable()
export class AiTaskDispatchHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(AiTaskDispatchHandler.name)
  readonly taskType = AI_OUTBOX_TASKS.TASK_DISPATCH

  constructor(
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    private readonly taskService: AiTaskService,
    private readonly agentLoopService: AgentLoopService,
    private readonly streamService: AiStreamService,
    private readonly approvals: AiApprovalService,
    private readonly chatService: AiChatService,
    private readonly orchestrator: AiOrchestratorService,
  ) {}

  async handle(outboxTask: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = outboxTask.payload as { taskId?: unknown, action?: unknown }
    if (payload?.action === 'expire')
      return { outcome: 'succeeded', result: { scanned: await this.approvals.expirePending() } }
    const taskId = typeof payload?.taskId === 'string' ? payload.taskId : ''
    const action = payload?.action === 'resume' ? 'resume' : payload?.action === 'orchestrate' ? 'orchestrate' : 'run'
    if (!taskId)
      throw new Error('AI 任务派发载荷缺少 taskId')

    try {
      return await this.dispatch(outboxTask, taskId, action)
    }
    finally {
      // 编排唤醒链（阶段二·子阶段 C）：子任务终态后推进串行派发 / 入队父任务汇总；
      // 非子任务 findOne 无 parent 直接返回，任何结局（含失败兜底）都必须推进
      try {
        await this.orchestrator.onChildSettled(taskId)
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        this.logger.warn(`编排唤醒链推进失败 [taskId=${taskId}]：${message}`)
      }
    }
  }

  private async dispatch(outboxTask: OutboxTaskEntity, taskId: string, action: 'run' | 'resume' | 'orchestrate'): Promise<OutboxTaskOutcome> {
    const task = await this.taskRepository.findOne({ where: { id: taskId } })
    if (!task) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '任务不存在或已删除' } }
    }

    // 恢复执行（阶段二·子阶段 A 启用）：脚本审批批准侧已把任务转回 RUNNING，以恢复模式重入 loop
    if (action === 'resume') {
      try {
        const { status } = await this.agentLoopService.run(taskId, { resume: true })
        this.logger.log(`AI 任务恢复执行完成 [taskId=${taskId}, status=${status}]`)
        await this.notifyOwner(taskId, status, status === AI_TASK_STATUS.AWAITING_APPROVAL ? '任务待主人审批' : '任务已结束')
        return { outcome: 'succeeded', result: { taskId, status, resumed: true } }
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        if (!await this.taskService.failInterrupted(taskId, message))
          return { outcome: 'succeeded', result: { skipped: true, reason: '任务已结束或不可恢复' } }
        await this.notifyOwner(taskId, AI_TASK_STATUS.FAILED, `任务恢复执行失败：${message.slice(0, 60)}`)
        this.logger.warn(`AI 任务恢复执行失败，已置为失败终态 [taskId=${taskId}]：${message}`)
        return { outcome: 'succeeded', result: { taskId, status: AI_TASK_STATUS.FAILED, error: message } }
      }
    }

    // 编排汇总（阶段二·子阶段 C）：子任务全部终态后唤醒链入队——重放 / 非挂起态直接跳过
    if (action === 'orchestrate') {
      if (task.status !== AI_TASK_STATUS.RUNNING || task.finishedAt)
        return { outcome: 'succeeded', result: { skipped: true, reason: '任务不在挂起等待态，跳过汇总' } }
      try {
        const { status } = await this.agentLoopService.run(taskId, { orchestrate: true })
        this.logger.log(`AI 任务编排汇总完成 [taskId=${taskId}, status=${status}]`)
        await this.notifyOwner(taskId, status, status === AI_TASK_STATUS.AWAITING_APPROVAL ? '任务待主人审批' : '任务已结束')
        return { outcome: 'succeeded', result: { taskId, status, orchestrated: true } }
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        if (!await this.taskService.failInterrupted(taskId, message))
          return { outcome: 'succeeded', result: { skipped: true, reason: '任务已结束，汇总失败不再迁移' } }
        await this.notifyOwner(taskId, AI_TASK_STATUS.FAILED, `任务汇总失败：${message.slice(0, 60)}`)
        this.logger.warn(`AI 任务编排汇总失败，已置为失败终态 [taskId=${taskId}]：${message}`)
        return { outcome: 'succeeded', result: { taskId, status: AI_TASK_STATUS.FAILED, error: message } }
      }
    }

    if (task.status === AI_TASK_STATUS.PLANNING || task.status === AI_TASK_STATUS.RUNNING) {
      const lease = await this.taskRepository.manager.getRepository(OutboxTaskEntity).findOne({ where: { id: outboxTask.id } })
      if (!lease?.leaseOwner || lease.leaseOwner !== outboxTask.leaseOwner)
        return { outcome: 'succeeded', result: { skipped: true } }
      const reason = '执行中断后任务重新被领取，已停止自动重跑，请核查并重新派单'
      if (await this.taskService.failInterrupted(taskId, reason))
        await this.notifyOwner(taskId, AI_TASK_STATUS.FAILED, reason)
      return { outcome: 'succeeded', result: { interrupted: true } }
    }

    // 终态任务不重跑（Outbox 重放幂等保护）
    if (task.status !== AI_TASK_STATUS.DRAFT) {
      return { outcome: 'succeeded', result: { skipped: true, reason: `任务状态为 ${task.status}，跳过执行` } }
    }

    try {
      const { status } = await this.agentLoopService.run(taskId)
      this.logger.log(`AI 任务执行完成 [taskId=${taskId}, status=${status}]`)
      await this.notifyOwner(taskId, status, status === AI_TASK_STATUS.AWAITING_APPROVAL ? '任务待主人审批' : '任务已结束')
      return { outcome: 'succeeded', result: { taskId, status } }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      // 失败终态收口：模型失败 / 超限熔断均不自动重试，由主人重新派单；
      // 仅执行中状态可落失败终态（DRAFT 等异常残留态不强行迁移，防 catch 内二次抛错）
      if (!await this.taskService.failInterrupted(taskId, message))
        return { outcome: 'succeeded', result: { skipped: true, reason: '任务已结束或未领取' } }
      await this.notifyOwner(taskId, AI_TASK_STATUS.FAILED, `任务失败：${message.slice(0, 60)}`)
      this.logger.warn(`AI 任务执行失败，已置为失败终态 [taskId=${taskId}]：${message}`)
      return { outcome: 'succeeded', result: { taskId, status: AI_TASK_STATUS.FAILED, error: message } }
    }
  }

  /** 任务状态 SSE 通知（推给员工主人；离线静默）；来源会话的任务回贴群聊 */
  private async notifyOwner(taskId: string, status: number, summary: string): Promise<void> {
    const task = await this.taskRepository.findOne({ where: { id: taskId } })
    if (!task)
      return
    const worker = await this.workerRepository.findOne({ where: { id: task.workerId } })
    if (!worker)
      return
    this.streamService.publish(worker.ownerUserId, {
      type: status === AI_TASK_STATUS.AWAITING_APPROVAL ? 'approval.pending' : 'task.changed',
      taskId,
      summary,
    })

    // 群聊派单的任务：终态回贴会话（worker 结果摘要 + 状态通知）
    if (task.conversationId) {
      const outcome = status === AI_TASK_STATUS.COMPLETED
        ? task.resultSummary ?? ''
        : status === AI_TASK_STATUS.FAILED
          ? task.lastError ?? ''
          : ''
      await this.chatService.appendTaskOutcome(task.conversationId, task.workerId, status, outcome)
    }
  }
}
