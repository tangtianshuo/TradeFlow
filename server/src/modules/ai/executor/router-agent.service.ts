/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 路由 Agent（调度员）：群聊消息 → 派单决策——@ 提及直采、LLM 结构化输出、规则降级三层
 */
import { Injectable, Logger } from '@nestjs/common'

import { DeepseekClient } from './deepseek.client'
import { AiWorkerEntity } from '../entities/ai-worker.entity'

/** 派单决策（assignees 已映射回员工实体） */
export interface RouteDecision {
  assignees: AiWorkerEntity[]
  title: string
  goal: string
  rationale: string
  /** true = @ 提及或规则降级（跳过 LLM） */
  byRule: boolean
}

interface RouteLlmOutput {
  assignees?: string[]
  title?: string
  goal?: string
  rationale?: string
}

@Injectable()
export class RouterAgentService {
  private readonly logger = new Logger(RouterAgentService.name)

  constructor(private readonly client: DeepseekClient) {}

  /**
   * 路由决策三层：
   * 1. @ 提及（消息中出现成员名）→ 直接采纳，跳过 LLM；
   * 2. LLM 结构化决策（成员卡 + 最近消息 → JSON）；
   * 3. 规则降级（LLM 失败 → 派给首个启用成员，保证派单链路永不中断）。
   */
  async route(input: { members: AiWorkerEntity[], userText: string, recent: string[] }): Promise<RouteDecision> {
    const mentioned = this.matchMentions(input.members, input.userText)
    if (mentioned.length > 0) {
      return {
        assignees: mentioned,
        title: this.deriveTitle(input.userText),
        goal: input.userText,
        rationale: `@ 提及：${mentioned.map(worker => worker.name).join('、')}`,
        byRule: true,
      }
    }

    try {
      const decision = await this.routeByModel(input)
      return { ...decision, byRule: false }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger.warn(`路由 LLM 决策失败，走规则降级：${message}`)
      const fallback = input.members[0]
      if (!fallback)
        throw err
      return {
        assignees: [fallback],
        title: this.deriveTitle(input.userText),
        goal: input.userText,
        rationale: `路由降级（模型不可用），默认派给 ${fallback.name}`,
        byRule: true,
      }
    }
  }

  /** @ 提及匹配：成员名出现在消息中即命中（按名精确包含） */
  private matchMentions(members: AiWorkerEntity[], userText: string): AiWorkerEntity[] {
    return members.filter(worker => worker.name && userText.includes(`@${worker.name}`))
  }

  /** LLM 结构化路由：成员卡 + 上下文 → JSON（assignees 为成员名数组） */
  private async routeByModel(input: { members: AiWorkerEntity[], userText: string, recent: string[] }): Promise<Omit<RouteDecision, 'byRule'>> {
    const modelConfig = await this.client.resolveModelConfig(null)
    const memberCards = input.members
      .map(worker => `- ${worker.name}：${worker.roleDesc || 'AI 员工'}`)
      .join('\n')
    const memberNames = input.members.map(worker => worker.name)

    const result = await this.client.chat(modelConfig, [
      {
        role: 'system',
        content: [
          '你是 AI 员工群聊的调度员。根据用户消息与成员职责，决定派单给谁。',
          '群成员：',
          memberCards,
          '严格输出 JSON 对象：{"assignees": ["成员名"], "title": "任务标题(≤20字)", "goal": "完整任务指令（含用户原话要点）", "rationale": "一句话理由"}。',
          `assignees 只能从成员名中选择：${memberNames.join('、')}。多数情况派 1 名最合适的成员；仅在用户明确要求协作时派多人。`,
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          input.recent.length > 0 ? `最近对话摘要：\n${input.recent.join('\n')}` : '',
          `用户最新消息：${input.userText}`,
        ].filter(Boolean).join('\n\n'),
      },
    ], [])

    const raw = result.content?.trim()
    if (!raw)
      throw new Error('路由模型返回为空')

    let parsed: RouteLlmOutput
    try {
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
      parsed = JSON.parse(cleaned) as RouteLlmOutput
    }
    catch {
      throw new Error('路由模型输出不是合法 JSON')
    }

    const nameSet = new Map(input.members.map(worker => [worker.name, worker]))
    const assignees = [...new Set(parsed.assignees ?? [])]
      .map(name => nameSet.get(name))
      .filter((worker): worker is AiWorkerEntity => !!worker)
    if (assignees.length === 0)
      throw new Error('路由模型未返回有效成员')

    return {
      assignees,
      title: (parsed.title ?? this.deriveTitle(input.userText)).slice(0, 200),
      goal: parsed.goal ?? input.userText,
      rationale: parsed.rationale ?? '',
    }
  }

  /** 从用户消息派生任务标题（截首句 20 字） */
  private deriveTitle(userText: string): string {
    const head = userText.split(/[。！？\n]/)[0] ?? userText
    return head.slice(0, 20) || '群聊派单任务'
  }
}
