/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 轻对话直答服务：单聊场景的小型工具循环（只读与预览工具），支持流式思维链/正文输出、多轮上下文记忆、多模态图片/文档输入及结构化业务卡片提取
 */
import { Injectable, Logger, Optional } from '@nestjs/common'

import { businessError } from '../../../common/exceptions/business-error'
import { AI_CHAT_LIGHT_STEP_LIMIT } from '../ai.constants'
import { AiErrorCode } from '../error-codes'
import { AiBudgetService } from './ai-budget.service'
import {
  extractCardsFromToolResult,
  getToolLabel,
  summarizeToolArgs,
  summarizeToolResult,
} from './ai-card-extractor'
import type { AiTypedCard } from './ai-card-extractor'
import { AiToolRegistry } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import { DeepseekClient } from './deepseek.client'
import type { LoopContentPart, LoopMessage } from './deepseek.client'
import { LIGHT_CHAT_SAFE_TOOL_NAMES } from './ops-pim-cms.tools'
import type { ResolvedAiAttachment } from '../attachment/ai-attachment.service'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiSkillService } from '../skill/ai-skill.service'

export interface LightChatReply {
  text: string
  tokenInput: number
  tokenOutput: number
}

export interface LightChatHistoryItem {
  role: 'user' | 'assistant'
  text: string
}

export interface LightChatToolStep {
  stepId: string
  tool: string
  label: string
  argsSummary: string
  status: 'succeeded' | 'failed'
  durationMs: number
  resultSummary: string
}

export interface LightChatStreamInput {
  userText: string
  history?: LightChatHistoryItem[]
  attachments?: ResolvedAiAttachment[]
}

export interface LightChatStreamHooks {
  onReasoningDelta?: (delta: string) => void
  onToolStart?: (event: {
    stepId: string
    tool: string
    label: string
    argsSummary: string
  }) => void
  onToolEnd?: (event: {
    stepId: string
    tool: string
    label: string
    status: 'succeeded' | 'failed'
    durationMs: number
    resultSummary: string
    cards: AiTypedCard[]
  }) => void
  onTextDelta?: (delta: string) => void
}

