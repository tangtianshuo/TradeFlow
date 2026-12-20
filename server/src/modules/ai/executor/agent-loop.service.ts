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
import { AiOrchestratorService } from './ai-orchestrator.service'
import { AiToolRegistry, REPORT_TOOL_NAME, ScriptPendingApprovalError } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import { DeepseekClient } from './deepseek.client'
import type { LoopMessage } from './deepseek.client'
import { AiSandboxClient } from './sandbox/sandbox.client'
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
    private readonly sandboxClient: AiSandboxClient,
    private readonly orchestrator: AiOrchestratorService,
  ) {}

  /**
   * 执行任务主流程：状态推进 → 组装上下文 → 步进循环 → 收尾。
   * 异常向上抛由 handler 统一置 failed（终态 + 事件留痕），不交 Outbox 自动重试。
   * resume 模式：脚本审批批准后恢复执行——任务已由批准侧转回 RUNNING，不重走 DRAFT 领取。
   * orchestrate 模式：编排父任务汇总——子任务全部终态后由唤醒链入队，聚合产出父任务结论。
   */
  async run(taskId: string, opts?: { resume?: boolean, orchestrate?: boolean }): Promise<{ status: number }> {
    const task = await this.taskService.getExistsTask(taskId)

    if (opts?.orchestrate) {
      // 汇总领取：仅挂起等待态（RUNNING）可汇总；已终态 / 被撤则跳过（Outbox 重放幂等）
      if (task.status !== AI_TASK_STATUS.RUNNING)
        return { status: task.status }
      const parentWorker = await this.workerRepository.findOne({ where: { id: task.workerId } })
      if (!parentWorker)
        throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })
      const children = await this.orchestrator.loadChildOutcomes(task.id)
      await this.taskService.appendEvent(task.id, { message: `全部子任务已终态，开始汇总（${children.length} 个）` }, 'system')
      const summary = await this.orchestrator.summarize(task, parentWorker, children)
      await this.taskService.appendEvent(task.id, { message: summary }, 'text')
      return this.finish(task, parentWorker, summary)
    }

    if (opts?.resume) {
      // 恢复领取：仅 RUNNING 可恢复（批准侧已转；期间被撤销 / 收尾则跳过）
      const resumed = await this.taskRepository.update(
        { id: taskId, status: AI_TASK_STATUS.RUNNING },
        { finishedAt: null },
      )
      if (!resumed.affected)
        return { status: task.status }
      await this.taskService.appendEvent(task.id, { message: '审批通过，恢复执行' }, 'system')
    }
    else {
      // 终态或已冻结任务直接跳过（幂等重放保护）
      if (task.status !== AI_TASK_STATUS.DRAFT) {
        return { status: task.status }
      }
      const claimed = await this.taskRepository.update({ id: taskId, status: AI_TASK_STATUS.DRAFT }, { status: AI_TASK_STATUS.PLANNING })
      if (!claimed.affected)
        return { status: (await this.taskService.getExistsTask(taskId)).status }
      await this.taskService.appendEvent(task.id, { message: '任务已领取' }, 'system')
    }

    const worker = await this.workerRepository.findOne({ where: { id: task.workerId } })
    if (!worker)
      throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })

    // 长程编排（阶段二·子阶段 C）：顶层编排任务领取后先受控分解——产出子任务树并派发首个（串行链），
    // 父任务转 RUNNING 挂起等待子任务全部终态后由唤醒链入队汇总；分解失败回退普通直接执行。
    if (!opts?.resume && task.orchestration && !task.parentTaskId) {
      const childCount = await this.orchestrator.planAndSpawn(task, worker)
      if (childCount > 0) {
        await this.updateRunning(task.id, AI_TASK_STATUS.PLANNING, { status: AI_TASK_STATUS.RUNNING })
        task.status = AI_TASK_STATUS.RUNNING
        await this.taskService.appendEvent(task.id, { message: '父任务挂起，等待子任务串行执行' }, 'system')
        return { status: AI_TASK_STATUS.RUNNING }
      }
    }

    if (!opts?.resume)
      await this.updateRunning(task.id, AI_TASK_STATUS.PLANNING, { status: AI_TASK_STATUS.RUNNING })
    task.status = AI_TASK_STATUS.RUNNING

    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const messages = await this.buildInitialMessages(task, worker)
    if (opts?.resume) {
      // 恢复执行：已批准脚本由 loop 直接代执行（主人批准的确定性执行，模型只解读结果），
      // 不依赖模型复刻脚本文本（复刻哈希必然漂移）。执行产物照常 tool_result 留档回放。
      const approved = await this.approvalService.findLatestApprovedScript(task.id)
      const snapshot = approved?.actionSnapshot
      const approvedScript = typeof snapshot?.script === 'string' ? snapshot.script : ''
      if (approved && snapshot && approvedScript) {
        const language = snapshot.language === 'node' ? 'node' : 'bash'
        const purpose = typeof snapshot.purpose === 'string' ? snapshot.purpose : ''
        await this.taskService.appendEvent(task.id, { message: '执行主人已批准的脚本' }, 'system')
        let execResult: Record<string, unknown>
        try {
          const result = await this.sandboxClient.execute({
            script: approvedScript,
            language,
            timeoutMs: this.sandboxClient.timeoutMs,
          })
          await this.approvalService.consumeApprovedScript(approved.id)
          execResult = {
            ok: result.exitCode === 0,
            exitCode: result.exitCode,
            stdout: result.stdout,
            stderr: result.stderr,
            durationMs: result.durationMs,
            truncated: result.truncated,
          }
        }
        catch {
          // 沙箱不可用：审批保留（未兑现），恢复提示告知模型改走站内路线
          execResult = { ok: false, error: '代码沙箱暂不可用，脚本未执行；请改用站内查询工具完成结论' }
        }
        await this.taskService.appendEvent(task.id, { tool: 'run_script', result: this.truncate(JSON.stringify(execResult)) }, 'tool_result')
        messages.push({
          role: 'user',
          content: `主人已批准的脚本（用途：${purpose}）已由系统在沙箱中执行完毕，结果：${JSON.stringify(execResult)}。请基于该结果继续完成任务，结论用 report_result 提交。`,
        })
      }
    }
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

          const output = await this.executeTool(tool, args, ctx, task.id)
          if (output === null) {
            // 脚本送审收场：任务已冻结为待审批，本轮 loop 正常结束
            return { status: AI_TASK_STATUS.AWAITING_APPROVAL }
          }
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

  /**
   * 工具执行包装。返回 null 表示脚本送审收场：建单侧已把任务冻结为待审批，
   * loop 以待审批状态正常结束（不置失败、不冒泡给 handler 的失败兜底）。
   */
  private async executeTool(
    tool: { execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<Record<string, unknown>> },
    args: Record<string, unknown>,
    ctx: ToolContext,
    taskId: string,
  ): Promise<Record<string, unknown> | null> {
    try {
      return await tool.execute(args, ctx)
    }
    catch (err: unknown) {
      if (err instanceof ScriptPendingApprovalError) {
        await this.taskService.appendEvent(taskId, { message: '脚本已送审，任务冻结待主人批准' }, 'system')
        return null
      }
      throw err
    }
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

  /** 组装初始上下文：人设 + 启用技能（含随挂工具提示）+ 边界 + 目标与来源业务 */
  private async buildInitialMessages(task: AiTaskEntity, worker: AiWorkerEntity): Promise<LoopMessage[]> {
    const [skills, toolHints] = await Promise.all([
      this.skillService.getEnabledInstructions(worker.id),
      this.skillService.getEnabledToolHints(worker.id),
    ])
    const boundary = [
      `你是外贸经营平台的 AI 员工「${worker.name}」。`,
      worker.roleDesc ? `职责：${worker.roleDesc}` : '',
      skills.length > 0 ? `已装载技能（执行相关任务时严格遵循技能说明书）：\n${skills.join('\n\n')}` : '',
      toolHints.length > 0 ? `技能随挂工具提示（实际可用以工具清单为准）：\n${toolHints.join('\n')}` : '',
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
