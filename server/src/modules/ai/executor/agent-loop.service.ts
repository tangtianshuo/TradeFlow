/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: Agent Loop 服务：阶段一自研最小 agent 循环——DeepSeek 模型 + 内置工具步进，
 * 会话事件回写（回放数据源）、步数 / 预算熔断与产出审批冻结
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import {
  AI_APPROVAL_TIMEOUT_HOURS,
  AI_TASK_STATUS,
  AI_TASK_STEP_LIMIT,
} from '../ai.constants'
import { AiBudgetService } from './ai-budget.service'
import { AiToolRegistry, REPORT_TOOL_NAME } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import { DeepseekClient } from './deepseek.client'
import type { LoopMessage } from './deepseek.client'
import { AiApprovalService } from '../approval/approval.service'
import { AiApprovalEntity } from '../entities/ai-approval.entity'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { AiSkillService } from '../skill/ai-skill.service'
import { AiTaskService } from '../task/task.service'

/** 工具结果事件载荷截断长度（回放页防超长） */
const TOOL_RESULT_MAX_CHARS = 2000

@Injectable()
export class AgentLoopService {
  private readonly logger = new Logger(AgentLoopService.name)

  constructor(
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    @InjectRepository(AiApprovalEntity)
    private readonly approvalRepository: Repository<AiApprovalEntity>,
    private readonly client: DeepseekClient,
    private readonly toolRegistry: AiToolRegistry,
    private readonly budgetService: AiBudgetService,
    private readonly skillService: AiSkillService,
    private readonly taskService: AiTaskService,
    private readonly approvalService: AiApprovalService,
  ) {}

