/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量建站服务：支持按 clientBatchKey 幂等建站、逐站独立事务故障隔离与失败项续跑
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CMS_DNS_STATUS,
  CMS_PAGE_TYPE,
  CMS_PROVISION_BATCH_STATUS,
  CMS_PROVISION_ITEM_STATUS,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
} from '../cms.constants'
import { normalizeHost, normalizePageSlug } from '../cms.utils'
import { CmsCollectionEntity } from '../entities/cms-collection.entity'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsProvisionBatchEntity } from '../entities/cms-provision-batch.entity'
import { CmsProvisionItemEntity } from '../entities/cms-provision-item.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsTemplateEntity } from '../entities/cms-template.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsCollectionService } from '../template/collection.service'
import type {
  CreateProvisionBatchDto,
  ProvisionBatchVo,
  ProvisionItemVo,
  RetryProvisionFailedDto,
} from './dto/provision.dto'

@Injectable()
export class CmsProvisionService {
  private readonly logger = new Logger(CmsProvisionService.name)

  constructor(
    @InjectRepository(CmsProvisionBatchEntity)
    private readonly batchRepository: Repository<CmsProvisionBatchEntity>,
    @InjectRepository(CmsProvisionItemEntity)
    private readonly itemRepository: Repository<CmsProvisionItemEntity>,
    @InjectRepository(CmsTemplateEntity)
    private readonly templateRepository: Repository<CmsTemplateEntity>,
    @InjectRepository(CmsCollectionEntity)
    private readonly collectionRepository: Repository<CmsCollectionEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly collectionService: CmsCollectionService,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
  ) {}

