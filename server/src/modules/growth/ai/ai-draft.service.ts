/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 文案草稿服务：排队生成入队、失败重试、人工审校/降级编辑与采纳回写 pim_site_product / cms_page_block
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { CmsPageBlockEntity } from '../../cms/entities/cms-page-block.entity'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CmsErrorCode } from '../../cms/error-codes'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { PimErrorCode } from '../../pim/error-codes'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GrowthAiDraftEntity } from '../entities/growth-ai-draft.entity'
import { GrowthAiProviderEntity } from '../entities/growth-ai-provider.entity'
import { GrowthErrorCode } from '../error-codes'
import {
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_SOURCE_TYPE,
  GROWTH_ENABLE_STATUS,
  GROWTH_OUTBOX_TASKS,
  type GrowthDraftContentPayload,
} from '../growth.constants'
import type {
  AiDraftApplyDto,
  AiDraftEditDto,
  AiDraftGenerateDto,
  AiDraftPageDto,
  AiDraftRetryDto,
  AiDraftVo,
} from './dto/ai.dto'

@Injectable()
export class GrowthAiDraftService {
  constructor(
    @InjectRepository(GrowthAiDraftEntity)
    private readonly draftRepository: Repository<GrowthAiDraftEntity>,
    @InjectRepository(GrowthAiProviderEntity)
    private readonly providerRepository: Repository<GrowthAiProviderEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsPageBlockEntity)
    private readonly pageBlockRepository: Repository<CmsPageBlockEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly skuVersionRepository: Repository<PimSkuVersionEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly outboxService: OutboxService,
  ) {}

  /** 分页查询 AI 草稿列表（受 SiteScopeService 保护） */
  async getPage(dto: AiDraftPageDto, userId: string): Promise<PageResult<AiDraftVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.draftRepository
      .createQueryBuilder('draft')
      .orderBy('draft.createTime', 'DESC')

    if (dto.siteId) {
      qb.andWhere('draft.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('draft.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.productId)
      qb.andWhere('draft.productId = :productId', { productId: dto.productId })
    if (dto.status !== undefined)
      qb.andWhere('draft.status = :status', { status: dto.status })
    if (dto.draftType !== undefined)
      qb.andWhere('draft.draftType = :draftType', { draftType: dto.draftType })
    if (dto.locale)
      qb.andWhere('draft.locale = :locale', { locale: dto.locale.trim() })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toVo(item)),
      total,
    }
  }

  /** 查询单个 AI 草稿详情与版本对比 */
  async getById(id: string, userId: string): Promise<AiDraftVo> {
    const draft = await this.getDraftExists(id)
    await this.siteScopeService.assertSiteAccess(userId, draft.siteId)
    return this.toVo(draft)
  }

  /**
   * 发起 AI 草稿生成（或创建纯人工草稿 sourceType=3）。
   * 若未配置可用模型且未显式指定 providerId，则无缝降级为 FAILED 状态以便运营直接人工编写。
   */
  async generate(dto: AiDraftGenerateDto, userId: string): Promise<AiDraftVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    await this.assertSiteExists(dto.siteId)

    if (dto.productId) {
      const product = await this.productRepository.findOne({ where: { id: dto.productId } })
      if (!product) {
        throw businessError(PimErrorCode.PRODUCT_NOT_EXISTS.message, {
          code: PimErrorCode.PRODUCT_NOT_EXISTS,
        })
      }
    }

    if (dto.skuVersionId) {
      const skuVersion = await this.skuVersionRepository.findOne({ where: { id: dto.skuVersionId } })
      if (!skuVersion) {
        throw businessError(PimErrorCode.SKU_VERSION_NOT_EXISTS.message, {
          code: PimErrorCode.SKU_VERSION_NOT_EXISTS,
        })
      }
    }

    const locale = (dto.locale ?? 'en').trim()
    const draftType = dto.draftType ?? GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL
    const promptInputs = dto.promptInputs ?? {}
    const isManual = dto.manualOnly === true || dto.sourceType === GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK

    if (isManual) {
      const entity = this.draftRepository.create({
        siteId: dto.siteId,
        productId: dto.productId ?? null,
        skuVersionId: dto.skuVersionId ?? null,
        providerId: null,
        locale,
        draftType,
        sourceType: GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK,
        promptInputs,
        aiOutput: null,
        finalContent: dto.finalContent ?? null,
        status: GROWTH_AI_DRAFT_STATUS.EDITED,
        lastError: null,
        appliedTarget: null,
        appliedAt: null,
      })
      const saved = await this.draftRepository.save(entity)
      return this.toVo(saved)
    }

    const provider = await this.resolveProvider(dto.providerId ?? undefined, !dto.providerId)

    if (!provider) {
      const entity = this.draftRepository.create({
        siteId: dto.siteId,
        productId: dto.productId ?? null,
        skuVersionId: dto.skuVersionId ?? null,
        providerId: null,
        locale,
        draftType,
        sourceType: GROWTH_AI_SOURCE_TYPE.AI_GENERATED,
        promptInputs,
        aiOutput: null,
        finalContent: null,
        status: GROWTH_AI_DRAFT_STATUS.FAILED,
        lastError: '未配置可用的 AI 模型提供商，请切换模型或直接人工编写',
        appliedTarget: null,
        appliedAt: null,
      })
      const saved = await this.draftRepository.save(entity)
      return this.toVo(saved)
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const draftRepo = manager.getRepository(GrowthAiDraftEntity)
      const entity = draftRepo.create({
        siteId: dto.siteId,
        productId: dto.productId ?? null,
        skuVersionId: dto.skuVersionId ?? null,
        providerId: provider.id,
        locale,
        draftType,
        sourceType: GROWTH_AI_SOURCE_TYPE.AI_GENERATED,
        promptInputs,
        aiOutput: null,
        finalContent: null,
        status: GROWTH_AI_DRAFT_STATUS.QUEUED,
        lastError: null,
        appliedTarget: null,
        appliedAt: null,
      })
      const created = await draftRepo.save(entity)

      await this.outboxService.enqueue(
        {
          taskType: GROWTH_OUTBOX_TASKS.AI_GENERATE,
          idempotencyKey: `growth:ai:draft:${created.id}:v1`,
          connectionKey: `ai:${provider.id}`,
          isOutbound: false,
          payload: {
            draftId: created.id,
            attemptTag: 1,
          },
        },
        manager,
      )

      return created
    })

    return this.toVo(saved)
  }

  /** 重试失败的 AI 草稿生成任务 */
  async retry(id: string, dto: AiDraftRetryDto, userId: string): Promise<AiDraftVo> {
    const draft = await this.getDraftExists(id)
    await this.siteScopeService.assertSiteAccess(userId, draft.siteId)

    if (draft.status !== GROWTH_AI_DRAFT_STATUS.FAILED) {
      throw businessError(GrowthErrorCode.AI_DRAFT_STATUS_INVALID.message, {
        code: GrowthErrorCode.AI_DRAFT_STATUS_INVALID,
      })
    }

    const provider = await this.resolveProvider(dto.providerId ?? draft.providerId ?? undefined, false)
    if (!provider) {
      throw businessError(GrowthErrorCode.AI_PROVIDER_NOT_EXISTS.message, {
        code: GrowthErrorCode.AI_PROVIDER_NOT_EXISTS,
      })
    }

    const attemptTag = Date.now()
    const saved = await this.dataSource.transaction(async (manager) => {
      const draftRepo = manager.getRepository(GrowthAiDraftEntity)
      draft.providerId = provider.id
      draft.sourceType = GROWTH_AI_SOURCE_TYPE.AI_GENERATED
      draft.status = GROWTH_AI_DRAFT_STATUS.QUEUED
      draft.lastError = null
      const updated = await draftRepo.save(draft)

      await this.outboxService.enqueue(
        {
          taskType: GROWTH_OUTBOX_TASKS.AI_GENERATE,
          idempotencyKey: `growth:ai:draft:${updated.id}:v${attemptTag}`,
          connectionKey: `ai:${provider.id}`,
          isOutbound: false,
          payload: {
            draftId: updated.id,
            attemptTag,
          },
        },
        manager,
      )

      return updated
    })

    return this.toVo(saved)
  }

  /**
   * 人工审校与降级编辑 finalContent。
   * AI 生成成功态（GENERATED）、AI 失败态（FAILED）与已编辑态（EDITED）均允许人工编辑保存。
   */
  async editDraft(id: string, dto: AiDraftEditDto, userId: string): Promise<AiDraftVo> {
    const draft = await this.getDraftExists(id)
    await this.siteScopeService.assertSiteAccess(userId, draft.siteId)

    const editableStatuses: number[] = [
      GROWTH_AI_DRAFT_STATUS.GENERATED,
      GROWTH_AI_DRAFT_STATUS.FAILED,
      GROWTH_AI_DRAFT_STATUS.EDITED,
    ]
    if (!editableStatuses.includes(draft.status)) {
      throw businessError(GrowthErrorCode.AI_DRAFT_STATUS_INVALID.message, {
        code: GrowthErrorCode.AI_DRAFT_STATUS_INVALID,
      })
    }

    draft.finalContent = dto.finalContent
    draft.sourceType = draft.aiOutput
      ? GROWTH_AI_SOURCE_TYPE.AI_HUMAN_EDITED
      : GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK
    draft.status = GROWTH_AI_DRAFT_STATUS.EDITED

    const saved = await this.draftRepository.save(draft)
    return this.toVo(saved)
  }

  /**
   * 采纳审校后的草稿正文，回写到 pim_site_product 或 cms_page_block。
   * 强制校验草稿正文非空（为空抛出 AI_DRAFT_APPLY_EMPTY）及站点权限。
   */
  async applyDraft(id: string, dto: AiDraftApplyDto, userId: string): Promise<AiDraftVo> {
    const draft = await this.getDraftExists(id)
    await this.siteScopeService.assertSiteAccess(userId, draft.siteId)

    const applicableStatuses: number[] = [
      GROWTH_AI_DRAFT_STATUS.GENERATED,
      GROWTH_AI_DRAFT_STATUS.EDITED,
    ]
    if (!applicableStatuses.includes(draft.status)) {
      throw businessError(GrowthErrorCode.AI_DRAFT_STATUS_INVALID.message, {
        code: GrowthErrorCode.AI_DRAFT_STATUS_INVALID,
      })
    }

    if (!this.hasMeaningfulContent(draft.finalContent)) {
      throw businessError(GrowthErrorCode.AI_DRAFT_APPLY_EMPTY.message, {
        code: GrowthErrorCode.AI_DRAFT_APPLY_EMPTY,
      })
    }

    const content = draft.finalContent!
    const locale = draft.locale || 'en'

    const saved = await this.dataSource.transaction(async (manager) => {
      const draftRepo = manager.getRepository(GrowthAiDraftEntity)
      let appliedTarget: string

      if (dto.targetType === 'pim_site_product') {
        const siteProductRepo = manager.getRepository(PimSiteProductEntity)
        const siteProduct = dto.targetId
          ? await siteProductRepo.findOne({ where: { id: dto.targetId, siteId: draft.siteId } })
          : draft.productId
            ? await siteProductRepo.findOne({
                where: { siteId: draft.siteId, productId: draft.productId },
              })
            : null

        if (!siteProduct) {
          throw businessError(PimErrorCode.SITE_PRODUCT_NOT_EXISTS.message, {
            code: PimErrorCode.SITE_PRODUCT_NOT_EXISTS,
          })
        }

        this.applyToSiteProduct(siteProduct, locale, content)
        await siteProductRepo.save(siteProduct)
        appliedTarget = `pim_site_product:${siteProduct.id}`
      }
      else {
        if (!dto.targetId) {
          throw businessError('采纳到页面区块时必须指定目标区块 ID', {
            code: GrowthErrorCode.AI_DRAFT_STATUS_INVALID,
          })
        }
        const blockRepo = manager.getRepository(CmsPageBlockEntity)
        const block = await blockRepo.findOne({
          where: { id: dto.targetId, siteId: draft.siteId },
        })
        if (!block) {
          throw businessError('目标页面区块不存在或不属于当前站点', {
            code: GrowthErrorCode.AI_DRAFT_STATUS_INVALID,
          })
        }

        this.applyToPageBlock(block, locale, content)
        await blockRepo.save(block)
        appliedTarget = `cms_page_block:${block.id}`
      }

      draft.status = GROWTH_AI_DRAFT_STATUS.PUBLISHED
      draft.appliedTarget = appliedTarget
      draft.appliedAt = new Date()
      return draftRepo.save(draft)
    })

    return this.toVo(saved)
  }

  /** 判断草稿正文是否存在非空实质内容 */
  hasMeaningfulContent(content: GrowthDraftContentPayload | null | undefined): boolean {
    if (!content || typeof content !== 'object')
      return false

    const hasText = (val: unknown): boolean => typeof val === 'string' && val.trim().length > 0

    if (hasText(content.title) || hasText(content.summary) || hasText(content.body))
      return true

    if (content.seo && typeof content.seo === 'object') {
      const seo = content.seo
      if (hasText(seo.title) || hasText(seo.description) || hasText(seo.keywords) || hasText(seo.slug))
        return true
    }

    if (Array.isArray(content.posts) && content.posts.length > 0) {
      return content.posts.some(
        post => post && typeof post === 'object' && Object.values(post).some(hasText),
      )
    }

    return Object.entries(content).some(([key, value]) => {
      if (key === 'seo' || key === 'posts')
        return false
      return hasText(value)
    })
  }

  private applyToSiteProduct(
    siteProduct: PimSiteProductEntity,
    locale: string,
    content: GrowthDraftContentPayload,
  ): void {
    if (typeof content.title === 'string' && content.title.trim()) {
      siteProduct.overrideTitleI18n = {
        ...(siteProduct.overrideTitleI18n ?? {}),
        [locale]: content.title.trim(),
      }
    }
    if (typeof content.summary === 'string' && content.summary.trim()) {
      siteProduct.overrideSummaryI18n = {
        ...(siteProduct.overrideSummaryI18n ?? {}),
        [locale]: content.summary.trim(),
      }
    }
    if (typeof content.body === 'string' && content.body.trim()) {
      siteProduct.overrideDescriptionI18n = {
        ...(siteProduct.overrideDescriptionI18n ?? {}),
        [locale]: content.body.trim(),
      }
    }
    if (content.seo && typeof content.seo === 'object') {
      const nextSeo = { ...(siteProduct.overrideSeoI18n ?? {}) }
      if (typeof content.seo.title === 'string' && content.seo.title.trim())
        nextSeo.title = { ...(nextSeo.title ?? {}), [locale]: content.seo.title.trim() }
      if (typeof content.seo.description === 'string' && content.seo.description.trim()) {
        nextSeo.description = {
          ...(nextSeo.description ?? {}),
          [locale]: content.seo.description.trim(),
        }
      }
      if (typeof content.seo.keywords === 'string' && content.seo.keywords.trim())
        nextSeo.keywords = { ...(nextSeo.keywords ?? {}), [locale]: content.seo.keywords.trim() }
      if (typeof content.seo.slug === 'string' && content.seo.slug.trim())
        nextSeo.slug = { ...(nextSeo.slug ?? {}), [locale]: content.seo.slug.trim() }
      siteProduct.overrideSeoI18n = nextSeo
    }
  }

  private applyToPageBlock(
    block: CmsPageBlockEntity,
    locale: string,
    content: GrowthDraftContentPayload,
  ): void {
    const existingContentI18n = block.contentI18n ?? {}
    const existingLocaleObj = (
      existingContentI18n[locale]
      && typeof existingContentI18n[locale] === 'object'
      && !Array.isArray(existingContentI18n[locale])
    )
      ? (existingContentI18n[locale] as Record<string, unknown>)
      : {}

    const patch: Record<string, unknown> = { ...existingLocaleObj }
    if (typeof content.title === 'string' && content.title.trim())
      patch.title = content.title.trim()
    if (typeof content.summary === 'string' && content.summary.trim())
      patch.summary = content.summary.trim()
    if (typeof content.body === 'string' && content.body.trim())
      patch.body = content.body.trim()
    if (content.seo && typeof content.seo === 'object')
      patch.seo = content.seo
    if (Array.isArray(content.posts) && content.posts.length > 0)
      patch.posts = content.posts

    block.contentI18n = {
      ...existingContentI18n,
      [locale]: patch,
    }
    block.isOverridden = true
  }

  private async resolveProvider(
    providerId: string | undefined,
    allowMissingDefault: boolean,
  ): Promise<GrowthAiProviderEntity | null> {
    if (providerId) {
      const provider = await this.providerRepository.findOne({
        where: { id: providerId, status: GROWTH_ENABLE_STATUS.ENABLED },
      })
      if (!provider) {
        throw businessError(GrowthErrorCode.AI_PROVIDER_NOT_EXISTS.message, {
          code: GrowthErrorCode.AI_PROVIDER_NOT_EXISTS,
        })
      }
      return provider
    }

    const defaultProvider = await this.providerRepository.findOne({
      where: { isDefault: true, status: GROWTH_ENABLE_STATUS.ENABLED },
    })
    if (defaultProvider)
      return defaultProvider

    const fallbackProvider = await this.providerRepository.findOne({
      where: { status: GROWTH_ENABLE_STATUS.ENABLED },
      order: { createTime: 'ASC' },
    })
    if (fallbackProvider)
      return fallbackProvider

    if (!allowMissingDefault) {
      throw businessError(GrowthErrorCode.AI_PROVIDER_NOT_EXISTS.message, {
        code: GrowthErrorCode.AI_PROVIDER_NOT_EXISTS,
      })
    }

    return null
  }

  private async resolveAllowedSiteIds(
    userId: string,
    requestedSiteId?: string,
  ): Promise<string[] | 'ALL'> {
    if (requestedSiteId) {
      await this.siteScopeService.assertSiteAccess(userId, requestedSiteId)
      return [requestedSiteId]
    }
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
    return scope.isAllScope ? 'ALL' : scope.allowedSiteIds
  }

  private async assertSiteExists(siteId: string): Promise<void> {
    const site = await this.siteRepository.findOne({ where: { id: siteId } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }
  }

  private async getDraftExists(id: string): Promise<GrowthAiDraftEntity> {
    const draft = await this.draftRepository.findOne({ where: { id } })
    if (!draft) {
      throw businessError(GrowthErrorCode.AI_DRAFT_NOT_EXISTS.message, {
        code: GrowthErrorCode.AI_DRAFT_NOT_EXISTS,
      })
    }
    return draft
  }

  private toVo(entity: GrowthAiDraftEntity): AiDraftVo {
    return {
      id: entity.id,
      siteId: entity.siteId,
      productId: entity.productId,
      skuVersionId: entity.skuVersionId,
      providerId: entity.providerId,
      locale: entity.locale,
      draftType: entity.draftType,
      sourceType: entity.sourceType,
      promptInputs: entity.promptInputs ?? {},
      aiOutput: entity.aiOutput,
      finalContent: entity.finalContent,
      status: entity.status,
      lastError: entity.lastError,
      appliedTarget: entity.appliedTarget,
      appliedAt: entity.appliedAt,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
