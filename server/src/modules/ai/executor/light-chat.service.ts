/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 轻对话直答服务：单聊场景的小型工具循环（≤6 步，只读工具），不建任务、不落事件流，回复直接回贴会话
 */
import { Injectable, Logger } from '@nestjs/common'

import { AI_CHAT_LIGHT_STEP_LIMIT } from '../ai.constants'
import { AiBudgetService } from './ai-budget.service'
import { AiToolRegistry } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import { DeepseekClient } from './deepseek.client'
import type { LoopMessage } from './deepseek.client'
import { LIGHT_CHAT_SAFE_TOOL_NAMES } from './ops-pim-cms.tools'
import { businessError } from '../../../common/exceptions/business-error'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'

export interface LightChatReply {
  text: string
  tokenInput: number
  tokenOutput: number
}

@Injectable()
export class LightChatService {
  private readonly logger = new Logger(LightChatService.name)

  constructor(
    private readonly client: DeepseekClient,
    private readonly toolRegistry: AiToolRegistry,
    private readonly budgetService: AiBudgetService,
  ) {}

  /** 单聊直答：模型 + 只读工具小循环（超步数/预算即抛错，由调用方落系统提示消息） */
  async reply(worker: AiWorkerEntity, userText: string): Promise<LightChatReply> {
    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const ctx: ToolContext = { taskId: '', workerId: worker.id, bizRef: null }

    const messages: LoopMessage[] = [
      {
        role: 'system',
        content: [
          `你是外贸经营平台的 AI 员工「${worker.name}」，正在与主人聊天。`,
          worker.roleDesc ? `职责：${worker.roleDesc}` : '',
          '规则：用中文简洁回复；需要事实依据时调用只读工具查证，不编造；',
          '这是聊天不是任务执行，无法完成的诉求请说明并建议主人到任务中心派单。',
        ].filter(Boolean).join('\n'),
      },
      { role: 'user', content: userText },
    ]

    let tokenInput = 0
    let tokenOutput = 0

    for (let step = 0; step < AI_CHAT_LIGHT_STEP_LIMIT; step++) {
      const tools = (await this.toolRegistry.authorized(worker.id)).filter(tool => LIGHT_CHAT_SAFE_TOOL_NAMES.has(tool.spec.name))
      const toolMap = new Map(tools.map(tool => [tool.spec.name, tool]))
      const result = await this.budgetService.run(worker, () => this.client.chat(modelConfig, messages, tools.map(tool => tool.spec)))
      tokenInput += result.usage.promptTokens
      tokenOutput += result.usage.completionTokens

      if (result.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: result.content,
          reasoningContent: result.reasoningContent,
          toolCalls: result.toolCalls,
        })
        for (const call of result.toolCalls) {
          const tool = toolMap.get(call.name)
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
          messages.push({ role: 'tool', toolCallId: call.id, content: JSON.stringify(output) })
        }
        continue
      }

      if (result.content?.trim()) {
        return { text: result.content.trim(), tokenInput, tokenOutput }
      }
      break
    }

    // 步数耗尽或空响应：以已得上下文给出兜底提示
    this.logger.warn(`轻对话步数耗尽 [workerId=${worker.id}]`)
    throw businessError(AiErrorCode.EXECUTOR_STEP_EXCEEDED.message, { code: AiErrorCode.EXECUTOR_STEP_EXCEEDED })
  }
}
