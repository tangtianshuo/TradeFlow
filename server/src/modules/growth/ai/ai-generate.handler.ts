/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 文案草稿异步生成处理器（growth.ai.generate）：调用 OpenAI 兼容接口并在异常时置为 FAILED 供人工降级
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { GrowthAiDraftEntity } from '../entities/growth-ai-draft.entity'
import { GrowthAiProviderEntity } from '../entities/growth-ai-provider.entity'
import {
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_SOURCE_TYPE,
  GROWTH_ENABLE_STATUS,
  GROWTH_OUTBOX_TASKS,
  type GrowthDraftContentPayload,
} from '../growth.constants'

const AI_REQUEST_TIMEOUT_MS = 30_000

interface OpenAiChatCompletionResponse {
  choices?: {
    message?: {
      content?: string
    }
  }[]
}

@Injectable()
export class GrowthAiGenerateHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(GrowthAiGenerateHandler.name)
  readonly taskType = GROWTH_OUTBOX_TASKS.AI_GENERATE

  constructor(
    @InjectRepository(GrowthAiDraftEntity)
    private readonly draftRepository: Repository<GrowthAiDraftEntity>,
    @InjectRepository(GrowthAiProviderEntity)
    private readonly providerRepository: Repository<GrowthAiProviderEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly skuVersionRepository: Repository<PimSkuVersionEntity>,
    private readonly credentialsCryptoService: CredentialsCryptoService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const draftId = typeof task.payload.draftId === 'string' ? task.payload.draftId : ''
    if (!draftId)
      throw new Error('AI 草稿生成任务载荷缺少 draftId')

    const draft = await this.draftRepository.findOne({ where: { id: draftId } })
    if (!draft) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '草稿记录不存在或已删除' },
      }
    }

    if (
      draft.status === GROWTH_AI_DRAFT_STATUS.EDITED
      || draft.status === GROWTH_AI_DRAFT_STATUS.PUBLISHED
    ) {
      return {
        outcome: 'succeeded',
        result: { skipped: true, reason: '草稿已被人工编辑或采纳，保留人工成果' },
      }
    }

    try {
      const provider = await this.resolveEnabledProvider(draft.providerId)
      if (!provider)
        throw new Error('未找到启用的 AI 模型配置')

      const apiKey = this.credentialsCryptoService.decrypt(provider.apiKeyEncrypted)
      const [product, skuVersion] = await Promise.all([
        draft.productId ? this.productRepository.findOne({ where: { id: draft.productId } }) : null,
        draft.skuVersionId ? this.skuVersionRepository.findOne({ where: { id: draft.skuVersionId } }) : null,
      ])

      const parsedOutput = await this.requestOpenAiCompatible(provider, apiKey, draft, product, skuVersion)

      draft.aiOutput = parsedOutput
      draft.finalContent = parsedOutput
      draft.sourceType = GROWTH_AI_SOURCE_TYPE.AI_GENERATED
      draft.status = GROWTH_AI_DRAFT_STATUS.GENERATED
      draft.lastError = null
      await this.draftRepository.save(draft)

      this.logger.log(`AI 草稿生成成功 [draftId=${draft.id}, model=${provider.modelName}]`)

      return {
        outcome: 'succeeded',
        result: {
          draftId: draft.id,
          modelName: provider.modelName,
          status: draft.status,
        },
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      draft.status = GROWTH_AI_DRAFT_STATUS.FAILED
      draft.lastError = message
      await this.draftRepository.save(draft)

      this.logger.warn(`AI 草稿生成失败，已置为待人工降级 [draftId=${draft.id}]：${message}`)
      throw err
    }
  }

  private async resolveEnabledProvider(providerId: string | null): Promise<GrowthAiProviderEntity | null> {
    if (providerId) {
      return this.providerRepository.findOne({
        where: { id: providerId, status: GROWTH_ENABLE_STATUS.ENABLED },
      })
    }
    const defaultProvider = await this.providerRepository.findOne({
      where: { isDefault: true, status: GROWTH_ENABLE_STATUS.ENABLED },
    })
    if (defaultProvider)
      return defaultProvider
    return this.providerRepository.findOne({
      where: { status: GROWTH_ENABLE_STATUS.ENABLED },
      order: { createTime: 'ASC' },
    })
  }

  private async requestOpenAiCompatible(
    provider: GrowthAiProviderEntity,
    apiKey: string,
    draft: GrowthAiDraftEntity,
    product: PimProductEntity | null,
    skuVersion: PimSkuVersionEntity | null,
  ): Promise<GrowthDraftContentPayload> {
    const endpoint = `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`
    const prompt = this.buildUserPrompt(draft, product, skuVersion)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: provider.modelName,
          temperature: 0.4,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                '你是专业的 B2B 外贸独立站文案专家。必须严格输出合法 JSON 对象，字段包含 title、summary、body、seo(title/description/keywords/slug)、posts（数组）。严禁捏造未提供的认证或规格参数。',
            },
            {
              role: 'user',
              content: prompt,
            },
          ],
        }),
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw new Error(`模型接口响应异常（HTTP ${response.status}）：${errorText.slice(0, 200)}`)
      }

      const data = (await response.json()) as OpenAiChatCompletionResponse
      const rawContent = data.choices?.[0]?.message?.content?.trim()
      if (!rawContent)
        throw new Error('模型返回内容为空')

      return this.parseModelJson(rawContent)
    }
    catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError')
        throw new Error(`模型请求超时（>${AI_REQUEST_TIMEOUT_MS}ms）`)
      throw err
    }
    finally {
      clearTimeout(timer)
    }
  }

  private buildUserPrompt(
    draft: GrowthAiDraftEntity,
    product: PimProductEntity | null,
    skuVersion: PimSkuVersionEntity | null,
  ): string {
    const typeLabelMap: Record<number, string> = {
      [GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL]: '产品详情页文案',
      [GROWTH_AI_DRAFT_TYPE.SEO_META]: 'SEO Meta 信息',
      [GROWTH_AI_DRAFT_TYPE.SOCIAL_PACK]: '社媒推广文案包',
    }
    const context = {
      locale: draft.locale,
      draftType: typeLabelMap[draft.draftType] ?? '产品详情页文案',
      promptInputs: draft.promptInputs ?? {},
      product: product
        ? {
            spuCode: product.spuCode,
            brandName: product.brandName,
            nameI18n: product.nameI18n,
            summaryI18n: product.summaryI18n,
            descriptionI18n: product.descriptionI18n,
          }
        : null,
      skuVersion: skuVersion
        ? {
            skuCode: skuVersion.skuCodeSnapshot,
            versionNo: skuVersion.versionNo,
            nameI18n: skuVersion.nameI18nSnapshot,
            unit: skuVersion.unitSnapshot,
            moq: skuVersion.moqSnapshot,
            hsCode: skuVersion.hsCodeSnapshot,
            specs: skuVersion.specSnapshot,
          }
        : null,
    }
    return `请根据以下结构化商品上下文生成语种为 "${draft.locale}" 的 JSON 文案：\n${JSON.stringify(context)}`
  }

  private parseModelJson(raw: string): GrowthDraftContentPayload {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim()

    let parsed: unknown
    try {
      parsed = JSON.parse(cleaned)
    }
    catch {
      throw new Error('模型输出不是合法 JSON 格式')
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error('模型输出结构非法：必须为 JSON 对象')

    return parsed as GrowthDraftContentPayload
  }
}