  /**
   * 执行任务主流程：状态推进 → 组装上下文 → 步进循环 → 收尾。
   * 异常向上抛由 handler 统一置 failed（终态 + 事件留痕），不交 Outbox 自动重试。
   */
  async run(taskId: string): Promise<{ status: number }> {
    const task = await this.taskService.getExistsTask(taskId)
    // 终态或已冻结任务直接跳过（幂等重放保护）
    if (task.status !== AI_TASK_STATUS.DRAFT) {
      return { status: task.status }
    }

    const claimed = await this.taskRepository.update({ id: taskId, status: AI_TASK_STATUS.DRAFT }, { status: AI_TASK_STATUS.PLANNING })
    if (!claimed.affected)
      return { status: (await this.taskService.getExistsTask(taskId)).status }
    await this.taskService.appendEvent(task.id, { message: '任务已领取' }, 'system')
    const worker = await this.workerRepository.findOne({ where: { id: task.workerId } })
    if (!worker)
      throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })
    await this.updateRunning(task.id, AI_TASK_STATUS.PLANNING, { status: AI_TASK_STATUS.RUNNING })
    task.status = AI_TASK_STATUS.RUNNING

    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const messages = await this.buildInitialMessages(task, worker)
    const ctx: ToolContext = { taskId: task.id, workerId: worker.id, bizRef: task.bizRef }

    while (task.stepCount < AI_TASK_STEP_LIMIT) {
      const allowed = await this.toolRegistry.authorized(worker.id)
      const tools = allowed.map(tool => tool.spec)
      const toolMap = new Map(allowed.map(tool => [tool.spec.name, tool]))
      const result = await this.budgetService.run(worker, () => this.client.chat(modelConfig, messages, tools))
      task.tokenInput += result.usage.promptTokens
      task.tokenOutput += result.usage.completionTokens
      task.stepCount += 1
      task.costEstimate = ((task.tokenInput + task.tokenOutput) / 1000 * 0.002).toFixed(4)
      await this.updateRunning(task.id, AI_TASK_STATUS.RUNNING, {
        tokenInput: task.tokenInput, tokenOutput: task.tokenOutput, costEstimate: task.costEstimate, stepCount: task.stepCount,
      })

      if (result.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: result.content,
          toolCalls: result.toolCalls,
        })

        let reportSummary: string | null = null
        for (const call of result.toolCalls) {
          const tool = toolMap.get(call.name)
          await this.taskService.appendEvent(
            task.id,
            { tool: call.name, arguments: this.truncate(call.arguments) },
            'tool_call',
          )
          if (!tool) {
            messages.push({ role: 'tool', toolCallId: call.id, content: `未知工具：${call.name}` })
            continue
          }
          let args: Record<string, unknown> = {}
          try {
            const parsed: unknown = JSON.parse(call.arguments || '{}')
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
              args = parsed as Record<string, unknown>
          }
          catch {
            messages.push({ role: 'tool', toolCallId: call.id, content: '入参不是合法 JSON' })
            continue
          }

          const output = await tool.execute(args, ctx)
          const serialized = JSON.stringify(output)
          await this.taskService.appendEvent(
            task.id,
            { tool: call.name, result: this.truncate(serialized) },
            'tool_result',
          )
          messages.push({ role: 'tool', toolCallId: call.id, content: serialized })

          if (call.name === REPORT_TOOL_NAME && typeof output.summary === 'string' && output.summary) {
            reportSummary = output.summary
          }
        }

        if (reportSummary != null) {
          await this.taskService.appendEvent(task.id, { message: reportSummary }, 'text')
          return this.finish(task, worker, reportSummary)
        }
        continue
      }

      const finalText = result.content?.trim()
      if (finalText) {
        await this.taskService.appendEvent(task.id, { message: finalText }, 'text')
        return this.finish(task, worker, finalText)
      }

      throw businessError(AiErrorCode.EXECUTOR_MODEL_FAILED.message, {
        code: AiErrorCode.EXECUTOR_MODEL_FAILED,
      })
    }

    throw businessError(AiErrorCode.EXECUTOR_STEP_EXCEEDED.message, {
      code: AiErrorCode.EXECUTOR_STEP_EXCEEDED,
    })
  }

  private async updateRunning(id: string, status: number, patch: Partial<AiTaskEntity>) {
    const result = await this.taskRepository.update({ id, status }, patch)
    if (!result.affected)
      throw businessError(AiErrorCode.TASK_STATUS_INVALID.message, { code: AiErrorCode.TASK_STATUS_INVALID })
  }

  /** 收尾：需审批产出冻结待审（超时自动取消），否则直接完成 */
  private async finish(task: AiTaskEntity, worker: AiWorkerEntity, summary: string): Promise<{ status: number }> {
    if (!task.requireApproval) {
      this.taskService.assertTransition(task.status, AI_TASK_STATUS.COMPLETED)
      task.resultSummary = summary
      task.finishedAt = new Date()
      await this.updateRunning(task.id, AI_TASK_STATUS.RUNNING, { status: AI_TASK_STATUS.COMPLETED, resultSummary: summary, finishedAt: task.finishedAt })
      return { status: AI_TASK_STATUS.COMPLETED }
    }

    this.taskService.assertTransition(task.status, AI_TASK_STATUS.AWAITING_APPROVAL)
    await this.approvalService.createPending(task.id, worker.id, {
      kind: 'task_report',
      resultSummary: summary,
      timeoutHint: `${AI_APPROVAL_TIMEOUT_HOURS}h`,
    })
    return { status: AI_TASK_STATUS.AWAITING_APPROVAL }
  }

  /** 组装初始上下文：人设 + 启用技能 + 边界 + 目标与来源业务 */
  private async buildInitialMessages(task: AiTaskEntity, worker: AiWorkerEntity): Promise<LoopMessage[]> {
    const skills = await this.skillService.getEnabledInstructions(worker.id)
    const boundary = [
      `你是外贸经营平台的 AI 员工「${worker.name}」。`,
      worker.roleDesc ? `职责：${worker.roleDesc}` : '',
      skills.length > 0 ? `已装载技能（执行相关任务时严格遵循技能说明书）：\n${skills.join('\n\n')}` : '',
      '工作边界：',
      '- 只能依赖工具返回的数据，不得编造；',
      '- 结论必须调用 report_result 工具提交，summary 用中文完整陈述；',
      '- 你不具备对外发送、下单、改价等能力，此类诉求在结论中说明需人工执行。',
      task.bizRef ? `来源业务：${task.bizRef}（可先用工具查证背景）。` : '',
    ].filter(Boolean).join('\n')

    return [
      { role: 'system', content: boundary },
      { role: 'user', content: `任务「${task.title}」：${task.goal}` },
    ]
  }

  /** 事件载荷截断（回放页防超长） */
  private truncate(text: string): string {
    return text.length > TOOL_RESULT_MAX_CHARS ? `${text.slice(0, TOOL_RESULT_MAX_CHARS)}…` : text
  }
}
