/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: DeepSeek 模型客户端：解析增长运营 AI 模型配置（复用 growth_ai_provider）并调用 OpenAI 兼容
 * chat completions（含 tool calls 与 DeepSeek-V4.1-Flash thinking 模式 reasoning_content 多轮回传）
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { GrowthAiProviderEntity } from '../../growth/entities/growth-ai-provider.entity'
import { GROWTH_ENABLE_STATUS } from '../../growth/growth.constants'
import { AiErrorCode } from '../error-codes'

/** 模型调用配置（baseUrl / 解密后 apiKey / 模型名） */
export interface ModelConfig {
  baseUrl: string
  apiKey: string
  model: string
}

/** 多模态消息内容分片（兼容 OpenAI / DeepSeek Vision wire 格式） */
export type LoopContentPart
  = | { type: 'text', text: string }
    | { type: 'image_url', image_url: { url: string } }

/** OpenAI 兼容消息（内部形态，client 负责序列化；reasoningContent 用于 DeepSeek thinking 模式工具循环回传） */
export interface LoopMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | LoopContentPart[] | null
  reasoningContent?: string | null
  toolCalls?: { id: string, name: string, arguments: string }[]
  toolCallId?: string
}

/** 流式增量回调 */
export interface ChatStreamCallbacks {
  onReasoningDelta?: (delta: string) => void
  onTextDelta?: (delta: string) => void
}

/** 工具声明（JSON Schema） */
export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ChatResult {
  content: string | null
  reasoningContent?: string | null
  toolCalls: { id: string, name: string, arguments: string }[]
  finishReason: string
  usage: { promptTokens: number, completionTokens: number }
}

const MODEL_REQUEST_TIMEOUT_MS = 120_000

interface OpenAiChatResponse {
  choices?: {
    finish_reason?: string
    message?: {
      content?: string | null
      reasoning_content?: string | null
      tool_calls?: { id?: string, function?: { name?: string, arguments?: string } }[]
    }
  }[]
  usage?: { prompt_tokens?: number, completion_tokens?: number }
}

interface OpenAiChatStreamChunk {
  choices?: {
    finish_reason?: string | null
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      tool_calls?: {
        index?: number
        id?: string
        function?: { name?: string, arguments?: string }
      }[]
    }
  }[]
  usage?: { prompt_tokens?: number, completion_tokens?: number } | null
}

@Injectable()
export class DeepseekClient {
  constructor(
    @InjectRepository(GrowthAiProviderEntity)
    private readonly providerRepository: Repository<GrowthAiProviderEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
  ) {}

  /**
   * 解析模型配置：指定 providerId 时取该配置，否则取默认启用配置；
   * 未配置或全部停用抛 EXECUTOR_PROVIDER_INVALID（员工卡与模型配置解耦，复用增长运营的密钥管理）
   */
  async resolveModelConfig(providerId?: string | null): Promise<ModelConfig> {
    const provider = providerId
      ? await this.providerRepository.findOne({
          where: { id: providerId, status: GROWTH_ENABLE_STATUS.ENABLED },
        })
      : await this.providerRepository.findOne({
        where: { isDefault: true, status: GROWTH_ENABLE_STATUS.ENABLED },
      })
      ?? await this.providerRepository.findOne({
        where: { status: GROWTH_ENABLE_STATUS.ENABLED },
        order: { createTime: 'ASC' },
      })

    if (!provider) {
      throw businessError(AiErrorCode.EXECUTOR_PROVIDER_INVALID.message, {
        code: AiErrorCode.EXECUTOR_PROVIDER_INVALID,
      })
    }
    return {
      baseUrl: provider.baseUrl.replace(/\/+$/, ''),
      apiKey: this.credentialsCryptoService.decrypt(provider.apiKeyEncrypted),
      model: provider.modelName,
    }
  }

