/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务派发 Outbox 处理器（ai.task.dispatch）：领取任务执行 agent loop，
 * 异常统一置任务失败终态并返回 succeeded（防 Outbox 自动重试重跑烧 token）
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { AgentLoopService } from './agent-loop.service'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { CRM_AI_TRIAGE_STATUS } from '../../crm/crm.constants'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { AI_OUTBOX_TASKS, AI_TASK_STATUS } from '../ai.constants'
import { AiApprovalService } from '../approval/approval.service'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiTaskService } from '../task/task.service'

const INQUIRY_BIZ_REF_RE = /^inquiry:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

@Injectable()
export class AiTaskDispatchHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(AiTaskDispatchHandler.name)
  readonly taskType = AI_OUTBOX_TASKS.TASK_DISPATCH

  constructor(
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    private readonly taskService: AiTaskService,
    private readonly agentLoopService: AgentLoopService,
    private readonly approvals: AiApprovalService,
    @Optional()
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepository?: Repository<CrmInquiryEntity>,
  ) {}

  async handle(outboxTask: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const payload = outboxTask.payload as { taskId?: unknown, action?: unknown }
    if (payload?.action === 'expire')
      return { outcome: 'succeeded', result: { scanned: await this.approvals.expirePending() } }
    const taskId = typeof payload?.taskId === 'string' ? payload.taskId : ''
    const action = payload?.action === 'resume' ? 'resume' : payload?.action === 'orchestrate' ? 'orchestrate' : 'run'
    if (!taskId)
      throw new Error('AI 任务派发载荷缺少 taskId')

    const task = await this.taskRepository.findOne({ where: { id: taskId } })
    if (!task) {
      return { outcome: 'succeeded', result: { skipped: true, reason: '任务不存在或已删除' } }
    }

    if (action !== 'run' && (task.status !== AI_TASK_STATUS.RUNNING || task.finishedAt))
      return { outcome: 'succeeded', result: { skipped: true } }

    if (action === 'run' && (task.status === AI_TASK_STATUS.PLANNING || task.status === AI_TASK_STATUS.RUNNING)) {
      // 已有子任务说明规划事务已提交，重放初次派发不能把等待汇总的父任务置为失败。
      if (task.orchestration && task.status === AI_TASK_STATUS.RUNNING
        && await this.taskRepository.existsBy({ parentTaskId: task.id }))
        return { outcome: 'succeeded', result: { skipped: true } }
      const lease = await this.taskRepository.manager.getRepository(OutboxTaskEntity).findOne({ where: { id: outboxTask.id } })
      if (!lease?.leaseOwner || lease.leaseOwner !== outboxTask.leaseOwner)
        return { outcome: 'succeeded', result: { skipped: true } }
      const reason = '执行中断后任务重新被领取，已停止自动重跑，请核查并重新派单'
      await this.taskService.failInterrupted(taskId, reason)
      await this.markLinkedInquiryTriageFailed(task.bizRef)
      return { outcome: 'succeeded', result: { interrupted: true } }
    }

    // 终态任务不重跑（Outbox 重放幂等保护）
    if (action === 'run' && task.status !== AI_TASK_STATUS.DRAFT) {
      return { outcome: 'succeeded', result: { skipped: true, reason: `任务状态为 ${task.status}，跳过执行` } }
    }

    try {
      const { status } = await this.agentLoopService.run(taskId, {
        resume: action === 'resume', orchestrate: action === 'orchestrate',
      })
      // 终态兜底收口：若模型正常结束（COMPLETED/FAILED/CANCELLED）但未调用 save_inquiry_ai_triage，
      // 将仍滞留在 RUNNING(1) 的询盘收敛为 FAILED(3)，已置 READY(2) 的记录因条件不匹配保持不变；
      // 注意 AWAITING_APPROVAL 冻结态与编排等待态不触发。
      if (
        status === AI_TASK_STATUS.COMPLETED
        || status === AI_TASK_STATUS.FAILED
        || status === AI_TASK_STATUS.CANCELLED
      ) {
        await this.markLinkedInquiryTriageFailed(task.bizRef)
      }
      return { outcome: 'succeeded', result: { taskId, status, resumed: action === 'resume', orchestrated: action === 'orchestrate' } }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      // 失败终态收口：模型失败 / 超限熔断均不自动重试，由主人重新派单；
      // 仅执行中状态可落失败终态（DRAFT 等异常残留态不强行迁移，防 catch 内二次抛错）
      if (!await this.taskService.failInterrupted(taskId, message))
        return { outcome: 'succeeded', result: { skipped: true, reason: '任务已结束或未领取' } }
      await this.markLinkedInquiryTriageFailed(task.bizRef)
      this.logger.warn(`AI 任务执行失败，已置为失败终态 [taskId=${taskId}]：${message}`)
      return { outcome: 'succeeded', result: { taskId, status: AI_TASK_STATUS.FAILED, error: message } }
    }
  }

  private async markLinkedInquiryTriageFailed(bizRef: string | null): Promise<void> {
    if (!bizRef || !this.inquiryRepository)
      return
    const match = INQUIRY_BIZ_REF_RE.exec(bizRef.trim())
    if (!match?.[1])
      return
    try {
      await this.inquiryRepository.update(
        {
          id: match[1],
          aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
        },
        {
          aiTriageStatus: CRM_AI_TRIAGE_STATUS.FAILED,
        },
      )
    }
    catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`同步回写询盘 AI 预审失败状态异常 [bizRef=${bizRef}]：${msg}`)
    }
  }
}
