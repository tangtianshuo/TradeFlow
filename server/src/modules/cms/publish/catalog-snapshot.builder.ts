/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点发布目录公开投影构建器：冻结分类树、已上架商品、白名单 SKU、授权公开素材与外链，并执行发布前目录合规联检
 */
import { Inject, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import type { SitePublishCheckItem } from './site-publish-checker.registry'
import type { StorageService } from '../../../common/storage/storage.interface'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import { PimEntityMediaEntity } from '../../pim/entities/pim-entity-media.entity'
import { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteExternalLinkEntity } from '../../pim/entities/pim-site-external-link.entity'
import { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { validateTrustedExternalUrl } from '../../pim/external-link/external-link.service'
import {
  PIM_MEDIA_ENTITY_TYPE,
  PIM_MEDIA_ROLE,
  PIM_PRODUCT_STATUS,
  PIM_SKU_STATUS,
} from '../../pim/pim.constants'
import type {
  PublishCatalogSnapshotPayload,
  SnapshotCatalogCategory,
  SnapshotCatalogProduct,
  SnapshotCatalogSku,
} from '../cms.constants'
import { sha256Hex } from '../cms.utils'
import { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import type { CmsSiteEntity } from '../entities/cms-site.entity'

export interface BuiltCatalogSnapshot {
  payload: PublishCatalogSnapshotPayload
  productCount: number
  skuCount: number
  contentHash: string
}

@Injectable()
export class CmsCatalogSnapshotBuilder {
  constructor(
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepository: Repository<PimSiteProductSkuEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectRepository(PimMediaAssetEntity)
    private readonly mediaAssetRepository: Repository<PimMediaAssetEntity>,
    @InjectRepository(PimEntityMediaEntity)
    private readonly entityMediaRepository: Repository<PimEntityMediaEntity>,
    @InjectRepository(PimSiteExternalLinkEntity)
    private readonly externalLinkRepository: Repository<PimSiteExternalLinkEntity>,
    @InjectRepository(CmsSiteCategoryEntity)
    private readonly siteCategoryRepository: Repository<CmsSiteCategoryEntity>,
    @InjectRepository(CmsSiteProductCategoryEntity)
    private readonly siteProductCategoryRepository: Repository<CmsSiteProductCategoryEntity>,
    @Inject(STORAGE_SERVICE)
    private readonly storage: StorageService,
  ) {}

  /** 发布前目录合规联检（单品公开语种、外链域名白名单、公开素材授权） */
  async validateCatalogForPublish(site: CmsSiteEntity): Promise<SitePublishCheckItem[]> {
    const items: SitePublishCheckItem[] = []
    const siteLocales = new Set(site.locales ?? [site.defaultLocale])
    const trustedDomains = Array.isArray(site.siteConfig?.trustedDomains)
      ? site.siteConfig.trustedDomains
      : []

    const [siteProducts, externalLinks] = await Promise.all([
      this.siteProductRepository.find({ where: { siteId: site.id, isPublished: true } }),
      this.externalLinkRepository.find({ where: { siteId: site.id, enabled: true } }),
    ])

    // 1. 校验单品公开语种属于站点语种
    const invalidLocaleSlugs: string[] = []
    for (const sp of siteProducts) {
      const locales = sp.publicLocales ?? []
      if (locales.some(loc => !siteLocales.has(loc)))
        invalidLocaleSlugs.push(sp.siteSlug ?? sp.productId)
    }
    if (invalidLocaleSlugs.length > 0) {
      items.push({
        key: 'catalog.product_locales',
        label: '商品公开语种范围',
        passed: false,
        blocking: true,
        message: `存在商品公开语种超出站点语种范围：${invalidLocaleSlugs.slice(0, 5).join(', ')}`,
      })
    }

    // 2. 校验启用中的商品外链命中站点信任域名白名单
    const invalidLinks: string[] = []
    for (const link of externalLinks) {
      try {
        validateTrustedExternalUrl(link.url, trustedDomains)
      }
      catch {
        invalidLinks.push(link.url)
      }
    }
    if (invalidLinks.length > 0) {
      items.push({
        key: 'catalog.external_links',
        label: '商品外链白名单',
        passed: false,
        blocking: true,
        message: `存在 ${invalidLinks.length} 条启用外链未命中站点信任域名白名单`,
      })
    }

    return items
  }

  /** 构建站点不可变目录公开投影（严禁包含私有字段或未授权素材） */
  async buildCatalogSnapshot(site: CmsSiteEntity): Promise<BuiltCatalogSnapshot> {
    const [categories, siteProducts, productCategories, externalLinks] = await Promise.all([
      this.siteCategoryRepository.find({
        where: { siteId: site.id, isEnabled: true },
        order: { sort: 'ASC', createTime: 'ASC' },
      }),
      this.siteProductRepository.find({
        where: { siteId: site.id, isPublished: true },
        order: { sort: 'ASC', createTime: 'DESC' },
      }),
      this.siteProductCategoryRepository.find({
        where: { siteId: site.id },
        order: { sort: 'ASC', createTime: 'ASC' },
      }),
      this.externalLinkRepository.find({
        where: { siteId: site.id, enabled: true },
        order: { sort: 'ASC', createTime: 'ASC' },
      }),
    ])

    const productIds = [...new Set(siteProducts.map(sp => sp.productId))]
    const siteProductIds = siteProducts.map(sp => sp.id)
    const categoryImageAssetIds = categories
      .map(c => c.imageAssetId)
      .filter((id): id is string => Boolean(id))

    const [products, skus, whitelistRows, entityMediaRows] = await Promise.all([
      productIds.length > 0
        ? this.productRepository.find({ where: { id: In(productIds) } })
        : Promise.resolve([]),
      productIds.length > 0
        ? this.skuRepository.find({ where: { productId: In(productIds) } })
        : Promise.resolve([]),
      siteProductIds.length > 0
        ? this.siteProductSkuRepository.find({
            where: { siteProductId: In(siteProductIds) },
            order: { sort: 'ASC', createTime: 'ASC' },
          })
        : Promise.resolve([]),
      productIds.length > 0
        ? this.entityMediaRepository.find({
            where: {
              entityType: PIM_MEDIA_ENTITY_TYPE.PRODUCT,
              entityId: In(productIds),
            },
            order: { sort: 'ASC', createTime: 'ASC' },
          })
        : Promise.resolve([]),
    ])

    const allAssetIds = [
      ...new Set([...categoryImageAssetIds, ...entityMediaRows.map(m => m.assetId)]),
    ]
    const assets = allAssetIds.length > 0
      ? await this.mediaAssetRepository.find({ where: { id: In(allAssetIds) } })
      : []

    // 仅允许公开且归属中央库或当前站点的素材进入投影
    const authorizedAssetById = new Map(
      assets
        .filter(a => a.isPublic && (a.siteId === null || a.siteId === site.id))
        .map(a => [a.id, a]),
    )

    const snapshotCategories: SnapshotCatalogCategory[] = categories.map((cat) => {
      const imgAsset = cat.imageAssetId ? authorizedAssetById.get(cat.imageAssetId) : undefined
      return {
        id: cat.id,
        parentId: cat.parentId,
        slug: cat.slug,
        nameI18n: cat.nameI18n ?? {},
        descriptionI18n: cat.descriptionI18n ?? {},
        imageUrl: imgAsset ? this.resolveAssetUrl(imgAsset) : null,
        seoI18n: cat.seoI18n ?? {},
        buyingGuideI18n: cat.buyingGuideI18n ?? {},
        comparisonParametersI18n: cat.comparisonParametersI18n ?? {},
        sort: cat.sort,
      }
    })

    const enabledCategoryIds = new Set(categories.map(c => c.id))
    const productById = new Map(products.map(p => [p.id, p]))
    const activeSkusByProductId = new Map<string, PimSkuEntity[]>()
    const activeSkuById = new Map<string, PimSkuEntity>()
    for (const sku of skus) {
      if (sku.status !== PIM_SKU_STATUS.ACTIVE)
        continue
      activeSkuById.set(sku.id, sku)
      const list = activeSkusByProductId.get(sku.productId) ?? []
      list.push(sku)
      activeSkusByProductId.set(sku.productId, list)
    }

    const whitelistBySiteProductId = new Map<string, PimSiteProductSkuEntity[]>()
    for (const row of whitelistRows) {
      const list = whitelistBySiteProductId.get(row.siteProductId) ?? []
      list.push(row)
      whitelistBySiteProductId.set(row.siteProductId, list)
    }

    const categoryIdsBySiteProductId = new Map<string, string[]>()
    for (const pc of productCategories) {
      if (!enabledCategoryIds.has(pc.categoryId))
        continue
      const list = categoryIdsBySiteProductId.get(pc.siteProductId) ?? []
      list.push(pc.categoryId)
      categoryIdsBySiteProductId.set(pc.siteProductId, list)
    }

    const mediaByProductId = new Map<string, PimEntityMediaEntity[]>()
    for (const row of entityMediaRows) {
      const list = mediaByProductId.get(row.entityId) ?? []
      list.push(row)
      mediaByProductId.set(row.entityId, list)
    }

    const linksByProductId = new Map<string, PimSiteExternalLinkEntity[]>()
    for (const link of externalLinks) {
      const list = linksByProductId.get(link.productId) ?? []
      list.push(link)
      linksByProductId.set(link.productId, list)
    }

    const snapshotProducts: SnapshotCatalogProduct[] = []
    let totalSkuCount = 0

    for (const sp of siteProducts) {
      const product = productById.get(sp.productId)
      if (product?.status !== PIM_PRODUCT_STATUS.ACTIVE)
        continue

      const configuredWhitelist = whitelistBySiteProductId.get(sp.id)
      const selectedSkus: SnapshotCatalogSku[] = []

      if (configuredWhitelist && configuredWhitelist.length > 0) {
        for (const wl of configuredWhitelist) {
          const sku = activeSkuById.get(wl.skuId)
          if (sku?.productId !== product.id)
            continue
          selectedSkus.push(this.toSnapshotSku(sku, wl.sort))
        }
      }
      else {
        const fallbackSkus = activeSkusByProductId.get(product.id) ?? []
        fallbackSkus.forEach((sku, idx) => {
          selectedSkus.push(this.toSnapshotSku(sku, idx))
        })
      }

      if (selectedSkus.length === 0)
        continue

      totalSkuCount += selectedSkus.length

      const productMedia = mediaByProductId.get(product.id) ?? []
      const gallery = productMedia
        .filter(m => m.mediaRole === PIM_MEDIA_ROLE.GALLERY || m.mediaRole === PIM_MEDIA_ROLE.COVER)
        .map(m => authorizedAssetById.get(m.assetId))
        .filter((a): a is PimMediaAssetEntity => Boolean(a))
        .map(a => ({
          url: this.resolveAssetUrl(a),
          altI18n: a.altI18n ?? {},
          legacyPublicPath: a.legacyPublicPath ?? null,
        }))

      const documents = productMedia
        .filter(m => m.mediaRole === PIM_MEDIA_ROLE.DOCUMENT)
        .map(m => authorizedAssetById.get(m.assetId))
        .filter((a): a is PimMediaAssetEntity => Boolean(a))
        .map(a => ({
          url: this.resolveAssetUrl(a),
          altI18n: a.altI18n ?? {},
          locale: a.locale ?? null,
          version: a.version ?? null,
          legacyPublicPath: a.legacyPublicPath ?? null,
        }))

      const coverImageUrl = gallery[0]?.url ?? this.publicStorageUrl(product.coverImageKey)
      const allowedSkuIds = new Set(selectedSkus.map(s => s.id))
      const productExternalLinks = (linksByProductId.get(product.id) ?? [])
        .filter(l => !l.skuId || allowedSkuIds.has(l.skuId))
        .map(l => ({
          platform: l.platform,
          kind: l.kind,
          url: l.url,
          skuId: l.skuId,
        }))

      snapshotProducts.push({
        siteProductId: sp.id,
        productId: product.id,
        spuCode: product.spuCode,
        siteSlug: sp.siteSlug ?? product.spuCode,
        brandName: product.brandName,
        model: product.model ?? null,
        manufacturerModel: product.manufacturerModel ?? null,
        material: product.material ?? null,
        featuresI18n: product.featuresI18n ?? [],
        applications: product.applications ?? [],
        parameters: product.parameters ?? [],
        coverImageUrl,
        gallery,
        documents,
        titleI18n: this.mergeI18nOverride(product.nameI18n, sp.overrideTitleI18n),
        summaryI18n: this.mergeI18nOverride(product.summaryI18n, sp.overrideSummaryI18n),
        descriptionI18n: this.mergeI18nOverride(product.descriptionI18n, sp.overrideDescriptionI18n),
        seoI18n: sp.overrideSeoI18n ?? null,
        publicLocales: sp.publicLocales?.length ? sp.publicLocales : (site.locales ?? ['en']),
        faqI18n: sp.faqI18n ?? [],
        homePromoted: sp.homePromoted ?? false,
        whatsappOverride: sp.whatsappOverride ?? null,
        whatsappOverrideRegion: sp.whatsappOverrideRegion ?? null,
        categoryIds: categoryIdsBySiteProductId.get(sp.id) ?? [],
        skus: selectedSkus,
        externalLinks: productExternalLinks,
        sort: sp.sort,
        updatedAt: (sp.updateTime ?? new Date()).toISOString(),
      })
    }

    const payload: PublishCatalogSnapshotPayload = {
      categories: snapshotCategories,
      products: snapshotProducts,
      generatedAt: new Date().toISOString(),
    }

    return {
      payload,
      productCount: snapshotProducts.length,
      skuCount: totalSkuCount,
      contentHash: sha256Hex(JSON.stringify(payload)),
    }
  }

  private mergeI18nOverride(
    base: Record<string, string> | null | undefined,
    override: Record<string, string> | null | undefined,
  ): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [loc, val] of Object.entries(base ?? {})) {
      if (typeof val === 'string' && val.trim())
        out[loc] = val
    }
    for (const [loc, val] of Object.entries(override ?? {})) {
      if (typeof val === 'string' && val.trim())
        out[loc] = val
    }
    return out
  }

  private toSnapshotSku(sku: PimSkuEntity, sort: number): SnapshotCatalogSku {
    return {
      id: sku.id,
      skuCode: sku.skuCode,
      versionNo: sku.currentVersionNo ?? 1,
      nameI18n: sku.nameI18n ?? {},
      unit: sku.unit,
      moq: sku.moq,
      referencePrice: sku.referencePrice,
      currency: sku.currency,
      specs: sku.specs ?? {},
      images: (sku.images ?? [])
        .map(key => this.publicStorageUrl(key))
        .filter((url): url is string => Boolean(url)),
      sort,
    }
  }

  private resolveAssetUrl(asset: PimMediaAssetEntity): string {
    if (asset.legacyPublicPath)
      return asset.legacyPublicPath
    const raw = this.storage.getPublicUrl(asset.storageKey)
    if (raw.startsWith('http://') || raw.startsWith('https://'))
      return raw
    return `/api/public/storefront/assets/${asset.id}`
  }

  private publicStorageUrl(key: string | null): string | null {
    if (!key?.startsWith('public/'))
      return null
    const raw = this.storage.getPublicUrl(key)
    if (raw.startsWith('/public/'))
      return `/api/public/storefront/public-file?key=${encodeURIComponent(key)}`
    return raw
  }
}
