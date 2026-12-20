/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 长程任务编排服务（阶段二·子阶段 C）：受控分解（规划 LLM → 子任务树，事务内落库并派发首个）、
 * 串行派发链与终态唤醒（子任务全部终态后入队父任务汇总）、子任务结果聚合读取与撤单级联
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { AiBudgetService } from './ai-budget.service'
import { DeepseekClient } from './deepseek.client'
import { businessError } from '../../../common/exceptions/business-error'
import { OutboxService } from '../../../worker/outbox.service'
import { AI_ORCHESTRATION_MAX_CHILDREN, AI_OUTBOX_TASKS, AI_TASK_RUN_KEY_PREFIX, AI_TASK_STATUS } from '../ai.constants'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import type { LoopMessage } from './deepseek.client'
import { AiSkillService } from '../skill/ai-skill.service'
import { AiTaskService } from '../task/task.service'

/** 分解条目（规划 LLM 产出） */
interface PlanItem {
  title: string
  goal: string
}

/** 规划系统指令（受控产出结构化子任务清单，技能生成器同款模式） */
function planSystemPrompt(workerName: string, roleDesc: string, skills: string[]): string {
  return [
    `你是外贸经营平台的 AI 员工「${workerName}」的任务规划器。${roleDesc ? `职责：${roleDesc}` : ''}`,
    skills.length > 0 ? `该员工已装载技能（分解时参考能力范围）：\n${skills.join('\n\n')}` : '',
    '将主人的长程任务分解为若干可独立执行的子任务。严格输出 JSON 数组，不要输出其他内容：',
    '[{"title": "子任务标题（≤50字）", "goal": "子任务目标（完整自足，包含执行所需的全部背景与期望产出）"}]',
    `约束：最多 ${AI_ORCHESTRATION_MAX_CHILDREN} 个；子任务按执行顺序排列；每个子任务必须可由站内查询工具或脚本计算独立完成；`,
    '单步即可完成的任务不要强行分解（可以只返回 1 个子任务）。',
  ].filter(Boolean).join('\n')
}

/** 终态集合：子任务全部落定后父任务才能汇总 */
const SETTLED_STATUSES: readonly number[] = [
  AI_TASK_STATUS.COMPLETED,
  AI_TASK_STATUS.FAILED,
  AI_TASK_STATUS.CANCELLED,
]

@Injectable()
export class AiOrchestratorService {
  private readonly logger = new Logger(AiOrchestratorService.name)

  constructor(
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    private readonly client: DeepseekClient,
    private readonly budgetService: AiBudgetService,
    private readonly outboxService: OutboxService,
    private readonly skillService: AiSkillService,
    private readonly taskService: AiTaskService,
  ) {}