  /** OpenAI 兼容 chat completions（tool_choice=auto；超时 120s） */
  async chat(config: ModelConfig, messages: LoopMessage[], tools: ToolSpec[]): Promise<ChatResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), MODEL_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: this.serializeMessages(messages),
          ...(tools.length > 0 ? { tools: this.serializeTools(tools), tool_choice: 'auto' } : {}),
        }),
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw businessError(`${AiErrorCode.EXECUTOR_MODEL_FAILED.message}（HTTP ${response.status}）：${errorText.slice(0, 200)}`, {
          code: AiErrorCode.EXECUTOR_MODEL_FAILED,
        })
      }

      const data = (await response.json()) as OpenAiChatResponse
      const choice = data.choices?.[0]
      const toolCalls = (choice?.message?.tool_calls ?? []).map(call => ({
        id: call.id ?? '',
        name: call.function?.name ?? '',
        arguments: call.function?.arguments ?? '{}',
      }))
      return {
        content: choice?.message?.content ?? null,
        reasoningContent: choice?.message?.reasoning_content ?? null,
        toolCalls,
        finishReason: choice?.finish_reason ?? 'stop',
        usage: {
          promptTokens: data.usage?.prompt_tokens ?? 0,
          completionTokens: data.usage?.completion_tokens ?? 0,
        },
      }
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw businessError(`${AiErrorCode.EXECUTOR_MODEL_FAILED.message}：请求超时（>${MODEL_REQUEST_TIMEOUT_MS}ms）`, {
          code: AiErrorCode.EXECUTOR_MODEL_FAILED,
        })
      }
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }

  /** OpenAI 兼容流式 chat completions（跨 TCP 分片按行解析 SSE，实时回调思维链与正文增量并完整聚合 tool_calls） */
  async chatStream(
    config: ModelConfig,
    messages: LoopMessage[],
    tools: ToolSpec[],
    callbacks?: ChatStreamCallbacks,
  ): Promise<ChatResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), MODEL_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          stream: true,
          stream_options: { include_usage: true },
          messages: this.serializeMessages(messages),
          ...(tools.length > 0 ? { tools: this.serializeTools(tools), tool_choice: 'auto' } : {}),
        }),
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw businessError(`${AiErrorCode.EXECUTOR_MODEL_FAILED.message}（HTTP ${response.status}）：${errorText.slice(0, 200)}`, {
          code: AiErrorCode.EXECUTOR_MODEL_FAILED,
        })
      }

      if (!response.body) {
        throw businessError(`${AiErrorCode.EXECUTOR_MODEL_FAILED.message}：流式响应体为空`, {
          code: AiErrorCode.EXECUTOR_MODEL_FAILED,
        })
      }

      const streamBody = response.body as ReadableStream<Uint8Array>
      const reader = streamBody.getReader()
      const decoder = new TextDecoder('utf-8')
      let lineBuffer = ''
      let contentText = ''
      let hasContent = false
      let reasoningText = ''
      let hasReasoning = false
      let finishReason = 'stop'
      let promptTokens = 0
      let completionTokens = 0
      const toolCallMap = new Map<number, { id: string, name: string, arguments: string }>()

      const processLine = (rawLine: string): boolean => {
        const line = rawLine.trim()
        if (!line.startsWith('data:'))
          return false
        const payload = line.slice(5).trim()
        if (!payload)
          return false
        if (payload === '[DONE]')
          return true

        let chunk: OpenAiChatStreamChunk
        try {
          chunk = JSON.parse(payload) as OpenAiChatStreamChunk
        }
        catch {
          return false
        }

        if (chunk.usage) {
          if (typeof chunk.usage.prompt_tokens === 'number')
            promptTokens = chunk.usage.prompt_tokens
          if (typeof chunk.usage.completion_tokens === 'number')
            completionTokens = chunk.usage.completion_tokens
        }

        const choice = chunk.choices?.[0]
        if (choice?.finish_reason)
          finishReason = choice.finish_reason

        const delta = choice?.delta
        if (!delta)
          return false

        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
          hasReasoning = true
          reasoningText += delta.reasoning_content
          callbacks?.onReasoningDelta?.(delta.reasoning_content)
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          hasContent = true
          contentText += delta.content
          callbacks?.onTextDelta?.(delta.content)
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const call of delta.tool_calls) {
            const idx = call.index ?? 0
            let entry = toolCallMap.get(idx)
            if (!entry) {
              entry = { id: '', name: '', arguments: '' }
              toolCallMap.set(idx, entry)
            }
            if (call.id && entry.id !== call.id)
              entry.id += call.id
            if (call.function?.name)
              entry.name += call.function.name
            if (call.function?.arguments)
              entry.arguments += call.function.arguments
          }
        }
        return false
      }

      let streamDone = false
      while (!streamDone) {
        const { done, value } = await reader.read()
        if (done) {
          lineBuffer += decoder.decode()
          if (lineBuffer.trim())
            processLine(lineBuffer)
          break
        }
        lineBuffer += decoder.decode(value, { stream: true })
        let nlIdx = lineBuffer.indexOf('\n')
        while (nlIdx >= 0) {
          const singleLine = lineBuffer.slice(0, nlIdx)
          lineBuffer = lineBuffer.slice(nlIdx + 1)
          if (processLine(singleLine)) {
            streamDone = true
            break
          }
          nlIdx = lineBuffer.indexOf('\n')
        }
      }

      if (streamDone)
        await reader.cancel().catch(() => undefined)

      const toolCalls = [...toolCallMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, entry]) => ({
          id: entry.id,
          name: entry.name,
          arguments: entry.arguments || '{}',
        }))

      return {
        content: hasContent ? contentText : null,
        reasoningContent: hasReasoning ? reasoningText : null,
        toolCalls,
        finishReason,
        usage: { promptTokens, completionTokens },
      }
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw businessError(`${AiErrorCode.EXECUTOR_MODEL_FAILED.message}：请求超时（>${MODEL_REQUEST_TIMEOUT_MS}ms）`, {
          code: AiErrorCode.EXECUTOR_MODEL_FAILED,
        })
      }
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }

  /** 内部消息形态 → OpenAI wire 形态（保留 DeepSeek thinking 模式所需的 reasoning_content 及多模态分片数组） */
  private serializeMessages(messages: LoopMessage[]): unknown[] {
    return messages.map((message) => {
      if (message.role === 'assistant' && message.toolCalls) {
        return {
          role: 'assistant',
          content: typeof message.content === 'string' ? message.content : '',
          ...(message.reasoningContent !== undefined && message.reasoningContent !== null
            ? { reasoning_content: message.reasoningContent }
            : {}),
          tool_calls: message.toolCalls.map(call => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: call.arguments },
          })),
        }
      }
      if (message.role === 'tool') {
        return {
          role: 'tool',
          tool_call_id: message.toolCallId,
          content: typeof message.content === 'string' ? message.content : '',
        }
      }
      return { role: message.role, content: message.content }
    })
  }

  /** 工具声明 → OpenAI wire 形态 */
  private serializeTools(tools: ToolSpec[]): unknown[] {
    return tools.map(tool => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }))
  }
}