export interface LightChatStreamReply {
  text: string
  reasoning: string
  steps: LightChatToolStep[]
  cards: AiTypedCard[]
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
    @Optional()
    private readonly skillService?: AiSkillService,
  ) {}

  /** 单聊直答（同步模式，兼容既有调用方与单测） */
  async reply(worker: AiWorkerEntity, userText: string): Promise<LightChatReply> {
    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const ctx: ToolContext = { taskId: '', workerId: worker.id, bizRef: null }
    const initialTools = (await this.toolRegistry.authorized(worker.id)).filter(tool => LIGHT_CHAT_SAFE_TOOL_NAMES.has(tool.spec.name))
    const systemPrompt = await this.buildSystemPrompt(worker, initialTools.map(t => t.spec.name))

    const messages: LoopMessage[] = [
      {
        role: 'system',
        content: systemPrompt,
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

    this.logger.warn(`轻对话步数耗尽 [workerId=${worker.id}]`)
    throw businessError(AiErrorCode.EXECUTOR_STEP_EXCEEDED.message, { code: AiErrorCode.EXECUTOR_STEP_EXCEEDED })
  }

  /**
   * 单聊流式直答：支持最近对话记忆、表格/PDF/文档/图片多模态上下文注入、
   * 实时回调思维链与工具轨迹，并从工具输出中自动提取结构化业务卡片。
   */
  async replyStream(
    worker: AiWorkerEntity,
    input: LightChatStreamInput,
    hooks?: LightChatStreamHooks,
  ): Promise<LightChatStreamReply> {
    const modelConfig = await this.client.resolveModelConfig(worker.modelProviderId)
    const ctx: ToolContext = { taskId: '', workerId: worker.id, bizRef: null }
    const initialTools = (await this.toolRegistry.authorized(worker.id)).filter(tool => LIGHT_CHAT_SAFE_TOOL_NAMES.has(tool.spec.name))
    const systemPrompt = await this.buildSystemPrompt(worker, initialTools.map(t => t.spec.name))

    const messages: LoopMessage[] = [
      { role: 'system', content: systemPrompt },
    ]

    for (const turn of (input.history ?? []).slice(-14)) {
      const trimmed = turn.text.trim()
      if (trimmed)
        messages.push({ role: turn.role, content: trimmed })
    }

    messages.push({
      role: 'user',
      content: this.buildUserContent(input.userText, input.attachments ?? []),
    })

    let tokenInput = 0
    let tokenOutput = 0
    let fullReasoning = ''
    let fullText = ''
    const steps: LightChatToolStep[] = []
    const cards: AiTypedCard[] = []
    let toolStepCounter = 0

    for (let step = 0; step < AI_CHAT_LIGHT_STEP_LIMIT; step++) {
      const tools = (await this.toolRegistry.authorized(worker.id)).filter(tool => LIGHT_CHAT_SAFE_TOOL_NAMES.has(tool.spec.name))
      const toolMap = new Map(tools.map(tool => [tool.spec.name, tool]))

      let stepReasoningStarted = false
      let stepTextStarted = false

      const result = await this.budgetService.run(worker, () =>
        this.client.chatStream(
          modelConfig,
          [...messages],
          tools.map(tool => tool.spec),
          {
            onReasoningDelta: (delta) => {
              if (!stepReasoningStarted && fullReasoning.length > 0) {
                fullReasoning += '\n'
                hooks?.onReasoningDelta?.('\n')
              }
              stepReasoningStarted = true
              fullReasoning += delta
              hooks?.onReasoningDelta?.(delta)
            },
            onTextDelta: (delta) => {
              if (!stepTextStarted && fullText.length > 0) {
                fullText += '\n\n'
                hooks?.onTextDelta?.('\n\n')
              }
              stepTextStarted = true
              fullText += delta
              hooks?.onTextDelta?.(delta)
            },
          },
        ),
      )

      tokenInput += result.usage.promptTokens
      tokenOutput += result.usage.completionTokens

      if (!stepReasoningStarted && result.reasoningContent) {
        if (fullReasoning.length > 0)
          fullReasoning += '\n'
        fullReasoning += result.reasoningContent
        hooks?.onReasoningDelta?.(result.reasoningContent)
      }

      if (result.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: result.content,
          reasoningContent: result.reasoningContent,
          toolCalls: result.toolCalls,
        })

        for (const call of result.toolCalls) {
          toolStepCounter += 1
          const stepId = `step-${toolStepCounter}`
          const label = getToolLabel(call.name)
          const tool = toolMap.get(call.name)

          let args: Record<string, unknown> = {}
          let argsInvalid = false
          try {
            const parsed: unknown = JSON.parse(call.arguments || '{}')
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
              args = parsed as Record<string, unknown>
          }
          catch {
            argsInvalid = true
          }

          const argsSummary = argsInvalid ? '入参 JSON 格式错误' : summarizeToolArgs(call.name, args)
          hooks?.onToolStart?.({ stepId, tool: call.name, label, argsSummary })
          const startedAt = Date.now()

          if (!tool) {
            const durationMs = Math.max(1, Date.now() - startedAt)
            const resultSummary = `未授权或未知工具：${call.name}`
            steps.push({ stepId, tool: call.name, label, argsSummary, status: 'failed', durationMs, resultSummary })
            hooks?.onToolEnd?.({ stepId, tool: call.name, label, status: 'failed', durationMs, resultSummary, cards: [] })
            messages.push({ role: 'tool', toolCallId: call.id, content: resultSummary })
            continue
          }

          if (argsInvalid) {
            const durationMs = Math.max(1, Date.now() - startedAt)
            const resultSummary = '入参不是合法 JSON'
            steps.push({ stepId, tool: call.name, label, argsSummary, status: 'failed', durationMs, resultSummary })
            hooks?.onToolEnd?.({ stepId, tool: call.name, label, status: 'failed', durationMs, resultSummary, cards: [] })
            messages.push({ role: 'tool', toolCallId: call.id, content: resultSummary })
            continue
          }

          try {
            const output = await tool.execute(args, ctx)
            const durationMs = Math.max(1, Date.now() - startedAt)
            const stepCards = extractCardsFromToolResult(call.name, output)
            const isFailed = output.ok === false || (typeof output.error === 'string' && output.error.length > 0 && !output.product)
            const status: 'succeeded' | 'failed' = isFailed ? 'failed' : 'succeeded'
            const resultSummary = summarizeToolResult(call.name, output)

            steps.push({ stepId, tool: call.name, label, argsSummary, status, durationMs, resultSummary })
            cards.push(...stepCards)
            hooks?.onToolEnd?.({ stepId, tool: call.name, label, status, durationMs, resultSummary, cards: stepCards })
            messages.push({ role: 'tool', toolCallId: call.id, content: JSON.stringify(output) })
          }
          catch (err: unknown) {
            const statusCode = (err as { getStatus?: () => number }).getStatus?.()
            if (statusCode === 403)
              throw err
            const durationMs = Math.max(1, Date.now() - startedAt)
            const errMsg = err instanceof Error ? err.message : '工具执行异常'
            const resultSummary = errMsg.slice(0, 80)
            steps.push({ stepId, tool: call.name, label, argsSummary, status: 'failed', durationMs, resultSummary })
            hooks?.onToolEnd?.({ stepId, tool: call.name, label, status: 'failed', durationMs, resultSummary, cards: [] })
            messages.push({ role: 'tool', toolCallId: call.id, content: JSON.stringify({ ok: false, error: errMsg }) })
          }
        }
        continue
      }

      if (!stepTextStarted && result.content?.trim()) {
        fullText = fullText ? `${fullText}\n\n${result.content.trim()}` : result.content.trim()
        hooks?.onTextDelta?.(result.content.trim())
      }

      if (fullText.trim()) {
        return {
          text: fullText.trim(),
          reasoning: fullReasoning.trim(),
          steps,
          cards,
          tokenInput,
          tokenOutput,
        }
      }
      break
    }

    this.logger.warn(`流式轻对话步数耗尽 [workerId=${worker.id}]`)
    throw businessError(AiErrorCode.EXECUTOR_STEP_EXCEEDED.message, { code: AiErrorCode.EXECUTOR_STEP_EXCEEDED })
  }

  private async buildSystemPrompt(worker: AiWorkerEntity, availableToolNames: string[] = []): Promise<string> {
    const skillBundle = this.skillService
      ? await this.skillService.getEnabledSkills(worker.id).catch(() => ({ instructions: [], toolHints: [] }))
      : { instructions: [], toolHints: [] }
    const isArchitect = availableToolNames.includes('provision_ai_worker')

    return [
      `你是外贸经营平台的 AI 员工「${worker.name}」，正在与主人对话。`,
      worker.roleDesc ? `职责：${worker.roleDesc}` : '',
      skillBundle.instructions.length > 0
        ? `已装载技能（执行相关工作时必须严格遵循技能说明书）：\n${skillBundle.instructions.join('\n\n')}`
        : '',
      skillBundle.toolHints.length > 0
        ? `技能随挂工具提示：\n${skillBundle.toolHints.join('\n')}`
        : '',
      '规则：',
      '- 用中文清晰、专业地回复，复杂信息善用 Markdown 列表或表格整理；',
      '- 需要现网事实依据时主动调用已授权工具查证，绝不编造；',
      '- 若用户上传了 Excel/CSV 规格表、PDF、配置文档或产品图片并询问解析、核对或对比，请直接输出清晰的结构化分析结论；',
      isArchitect
        ? '- 你拥有元级 AI 员工与技能铸造授权（inspect_ai_blueprint_catalog / upsert_ai_skill_package / provision_ai_worker）：面对造人诉求时，必须先盘点平台真实能力目录并通过 Grill 聚焦追问厘清边界，展示《AI 员工与专属技能铸造蓝图》获主人明确确认后，直接在本对话中调用 provision_ai_worker(confirmProvision=true) 完成新员工与配套技能创建。'
        : '- 当前即时对话仅开放只读查证与 30 分钟草稿预览工具；若用户要求执行商品建档、修改动态规格、独立站上架、分类维护、更新首页轮播图或正式发布等业务写入动作，请先基于附件或现网数据整理好准确的待执行方案清单，并明确提示主人可点击界面下方的**「派单执行」**立即交由后台落地。',
    ].filter(Boolean).join('\n')
  }

  private buildUserContent(
    userText: string,
    attachments: ResolvedAiAttachment[],
  ): string | LoopContentPart[] {
    if (attachments.length === 0)
      return userText

    const docBlocks: string[] = []
    const imageUrls: string[] = []

    for (const att of attachments) {
      if (att.meta.kind === 'image' && att.imageDataUrl) {
        docBlocks.push(`【图片附件：${att.meta.fileName}（${att.meta.summary}）】`)
        imageUrls.push(att.imageDataUrl)
      }
      else {
        docBlocks.push(`【附件：${att.meta.fileName}（${att.meta.summary}）】\n${att.extractedText}`)
      }
    }

    const combinedText = [userText.trim(), ...docBlocks].filter(Boolean).join('\n\n')
    if (imageUrls.length === 0)
      return combinedText

    return [
      { type: 'text', text: combinedText },
      ...imageUrls.map(url => ({ type: 'image_url' as const, image_url: { url } })),
    ]
  }
}