  /**
   * 规划分解：受控 LLM 产出子任务清单 → 事务内落库（draft，串行序）并派发首个子任务。
   * 返回子任务数（0 = 分解失败，调用方回退普通单任务执行）。失败不抛错（分解是增强能力）。
   */
  async planAndSpawn(task: AiTaskEntity, worker: AiWorkerEntity): Promise<number> {
    try {
      const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
      const skills = await this.skillService.getEnabledInstructions(worker.id)
      const messages: LoopMessage[] = [
        { role: 'system', content: planSystemPrompt(worker.name, worker.roleDesc, skills) },
        { role: 'user', content: `任务「${task.title}」：${task.goal}` },
      ]
      const result = await this.budgetService.run(worker, () => this.client.chat(modelConfig, messages, []))
      await this.chargeTokens(task, result.usage.promptTokens, result.usage.completionTokens, AI_TASK_STATUS.PLANNING)

      const items = this.parsePlan(result.content ?? '')
      if (items.length === 0) {
        await this.taskService.appendEvent(task.id, { message: '任务分解未产出有效子任务，回退直接执行' }, 'system')
        return 0
      }

      const children = await this.taskRepository.manager.transaction(async (manager) => {
        const childRepo = manager.getRepository(AiTaskEntity)
        const created: AiTaskEntity[] = []
        for (const [index, item] of items.entries()) {
          created.push(await childRepo.save(childRepo.create({
            workerId: task.workerId,
            title: item.title.slice(0, 200),
            goal: item.goal,
            status: AI_TASK_STATUS.DRAFT,
            triggerType: task.triggerType,
            bizRef: task.bizRef,
            conversationId: task.conversationId,
            requireApproval: false,
            parentTaskId: task.id,
            planOrder: index + 1,
            tokenInput: 0,
            tokenOutput: 0,
            stepCount: 0,
          })))
        }
        await this.outboxService.enqueue({
          taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
          idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${created[0].id}:run`,
          connectionKey: `ai-task:${created[0].id}`,
          payload: { taskId: created[0].id, action: 'run' },
        }, manager)
        return created
      })

      await this.taskService.appendEvent(task.id, {
        message: `任务已分解为 ${children.length} 个子任务（串行执行）：\n${children.map(child => `${child.planOrder}. ${child.title}`).join('\n')}`,
      }, 'system')
      return children.length
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`任务分解失败，回退直接执行 [taskId=${task.id}]：${message}`)
      await this.taskService.appendEvent(task.id, { message: `任务分解失败（${message.slice(0, 60)}），回退直接执行` }, 'system')
      return 0
    }
  }

  /**
   * 子任务终态唤醒链（handler 出口调用，幂等轻查询）：
   * 还有未派发的草稿兄弟 → 入队下一个（串行）；全部终态 → 入队父任务汇总。
   * 父任务非 RUNNING（被撤 / 失败）时不再推进。
   */
  async onChildSettled(childTaskId: string): Promise<void> {
    const child = await this.taskRepository.findOne({ where: { id: childTaskId } })
    if (!child?.parentTaskId)
      return
    const parent = await this.taskRepository.findOne({ where: { id: child.parentTaskId } })
    if (parent?.status !== AI_TASK_STATUS.RUNNING)
      return

    const siblings = await this.taskRepository.find({
      where: { parentTaskId: parent.id },
      order: { planOrder: 'ASC' },
    })
    const next = siblings.find(item => item.status === AI_TASK_STATUS.DRAFT)
    if (next) {
      await this.enqueueChild(next)
      return
    }
    if (siblings.some(item => !SETTLED_STATUSES.includes(item.status)))
      return
    await this.outboxService.enqueue({
      taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
      idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${parent.id}:orchestrate`,
      connectionKey: `ai-task:${parent.id}`,
      payload: { taskId: parent.id, action: 'orchestrate' },
    })
  }

  /** 子任务结果聚合（父任务汇总 prompt 输入，按计划序） */
  async loadChildOutcomes(parentTaskId: string): Promise<AiTaskEntity[]> {
    return this.taskRepository.find({
      where: { parentTaskId },
      order: { planOrder: 'ASC' },
    })
  }

  /**
   * 父任务汇总：受控 LLM 聚合子任务结果，产出面向主人的最终结论（token 计量回写父任务）。
   * 失败 / 取消的子任务原文呈现，要求模型如实整合不得编造。
   */
  async summarize(task: AiTaskEntity, worker: AiWorkerEntity, children: AiTaskEntity[]): Promise<string> {
    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const skills = await this.skillService.getEnabledInstructions(worker.id)
    const listing = children.map((child) => {
      const outcome = child.status === AI_TASK_STATUS.COMPLETED
        ? child.resultSummary ?? '（完成但未留摘要）'
        : child.lastError ?? '未留下结果'
      return `${child.planOrder ?? 0}. [${this.statusLabel(child.status)}] ${child.title}：${outcome}`
    }).join('\n')
    const messages: LoopMessage[] = [
      {
        role: 'system',
        content: [
          `你是外贸经营平台的 AI 员工「${worker.name}」。${worker.roleDesc ? `职责：${worker.roleDesc}` : ''}`,
          skills.length > 0 ? `已装载技能（结论遵循技能说明书口径）：\n${skills.join('\n\n')}` : '',
          '你的长程任务已由多个子任务执行完毕，请汇总面向主人的最终结论：',
          '- 整合各子任务结果为完整自足的中文结论；',
          '- 失败或已取消的子任务必须如实说明，不得编造其产出；',
          '- 结论直接呈现要点，不罗列执行过程细节。',
        ].filter(Boolean).join('\n'),
      },
      { role: 'user', content: `任务「${task.title}」：${task.goal}\n\n子任务执行结果：\n${listing}` },
    ]
    const result = await this.budgetService.run(worker, () => this.client.chat(modelConfig, messages, []))
    await this.chargeTokens(task, result.usage.promptTokens, result.usage.completionTokens, AI_TASK_STATUS.RUNNING)
    const summary = result.content?.trim() ?? ''
    if (!summary)
      throw businessError(AiErrorCode.EXECUTOR_MODEL_FAILED.message, { code: AiErrorCode.EXECUTOR_MODEL_FAILED })
    return summary
  }

  /** 解析规划输出：宽松提取 JSON 数组，截取上限、剔除空项 */
  private parsePlan(raw: string): PlanItem[] {
    const match = /\[[\s\S]*\]/.exec(raw)
    if (!match)
      return []
    try {
      const parsed: unknown = JSON.parse(match[0])
      if (!Array.isArray(parsed))
        return []
      return parsed
        .map((item: unknown) => {
          const record = item as Record<string, unknown>
          const title = typeof record?.title === 'string' ? record.title.trim() : ''
          const goal = typeof record?.goal === 'string' ? record.goal.trim() : ''
          return { title, goal }
        })
        .filter(item => item.title && item.goal)
        .slice(0, AI_ORCHESTRATION_MAX_CHILDREN)
    }
    catch {
      return []
    }
  }

  /** 入队子任务派发（子任务不经 taskService.create，由编排链独立入队） */
  private async enqueueChild(child: AiTaskEntity): Promise<void> {
    await this.outboxService.enqueue({
      taskType: AI_OUTBOX_TASKS.TASK_DISPATCH,
      idempotencyKey: `${AI_TASK_RUN_KEY_PREFIX}${child.id}:run`,
      connectionKey: `ai-task:${child.id}`,
      payload: { taskId: child.id, action: 'run' },
    })
  }

  /** 分解 / 汇总的 token 计量回写（不进步数熔断，按状态条件更新防并发覆盖） */
  private async chargeTokens(task: AiTaskEntity, promptTokens: number, completionTokens: number, expectStatus: number): Promise<void> {
    const tokenInput = task.tokenInput + promptTokens
    const tokenOutput = task.tokenOutput + completionTokens
    task.tokenInput = tokenInput
    task.tokenOutput = tokenOutput
    await this.taskRepository.update({ id: task.id, status: expectStatus }, {
      tokenInput,
      tokenOutput,
      costEstimate: ((tokenInput + tokenOutput) / 1000 * 0.002).toFixed(4),
    })
  }

  /** 子任务状态中文名（汇总呈现用） */
  statusLabel(status: number): string {
    if (status === AI_TASK_STATUS.COMPLETED)
      return '完成'
    if (status === AI_TASK_STATUS.FAILED)
      return '失败'
    if (status === AI_TASK_STATUS.CANCELLED)
      return '已取消'
    return `状态${status}`
  }
}