  private async assertProvisionBatchAccess(
    userId: string | undefined,
    batch?: CmsProvisionBatchEntity,
    allowCreatorRead = false,
  ): Promise<void> {
    if (!userId || !this.siteScopeService)
      return
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (scope.isAllScope)
      return
    if (allowCreatorRead && scope.hasValidScope && batch?.creator === userId)
      return
    throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
    })
  }

  /** 幂等创建批量建站批次：相同 clientBatchKey 直接返回既有批次与子项结果 */
  async createBatch(dto: CreateProvisionBatchDto, userId?: string): Promise<ProvisionBatchVo> {
    await this.assertProvisionBatchAccess(userId)
    const clientBatchKey = dto.clientBatchKey.trim()

    const existingBatch = await this.batchRepository.findOne({ where: { clientBatchKey } })
    if (existingBatch) {
      const existingItems = await this.itemRepository.find({
        where: { batchId: existingBatch.id },
        order: { createTime: 'ASC' },
      })
      return this.toBatchVo(existingBatch, existingItems, true)
    }

    const template = await this.templateRepository.findOne({ where: { id: dto.templateId } })
    if (!template) {
      throw businessError(CmsErrorCode.TEMPLATE_NOT_EXISTS.message, {
        code: CmsErrorCode.TEMPLATE_NOT_EXISTS,
      })
    }

    let collection: CmsCollectionEntity | null = null
    if (dto.collectionId) {
      collection = await this.collectionRepository.findOne({ where: { id: dto.collectionId } })
      if (!collection) {
        throw businessError(CmsErrorCode.COLLECTION_NOT_EXISTS.message, {
          code: CmsErrorCode.COLLECTION_NOT_EXISTS,
        })
      }
    }

    const locales = [...new Set(dto.locales.map(l => l.trim()).filter(Boolean))]
    if (locales.length === 0)
      throw businessError('至少配置一个有效语种')

    const seenSiteCodes = new Set<string>()
    for (const siteInput of dto.sites) {
      const code = siteInput.siteCode.trim()
      if (seenSiteCodes.has(code))
        throw businessError(`批建清单中存在重复站点编码：${code}`)
      seenSiteCodes.add(code)
    }

    const batch = await this.batchRepository.save(
      this.batchRepository.create({
        clientBatchKey,
        templateId: template.id,
        collectionId: collection?.id ?? null,
        locales,
        status: CMS_PROVISION_BATCH_STATUS.PROCESSING,
        totalCount: dto.sites.length,
        successCount: 0,
        failedCount: 0,
      }),
    )

    const itemsToSave = dto.sites.map((siteInput) => {
      const siteCode = siteInput.siteCode.trim()
      let normalizedHost = siteInput.primaryHost.trim().toLowerCase()
      try {
        normalizedHost = normalizeHost(siteInput.primaryHost)
      }
      catch {
        // 保留原始输入以便在逐站执行阶段标记失败并产出清晰诊断信息
      }

      const trimmedDefaultLocale = siteInput.defaultLocale?.trim()
      return this.itemRepository.create({
        batchId: batch.id,
        siteCode,
        primaryHost: normalizedHost,
        inputPayload: {
          siteCode,
          siteName: siteInput.siteName.trim(),
          primaryHost: siteInput.primaryHost.trim(),
          defaultLocale: trimmedDefaultLocale && trimmedDefaultLocale.length > 0 ? trimmedDefaultLocale : locales[0],
          themeConfig: siteInput.themeConfig ?? {},
          contactConfig: siteInput.contactConfig ?? {},
          navigationI18n: siteInput.navigationI18n ?? {},
        },
        createdSiteId: null,
        status: CMS_PROVISION_ITEM_STATUS.PENDING,
        errorMessage: null,
      })
    })

    const savedItems = await this.itemRepository.save(itemsToSave)
    const assignableProductIds = collection
      ? await this.resolveAssignableProductIds(collection)
      : []

    await this.executeItems(batch, savedItems, template, assignableProductIds)
    return this.toBatchVo(batch, savedItems, false)
  }

  /** 查询批量建站批次及各站明细 */
  async getById(id: string, userId?: string): Promise<ProvisionBatchVo> {
    const batch = await this.batchRepository.findOne({ where: { id } })
    if (!batch) {
      throw businessError(CmsErrorCode.PROVISION_BATCH_NOT_EXISTS.message, {
        code: CmsErrorCode.PROVISION_BATCH_NOT_EXISTS,
      })
    }
    await this.assertProvisionBatchAccess(userId, batch, true)

    const items = await this.itemRepository.find({
      where: { batchId: batch.id },
      order: { createTime: 'ASC' },
    })

    return this.toBatchVo(batch, items, false)
  }

  /** 仅重试批次中失败或待执行子项（已成功站点严格跳过） */
  async retryFailed(id: string, dto: RetryProvisionFailedDto, userId?: string): Promise<ProvisionBatchVo> {
    const batch = await this.batchRepository.findOne({ where: { id } })
    if (!batch) {
      throw businessError(CmsErrorCode.PROVISION_BATCH_NOT_EXISTS.message, {
        code: CmsErrorCode.PROVISION_BATCH_NOT_EXISTS,
      })
    }
    await this.assertProvisionBatchAccess(userId, batch, false)

    const template = await this.templateRepository.findOne({ where: { id: batch.templateId } })
    if (!template) {
      throw businessError(CmsErrorCode.TEMPLATE_NOT_EXISTS.message, {
        code: CmsErrorCode.TEMPLATE_NOT_EXISTS,
      })
    }

    let collection: CmsCollectionEntity | null = null
    if (batch.collectionId)
      collection = await this.collectionRepository.findOne({ where: { id: batch.collectionId } })

    const items = await this.itemRepository.find({
      where: { batchId: batch.id },
      order: { createTime: 'ASC' },
    })

    const overrideMap = new Map(
      (dto.overrides ?? []).map(override => [override.itemId, override]),
    )

    const targetItems: CmsProvisionItemEntity[] = []
    for (const item of items) {
      if (item.status === CMS_PROVISION_ITEM_STATUS.SUCCEEDED)
        continue

      const override = overrideMap.get(item.id)
      if (override) {
        if (override.siteCode !== undefined) {
          item.siteCode = override.siteCode.trim()
          item.inputPayload = { ...item.inputPayload, siteCode: item.siteCode }
        }
        if (override.siteName !== undefined) {
          item.inputPayload = { ...item.inputPayload, siteName: override.siteName.trim() }
        }
        if (override.primaryHost !== undefined) {
          const rawHost = override.primaryHost.trim()
          item.inputPayload = { ...item.inputPayload, primaryHost: rawHost }
          try {
            item.primaryHost = normalizeHost(rawHost)
          }
          catch {
            item.primaryHost = rawHost.toLowerCase()
          }
        }
        await this.itemRepository.save(item)
      }

      targetItems.push(item)
    }

    if (targetItems.length > 0) {
      const assignableProductIds = collection
        ? await this.resolveAssignableProductIds(collection)
        : []
      await this.executeItems(batch, targetItems, template, assignableProductIds, items)
    }

    return this.toBatchVo(batch, items, false)
  }

  private async executeItems(
    batch: CmsProvisionBatchEntity,
    itemsToRun: CmsProvisionItemEntity[],
    template: CmsTemplateEntity,
    assignableProductIds: string[],
    allItemsOverride?: CmsProvisionItemEntity[],
  ): Promise<void> {
    for (const item of itemsToRun) {
      if (item.status === CMS_PROVISION_ITEM_STATUS.SUCCEEDED)
        continue

      try {
        const createdSiteId = await this.provisionSingleItem(
          batch,
          item,
          template,
          assignableProductIds,
        )
        item.status = CMS_PROVISION_ITEM_STATUS.SUCCEEDED
        item.createdSiteId = createdSiteId
        item.errorMessage = null
        await this.itemRepository.save(item)
      }
      catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        item.status = CMS_PROVISION_ITEM_STATUS.FAILED
        item.errorMessage = message
        await this.itemRepository.save(item)
        this.logger.warn(
          `批量建站单站失败 [batchId=${batch.id}, siteCode=${item.siteCode}]：${message}`,
        )
      }
    }

    const allItems = allItemsOverride ?? itemsToRun
    const successCount = allItems.filter(
      item => item.status === CMS_PROVISION_ITEM_STATUS.SUCCEEDED,
    ).length
    const failedCount = allItems.filter(
      item => item.status === CMS_PROVISION_ITEM_STATUS.FAILED,
    ).length

    batch.successCount = successCount
    batch.failedCount = failedCount
    if (failedCount === 0)
      batch.status = CMS_PROVISION_BATCH_STATUS.ALL_SUCCEEDED
    else if (successCount === 0)
      batch.status = CMS_PROVISION_BATCH_STATUS.ALL_FAILED
    else
      batch.status = CMS_PROVISION_BATCH_STATUS.PARTIAL_SUCCESS

    await this.batchRepository.save(batch)
  }

  /** 单站独立事务创建：站点 + 主域 + 默认页面/区块 + 批量初始化 pim_site_product */
  private async provisionSingleItem(
    batch: CmsProvisionBatchEntity,
    item: CmsProvisionItemEntity,
    template: CmsTemplateEntity,
    assignableProductIds: string[],
  ): Promise<string> {
    const rawHost = typeof item.inputPayload.primaryHost === 'string'
      ? item.inputPayload.primaryHost
      : item.primaryHost
    const normalizedHost = normalizeHost(rawHost)
    const siteCode = item.siteCode.trim()
    const siteName = typeof item.inputPayload.siteName === 'string' && item.inputPayload.siteName.trim()
      ? item.inputPayload.siteName.trim()
      : siteCode
    const defaultLocale = typeof item.inputPayload.defaultLocale === 'string' && item.inputPayload.defaultLocale.trim()
      ? item.inputPayload.defaultLocale.trim()
      : (batch.locales[0] ?? 'en')

    return this.dataSource.transaction(async (manager) => {
      const siteRepo = manager.getRepository(CmsSiteEntity)
      const domainRepo = manager.getRepository(CmsSiteDomainEntity)
      const pageRepo = manager.getRepository(CmsPageEntity)
      const blockRepo = manager.getRepository(CmsPageBlockEntity)
      const siteProductRepo = manager.getRepository(PimSiteProductEntity)

      const duplicateSite = await siteRepo.findOne({ where: { code: siteCode } })
      if (duplicateSite) {
        throw businessError(CmsErrorCode.SITE_CODE_DUPLICATE.message, {
          code: CmsErrorCode.SITE_CODE_DUPLICATE,
        })
      }

      const duplicateDomain = await domainRepo.findOne({ where: { host: normalizedHost } })
      if (duplicateDomain) {
        throw businessError(CmsErrorCode.DOMAIN_HOST_DUPLICATE.message, {
          code: CmsErrorCode.DOMAIN_HOST_DUPLICATE,
        })
      }

      const themeInput = (item.inputPayload.themeConfig ?? {}) as Record<string, unknown>
      const contactInput = (item.inputPayload.contactConfig ?? {}) as Record<string, unknown>
      const navInput = (item.inputPayload.navigationI18n ?? {}) as Record<string, unknown>

      const site = await siteRepo.save(
        siteRepo.create({
          code: siteCode,
          name: siteName,
          templateId: template.id,
          syncedTemplateVersion: template.templateVersion,
          defaultCollectionId: batch.collectionId,
          locales: batch.locales,
          defaultLocale,
          themeConfig: {
            ...(template.themeTokens ?? {}),
            ...themeInput,
          },
          contactConfig: contactInput,
          navigationI18n: navInput,
          seoDefaultsI18n: {},
          publishedReleaseId: null,
          publishedAt: null,
          status: CMS_SITE_STATUS.DRAFT,
        }),
      )

      await domainRepo.save(
        domainRepo.create({
          siteId: site.id,
          host: normalizedHost,
          isPrimary: true,
          dnsStatus: CMS_DNS_STATUS.PENDING,
          tlsStatus: CMS_TLS_STATUS.UNISSUED,
          tlsExpiresAt: null,
          lastCheckedAt: null,
          lastCheckError: null,
        }),
      )

      const pagesSchema = template.defaultPagesSchema && template.defaultPagesSchema.length > 0
        ? template.defaultPagesSchema
        : [
            {
              slug: '/',
              pageType: CMS_PAGE_TYPE.HOME,
              titleI18n: { [defaultLocale]: siteName },
              blocks: [],
            },
          ]

      for (const [pageIdx, pageSchema] of pagesSchema.entries()) {
        const page = await pageRepo.save(
          pageRepo.create({
            siteId: site.id,
            slug: normalizePageSlug(pageSchema.slug),
            pageType: pageSchema.pageType,
            titleI18n: pageSchema.titleI18n ?? { [defaultLocale]: siteName },
            seoI18n: pageSchema.seoI18n ?? {},
            isEnabled: pageSchema.isEnabled ?? true,
            sort: pageSchema.sort ?? pageIdx,
          }),
        )

        for (const [blockIdx, blockSchema] of (pageSchema.blocks ?? []).entries()) {
          await blockRepo.save(
            blockRepo.create({
              siteId: site.id,
              pageId: page.id,
              blockKey: blockSchema.blockKey,
              blockType: blockSchema.blockType,
              isOverridden: false,
              config: blockSchema.config ?? {},
              contentI18n: blockSchema.contentI18n ?? {},
              sort: blockSchema.sort ?? blockIdx,
              isVisible: blockSchema.isVisible ?? true,
            }),
          )
        }
      }

      if (assignableProductIds.length > 0) {
        const siteProducts = assignableProductIds.map((productId, idx) =>
          siteProductRepo.create({
            siteId: site.id,
            productId,
            isPublished: false,
            publishedAt: null,
            overrideTitleI18n: null,
            overrideSummaryI18n: null,
            overrideDescriptionI18n: null,
            overrideSeoI18n: null,
            siteSlug: null,
            sort: idx,
          }),
        )
        await siteProductRepo.save(siteProducts)
      }

      return site.id
    })
  }

  /** 过滤集合内有效且存在至少一个非停用 SKU（或尚无 SKU 记录但产品未停用）的产品 ID */
  private async resolveAssignableProductIds(collection: CmsCollectionEntity): Promise<string[]> {
    const candidateIds = await this.collectionService.resolveProductIds(collection)
    if (candidateIds.length === 0)
      return []

    const products = await this.productRepository.find({
      where: { id: In(candidateIds) },
    })
    const activeProductIds = new Set(
      products.filter(p => p.status !== PIM_PRODUCT_STATUS.DISABLED).map(p => p.id),
    )

    const skus = await this.skuRepository.find({
      where: { productId: In([...activeProductIds]) },
    })
    const skusByProduct = new Map<string, PimSkuEntity[]>()
    for (const sku of skus) {
      const list = skusByProduct.get(sku.productId) ?? []
      list.push(sku)
      skusByProduct.set(sku.productId, list)
    }

    return candidateIds.filter((productId) => {
      if (!activeProductIds.has(productId))
        return false
      const productSkus = skusByProduct.get(productId) ?? []
      if (productSkus.length > 0 && productSkus.every(s => s.status === PIM_SKU_STATUS.DISABLED))
        return false
      return true
    })
  }

  private toItemVo(item: CmsProvisionItemEntity): ProvisionItemVo {
    return {
      id: item.id,
      batchId: item.batchId,
      siteCode: item.siteCode,
      primaryHost: item.primaryHost,
      inputPayload: item.inputPayload ?? {},
      createdSiteId: item.createdSiteId,
      status: item.status,
      errorMessage: item.errorMessage,
      createTime: item.createTime,
      updateTime: item.updateTime,
    }
  }

  private toBatchVo(
    batch: CmsProvisionBatchEntity,
    items: CmsProvisionItemEntity[],
    deduplicated: boolean,
  ): ProvisionBatchVo {
    return {
      id: batch.id,
      clientBatchKey: batch.clientBatchKey,
      templateId: batch.templateId,
      collectionId: batch.collectionId,
      locales: batch.locales ?? [],
      status: batch.status,
      totalCount: batch.totalCount,
      successCount: batch.successCount,
      failedCount: batch.failedCount,
      deduplicated,
      items: items.map(item => this.toItemVo(item)),
      createTime: batch.createTime,
      updateTime: batch.updateTime,
    }
  }
}
