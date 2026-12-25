/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点上架与内容覆写服务：校验 SiteScope 权限、停用产品/全停用 SKU 阻断、站内 slug 查重与覆写更新
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSiteProductSkuEntity } from '../entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../pim.constants'
import type {
  SiteProductBatchAssignDto,
  SiteProductBatchAssignResultVo,
  SiteProductPageDto,
  SiteProductUpdateDto,
  SiteProductVo,
} from './dto/site-product.dto'

@Injectable()
export class PimSiteProductService {
  constructor(
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    private readonly siteScopeService: SiteScopeService,
    @Optional()
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepository?: Repository<PimSiteProductSkuEntity>,
  ) {}

  /** 按站点权限分页查询站点商品与覆写信息 */
  async getPage(dto: SiteProductPageDto, userId: string): Promise<PageResult<SiteProductVo>> {
    let allowedSiteIds: string[] | 'ALL' = 'ALL'

    if (dto.siteId) {
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
      allowedSiteIds = [dto.siteId]
    }
    else {
      const scope = await this.siteScopeService.getScopeContext(userId)
      if (!scope.hasValidScope) {
        throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
          status: 403,
          code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
        })
      }
      if (!scope.isAllScope && scope.allowedSiteIds !== 'ALL') {
        if (scope.allowedSiteIds.length === 0)
          return { list: [], total: 0 }
        allowedSiteIds = scope.allowedSiteIds
      }
    }

    const qb = this.siteProductRepository
      .createQueryBuilder('sp')
      .leftJoin(
        PimProductEntity,
        'product',
        'product.id = sp.productId AND product.deletedAt IS NULL',
      )
      .orderBy('sp.sort', 'ASC')
      .addOrderBy('sp.createTime', 'DESC')

    if (allowedSiteIds !== 'ALL')
      qb.andWhere('sp.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })

    if (dto.isPublished !== undefined)
      qb.andWhere('sp.isPublished = :isPublished', { isPublished: dto.isPublished })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere(
        '(sp."site_slug" ILIKE :kw OR product.spuCode ILIKE :kw OR "product"."name_i18n"::text ILIKE :kw)',
        { kw: `%${keyword}%` },
      )
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    if (records.length === 0)
      return { list: [], total }

    const [products, enabledSkusBySiteProduct] = await Promise.all([
      this.productRepository.find({
        where: { id: In([...new Set(records.map(r => r.productId))]) },
      }),
      this.loadEnabledSkuIdsMap(records.map(r => r.id)),
    ])
    const productById = new Map(products.map(p => [p.id, p]))

    return {
      list: records.map(record =>
        this.toVo(
          record,
          productById.get(record.productId) ?? null,
          enabledSkusBySiteProduct.get(record.id) ?? [],
        ),
      ),
      total,
    }
  }

  /** 批量分配企业共享产品至指定站点（拦截已停用产品或下属全部 SKU 停用的产品） */
  async batchAssign(
    dto: SiteProductBatchAssignDto,
    userId: string,
  ): Promise<SiteProductBatchAssignResultVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const uniqueProductIds = [...new Set(dto.productIds)]
    const products = await this.productRepository.find({
      where: { id: In(uniqueProductIds) },
    })
    const productById = new Map(products.map(p => [p.id, p]))

    for (const productId of uniqueProductIds) {
      if (!productById.has(productId)) {
        throw businessError(PimErrorCode.PRODUCT_NOT_EXISTS.message, {
          code: PimErrorCode.PRODUCT_NOT_EXISTS,
        })
      }
    }

    const skus = await this.skuRepository.find({
      where: { productId: In(uniqueProductIds) },
    })
    const skusByProductId = new Map<string, PimSkuEntity[]>()
    for (const sku of skus) {
      const list = skusByProductId.get(sku.productId) ?? []
      list.push(sku)
      skusByProductId.set(sku.productId, list)
    }

    for (const product of products)
      this.assertProductAssignable(product, skusByProductId.get(product.id) ?? [])

    const existingRecords = await this.siteProductRepository.find({
      where: {
        siteId: dto.siteId,
        productId: In(uniqueProductIds),
      },
    })
    const existingByProductId = new Map(existingRecords.map(r => [r.productId, r]))

    const toInsert: PimSiteProductEntity[] = []
    const isPublished = dto.isPublished ?? false
    const now = new Date()

    for (const productId of uniqueProductIds) {
      if (existingByProductId.has(productId))
        continue
      toInsert.push(
        this.siteProductRepository.create({
          siteId: dto.siteId,
          productId,
          isPublished,
          publishedAt: isPublished ? now : null,
          overrideTitleI18n: null,
          overrideSummaryI18n: null,
          overrideDescriptionI18n: null,
          overrideSeoI18n: null,
          siteSlug: null,
          sort: 0,
        }),
      )
    }

    const saved = toInsert.length > 0 ? await this.siteProductRepository.save(toInsert) : []
    const allItems = [...existingRecords, ...saved]

    return {
      assignedCount: saved.length,
      skippedCount: existingRecords.length,
      items: allItems.map(item => this.toVo(item, productById.get(item.productId) ?? null)),
    }
  }

  /** 更新站点商品覆写文案、SEO、Slug 与上下架状态 */
  async update(
    id: string,
    dto: SiteProductUpdateDto,
    userId: string,
  ): Promise<SiteProductVo> {
    const record = await this.siteProductRepository.findOne({ where: { id } })
    if (!record) {
      throw businessError(PimErrorCode.SITE_PRODUCT_NOT_EXISTS.message, {
        code: PimErrorCode.SITE_PRODUCT_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, record.siteId)

    const product = await this.productRepository.findOne({ where: { id: record.productId } })
    if (!product) {
      if (dto.isPublished === false) {
        record.isPublished = false
        const saved = await this.siteProductRepository.save(record)
        const map = await this.loadEnabledSkuIdsMap([record.id])
        return this.toVo(saved, null, map.get(record.id) ?? [])
      }
      throw businessError(PimErrorCode.PRODUCT_NOT_EXISTS.message, {
        code: PimErrorCode.PRODUCT_NOT_EXISTS,
      })
    }

    if (dto.isPublished === true) {
      const skus = await this.skuRepository.find({ where: { productId: product.id } })
      this.assertProductAssignable(product, skus)
      record.isPublished = true
      record.publishedAt = new Date()
    }
    else if (dto.isPublished === false) {
      record.isPublished = false
    }

    if (dto.siteSlug !== undefined) {
      const slug = dto.siteSlug?.trim() ?? null
      if (slug !== null) {
        const duplicated = await this.siteProductRepository.findOne({
          where: {
            siteId: record.siteId,
            siteSlug: slug,
            id: Not(record.id),
          },
        })
        if (duplicated) {
          throw businessError(PimErrorCode.SITE_PRODUCT_SLUG_DUPLICATE.message, {
            code: PimErrorCode.SITE_PRODUCT_SLUG_DUPLICATE,
          })
        }
      }
      record.siteSlug = slug
    }

    if (dto.overrideTitleI18n !== undefined)
      record.overrideTitleI18n = dto.overrideTitleI18n
    if (dto.overrideSummaryI18n !== undefined)
      record.overrideSummaryI18n = dto.overrideSummaryI18n
    if (dto.overrideDescriptionI18n !== undefined)
      record.overrideDescriptionI18n = dto.overrideDescriptionI18n
    if (dto.overrideSeoI18n !== undefined)
      record.overrideSeoI18n = dto.overrideSeoI18n
    if (dto.sort !== undefined)
      record.sort = dto.sort
    if (dto.publicLocales !== undefined)
      record.publicLocales = [...new Set(dto.publicLocales.map(l => l.trim()).filter(Boolean))]
    if (dto.faqI18n !== undefined)
      record.faqI18n = dto.faqI18n
    if (dto.homePromoted !== undefined)
      record.homePromoted = dto.homePromoted
    if (dto.whatsappOverride !== undefined)
      record.whatsappOverride = dto.whatsappOverride?.trim() ?? null
    if (dto.whatsappOverrideRegion !== undefined)
      record.whatsappOverrideRegion = dto.whatsappOverrideRegion?.trim() ?? null
    if (dto.extraConfig !== undefined)
      record.extraConfig = dto.extraConfig

    let enabledSkuIds: string[]
    if (dto.enabledSkuIds !== undefined) {
      enabledSkuIds = await this.syncEnabledSkus(record, dto.enabledSkuIds)
    }
    else {
      const map = await this.loadEnabledSkuIdsMap([record.id])
      enabledSkuIds = map.get(record.id) ?? []
    }

    const saved = await this.siteProductRepository.save(record)
    return this.toVo(saved, product, enabledSkuIds)
  }

  /** 按站点与 slug 查询已上架商品（供 CMS/Storefront 公开展示复用） */
  async findPublishedBySiteAndSlug(
    siteId: string,
    siteSlug: string,
  ): Promise<SiteProductVo | null> {
    const record = await this.siteProductRepository.findOne({
      where: { siteId, siteSlug: siteSlug.trim(), isPublished: true },
    })
    if (!record)
      return null
    const product = await this.productRepository.findOne({ where: { id: record.productId } })
    return this.toVo(record, product)
  }

  private assertProductAssignable(product: PimProductEntity, skus: PimSkuEntity[]): void {
    if (product.status === PIM_PRODUCT_STATUS.DISABLED) {
      throw businessError('已停用产品不允许上架或分配至站点', {
        code: PimErrorCode.SKU_DISABLED_FORBIDDEN,
      })
    }

    if (skus.length > 0 && skus.every(sku => sku.status === PIM_SKU_STATUS.DISABLED)) {
      throw businessError('该产品下属全部 SKU 均已停用，不允许上架或分配至站点', {
        code: PimErrorCode.SKU_DISABLED_FORBIDDEN,
      })
    }
  }

  /** 同步站点商品的展示 SKU 白名单（强校验 SKU 归属当前产品且非停用） */
  async syncEnabledSkus(record: PimSiteProductEntity, rawSkuIds: string[]): Promise<string[]> {
    const uniqueSkuIds = [...new Set(rawSkuIds)]
    if (!this.siteProductSkuRepository)
      return uniqueSkuIds

    if (uniqueSkuIds.length > 0) {
      const skus = await this.skuRepository.find({ where: { id: In(uniqueSkuIds) } })
      const skuMap = new Map(skus.map(s => [s.id, s]))
      for (const skuId of uniqueSkuIds) {
        const sku = skuMap.get(skuId)
        if (sku?.productId !== record.productId || sku.status === PIM_SKU_STATUS.DISABLED) {
          throw businessError(PimErrorCode.SITE_PRODUCT_SKU_INVALID.message, {
            code: PimErrorCode.SITE_PRODUCT_SKU_INVALID,
          })
        }
      }
    }

    const existing = await this.siteProductSkuRepository.find({
      where: { siteProductId: record.id },
    })
    const existingBySkuId = new Map(existing.map(item => [item.skuId, item]))
    const targetSet = new Set(uniqueSkuIds)

    const toSoftDelete = existing.filter(item => !targetSet.has(item.skuId))
    if (toSoftDelete.length > 0)
      await this.siteProductSkuRepository.softRemove(toSoftDelete)

    const toSave: PimSiteProductSkuEntity[] = []
    for (let idx = 0; idx < uniqueSkuIds.length; idx += 1) {
      const skuId = uniqueSkuIds[idx]
      const current = existingBySkuId.get(skuId)
      if (current) {
        current.sort = idx
        toSave.push(current)
      }
      else {
        toSave.push(
          this.siteProductSkuRepository.create({
            siteId: record.siteId,
            siteProductId: record.id,
            productId: record.productId,
            skuId,
            sort: idx,
          }),
        )
      }
    }

    if (toSave.length > 0)
      await this.siteProductSkuRepository.save(toSave)

    return uniqueSkuIds
  }

  private async loadEnabledSkuIdsMap(siteProductIds: string[]): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>()
    if (!this.siteProductSkuRepository || siteProductIds.length === 0)
      return result

    const rows = await this.siteProductSkuRepository.find({
      where: { siteProductId: In(siteProductIds) },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    for (const row of rows) {
      const list = result.get(row.siteProductId) ?? []
      list.push(row.skuId)
      result.set(row.siteProductId, list)
    }
    return result
  }

  private mergeI18nOverride(
    base: Record<string, string> | null | undefined,
    override: Record<string, string> | null | undefined,
  ): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [loc, val] of Object.entries(base ?? {})) {
      if (typeof val === 'string' && val.trim())
        out[loc] = val.trim()
    }
    for (const [loc, val] of Object.entries(override ?? {})) {
      if (typeof val === 'string' && val.trim())
        out[loc] = val.trim()
    }
    return out
  }

  private toVo(
    record: PimSiteProductEntity,
    product: PimProductEntity | null,
    enabledSkuIds: string[] = [],
  ): SiteProductVo {
    return {
      id: record.id,
      siteId: record.siteId,
      productId: record.productId,
      spuCode: product?.spuCode ?? null,
      productStatus: product?.status ?? null,
      isPublished: record.isPublished,
      publishedAt: record.publishedAt,
      overrideTitleI18n: record.overrideTitleI18n,
      overrideSummaryI18n: record.overrideSummaryI18n,
      overrideDescriptionI18n: record.overrideDescriptionI18n,
      overrideSeoI18n: record.overrideSeoI18n,
      resolvedTitleI18n: this.mergeI18nOverride(product?.nameI18n, record.overrideTitleI18n),
      siteSlug: record.siteSlug,
      publicLocales: record.publicLocales ?? ['en'],
      faqI18n: record.faqI18n ?? [],
      homePromoted: record.homePromoted ?? false,
      whatsappOverride: record.whatsappOverride ?? null,
      whatsappOverrideRegion: record.whatsappOverrideRegion ?? null,
      extraConfig: record.extraConfig ?? {},
      enabledSkuIds,
      sort: record.sort,
      createTime: record.createTime,
      updateTime: record.updateTime,
    }
  }
}
