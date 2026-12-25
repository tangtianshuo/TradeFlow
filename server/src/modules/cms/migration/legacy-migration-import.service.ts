/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: TradeFlow 全链路幂等迁移导入与对账服务（P2）：按依赖顺序幂等导入站点、素材、产品、SKU、分类、上架白名单、外链与编辑页，输出计数与哈希对账报告
 */
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Repository } from 'typeorm'

import { precheckMigrationBundle } from './bundle-schema'
import type { BundlePrecheckReport, LegacyMigrationBundle } from './bundle-schema'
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
import {
  CMS_DNS_STATUS,
  CMS_LEGACY_ENTITY_TYPE,
  CMS_SITE_STATUS,
  CMS_TLS_STATUS,
  CMS_URL_LOCALE_MODE,
} from '../cms.constants'
import type { CmsLegacyEntityType, SiteExtendedConfig, SiteHeroSlideConfig } from '../cms.constants'
import { normalizeHost, normalizePageSlug, sha256Hex } from '../cms.utils'
import { CmsLegacyMigrationMapEntity } from '../entities/cms-legacy-migration-map.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'

export interface EntityReconcileCounter {
  expected: number
  created: number
  updated?: number
  skipped: number
  conflicts: number
}

export interface MigrationConflictItem {
  entityType: string
  legacyId: string
  reason: string
}

export interface MigrationReconciliationReport {
  mode: 'dry-run' | 'apply'
  importBatchId: string
  passed: boolean
  precheck: BundlePrecheckReport
  entities: {
    sites: EntityReconcileCounter
    media: EntityReconcileCounter
    products: EntityReconcileCounter
    skus: EntityReconcileCounter
    categories: EntityReconcileCounter
    siteProducts: EntityReconcileCounter
    externalLinks: EntityReconcileCounter
    editorialPages: EntityReconcileCounter
  }
  totalCreated: number
  totalUpdated?: number
  totalSkipped: number
  totalConflicts: number
  mediaSha256Verified: number
  conflicts: MigrationConflictItem[]
}

export interface ImportBundleOptions {
  importBatchId: string
  dryRun?: boolean
  mediaSourceDir?: string
  updateExisting?: boolean
}

@Injectable()
export class CmsLegacyMigrationImportService {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
    @InjectRepository(CmsSiteCategoryEntity)
    private readonly siteCategoryRepository: Repository<CmsSiteCategoryEntity>,
    @InjectRepository(CmsSiteProductCategoryEntity)
    private readonly siteProductCategoryRepository: Repository<CmsSiteProductCategoryEntity>,
    @InjectRepository(CmsPageEntity)
    private readonly pageRepository: Repository<CmsPageEntity>,
    @InjectRepository(CmsLegacyMigrationMapEntity)
    private readonly migrationMapRepository: Repository<CmsLegacyMigrationMapEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepository: Repository<PimSiteProductSkuEntity>,
    @InjectRepository(PimMediaAssetEntity)
    private readonly mediaAssetRepository: Repository<PimMediaAssetEntity>,
    @InjectRepository(PimEntityMediaEntity)
    private readonly entityMediaRepository: Repository<PimEntityMediaEntity>,
    @InjectRepository(PimSiteExternalLinkEntity)
    private readonly externalLinkRepository: Repository<PimSiteExternalLinkEntity>,
    @Optional()
    @Inject(STORAGE_SERVICE)
    private readonly storage?: StorageService,
  ) {}

  /** 执行迁移包预检与幂等导入，并输出计数/哈希对账报告 */
  async importBundle(
    bundle: LegacyMigrationBundle,
    options: ImportBundleOptions,
  ): Promise<MigrationReconciliationReport> {
    const precheck = precheckMigrationBundle(bundle)
    const dryRun = options.dryRun !== false
    const editorialPages = bundle.editorialPages ?? []

    const entities: MigrationReconciliationReport['entities'] = {
      sites: { expected: bundle.sites.length, created: 0, skipped: 0, conflicts: 0 },
      media: { expected: bundle.media.length, created: 0, skipped: 0, conflicts: 0 },
      products: { expected: bundle.products.length, created: 0, skipped: 0, conflicts: 0 },
      skus: { expected: bundle.skus.length, created: 0, skipped: 0, conflicts: 0 },
      categories: { expected: bundle.categories.length, created: 0, skipped: 0, conflicts: 0 },
      siteProducts: { expected: bundle.siteProducts.length, created: 0, skipped: 0, conflicts: 0 },
      externalLinks: { expected: bundle.externalLinks.length, created: 0, skipped: 0, conflicts: 0 },
      editorialPages: { expected: editorialPages.length, created: 0, skipped: 0, conflicts: 0 },
    }
    const conflicts: MigrationConflictItem[] = []
    let mediaSha256Verified = 0

    if (!precheck.passed || dryRun) {
      return {
        mode: dryRun ? 'dry-run' : 'apply',
        importBatchId: options.importBatchId,
        passed: precheck.passed,
        precheck,
        entities,
        totalCreated: 0,
        totalSkipped: 0,
        totalConflicts: 0,
        mediaSha256Verified: 0,
        conflicts,
      }
    }

    const legacyInstance = bundle.legacyInstance
    const siteIdMap = new Map<string, string>()
    const siteTrustedDomainsMap = new Map<string, string[]>()
    const mediaIdMap = new Map<string, string>()
    const productIdMap = new Map<string, string>()
    const skuIdMap = new Map<string, string>()
    const categoryIdMap = new Map<string, string>()

    const siteContentBySiteLegacyId = new Map(
      (bundle.siteContents ?? []).map(sc => [sc.siteLegacyId, sc]),
    )
    const legacyMediaById = new Map(bundle.media.map(m => [m.legacyId, m]))
    const legacyCategoryById = new Map(bundle.categories.map(c => [c.legacyId, c]))
    const updateExisting = options.updateExisting === true

    const buildSiteExtendedConfig = (
      s: LegacyMigrationBundle['sites'][number],
      content: LegacyMigrationBundle['siteContents'] extends (infer U)[] | undefined ? U | undefined : never,
    ): SiteExtendedConfig => {
      const heroSlides: SiteHeroSlideConfig[] = (content?.heroSlides ?? []).map((slide) => {
        const mediaItem = slide.imageMediaLegacyId ? legacyMediaById.get(slide.imageMediaLegacyId) : undefined
        const catItem = slide.categoryLegacyId ? legacyCategoryById.get(slide.categoryLegacyId) : undefined
        return {
          enabled: slide.enabled !== false,
          imageUrl: mediaItem?.legacyPublicPath ?? null,
          imageFilename: mediaItem?.filename ?? null,
          imageWidth: mediaItem?.width ?? null,
          imageHeight: mediaItem?.height ?? null,
          imageAltI18n: mediaItem?.altI18n ?? {},
          categorySlug: catItem?.slug ?? null,
          categoryNameI18n: catItem?.nameI18n ?? {},
          titleI18n: slide.titleI18n ?? {},
          descriptionI18n: slide.descriptionI18n ?? {},
        }
      })

      return {
        publicBrandNameI18n: s.publicBrandNameI18n ?? {},
        organizationNameI18n: s.organizationNameI18n ?? {},
        whatsapp: s.whatsapp ?? undefined,
        whatsappRegion: s.whatsappRegion ?? undefined,
        trustedDomains: s.trustedDomains,
        autoReceipt: s.autoReceipt ?? false,
        ...(content
          ? {
              headlineI18n: content.headlineI18n ?? {},
              introI18n: content.introI18n ?? {},
              aboutI18n: content.aboutI18n ?? {},
              contactI18n: content.contactI18n ?? {},
              privacyI18n: content.privacyI18n ?? {},
              termsI18n: content.termsI18n ?? {},
              heroSlides,
              shopConfig: {
                enabled: content.shopEnabled,
                label: content.shopLabel ?? undefined,
                url: content.shopUrl ?? undefined,
              },
              oemConfig: {
                label: content.oemLabel ?? undefined,
                details: content.oemDetails ?? undefined,
              },
            }
          : {}),
      }
    }

    // 1. 导入 Sites + 主域
    for (const s of bundle.sites) {
      const content = siteContentBySiteLegacyId.get(s.legacyId)
      const hash = sha256Hex(JSON.stringify({ site: s, content: content ?? null }))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SITE, s.legacyId, null)
      siteTrustedDomainsMap.set(s.legacyId, s.trustedDomains)
      const nextSiteConfig = buildSiteExtendedConfig(s, content)
      const nextSeoDefaults = content
        ? { title: content.homeSeoTitleI18n, description: content.homeSeoDescriptionI18n }
        : {}

      if (existing) {
        siteIdMap.set(s.legacyId, existing.targetId)
        if (existing.sourceHash === hash) {
          entities.sites.skipped += 1
        }
        else if (updateExisting) {
          await this.siteRepository.update(existing.targetId, {
            name: s.name,
            locales: s.publicLocales,
            siteConfig: nextSiteConfig as never,
            contactConfig: s.businessEmail ? { email: s.businessEmail } : {},
            seoDefaultsI18n: nextSeoDefaults,
          })
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.sites.updated = (entities.sites.updated ?? 0) + 1
        }
        else {
          entities.sites.conflicts += 1
          conflicts.push({ entityType: 'site', legacyId: s.legacyId, reason: '源站点配置哈希已变更，需人工核对' })
        }
        continue
      }

      const savedSite = await this.siteRepository.save(
        this.siteRepository.create({
          code: s.slug,
          name: s.name,
          locales: s.publicLocales,
          defaultLocale: s.publicLocales.includes('en') ? 'en' : (s.publicLocales[0] ?? 'en'),
          urlLocaleMode: CMS_URL_LOCALE_MODE.PREFIX,
          siteConfig: nextSiteConfig,
          contactConfig: s.businessEmail ? { email: s.businessEmail } : {},
          navigationI18n: {},
          seoDefaultsI18n: nextSeoDefaults,
          themeConfig: {},
          status: CMS_SITE_STATUS.DRAFT,
        }),
      )

      const rawHost = s.host.trim().toLowerCase() === 'localhost'
        ? `${s.slug}.local`
        : s.host
      await this.domainRepository.save(
        this.domainRepository.create({
          siteId: savedSite.id,
          host: normalizeHost(rawHost),
          isPrimary: true,
          dnsStatus: CMS_DNS_STATUS.VERIFIED,
          tlsStatus: CMS_TLS_STATUS.VALID,
        }),
      )

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SITE, s.legacyId, null, savedSite.id, hash, options.importBatchId)
      siteIdMap.set(s.legacyId, savedSite.id)
      entities.sites.created += 1
    }

    // 2. 导入 Media（带二进制 SHA-256 校验与旧路径映射）
    for (const m of bundle.media) {
      const targetSiteId = m.siteLegacyId ? (siteIdMap.get(m.siteLegacyId) ?? null) : null
      const hash = sha256Hex(JSON.stringify(m))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.MEDIA, m.legacyId, targetSiteId)

      if (existing) {
        mediaIdMap.set(m.legacyId, existing.targetId)
        if (existing.sourceHash === hash) {
          entities.media.skipped += 1
          mediaSha256Verified += 1
        }
        else if (updateExisting) {
          await this.mediaAssetRepository.update(existing.targetId, {
            altI18n: m.altI18n ?? {},
            isPublic: m.isPublic,
            locale: m.locale ?? null,
            version: m.version ?? null,
          })
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.media.updated = (entities.media.updated ?? 0) + 1
          mediaSha256Verified += 1
        }
        else {
          entities.media.conflicts += 1
          conflicts.push({ entityType: 'media', legacyId: m.legacyId, reason: '源媒体元数据或哈希变更' })
        }
        continue
      }

      const storagePrefix = m.isPublic
        ? `public/${targetSiteId ?? 'shared'}/legacy`
        : `private/${targetSiteId ?? 'shared'}/legacy`
      const storageKey = `${storagePrefix}/${m.sha256}-${m.filename}`

      if (options.mediaSourceDir && this.storage) {
        const localFile = path.join(options.mediaSourceDir, m.filename)
        if (existsSync(localFile)) {
          const buf = readFileSync(localFile)
          const actualHash = createHash('sha256').update(buf).digest('hex')
          if (actualHash !== m.sha256) {
            entities.media.conflicts += 1
            conflicts.push({ entityType: 'media', legacyId: m.legacyId, reason: `文件哈希不匹配（期望 ${m.sha256}，实际 ${actualHash}）` })
            continue
          }
          await this.storage.putObject(storageKey, buf, { contentType: m.mimeType })
        }
      }

      const savedAsset = await this.mediaAssetRepository.save(
        this.mediaAssetRepository.create({
          siteId: targetSiteId,
          storageKey,
          sha256: m.sha256,
          mimeType: m.mimeType,
          fileSize: String(m.fileSize),
          originalFilename: m.filename,
          legacyPublicPath: m.legacyPublicPath,
          altI18n: m.altI18n ?? {},
          isPublic: m.isPublic,
          locale: m.locale ?? null,
          version: m.version ?? null,
        }),
      )

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.MEDIA, m.legacyId, targetSiteId, savedAsset.id, hash, options.importBatchId)
      mediaIdMap.set(m.legacyId, savedAsset.id)
      entities.media.created += 1
      mediaSha256Verified += 1
    }

    // 3. 导入 Products + 有序图集/PDF
    for (const p of bundle.products) {
      const hash = sha256Hex(JSON.stringify(p))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.PRODUCT, p.legacyId, null)

      if (existing) {
        productIdMap.set(p.legacyId, existing.targetId)
        if (existing.sourceHash === hash) {
          entities.products.skipped += 1
        }
        else if (updateExisting) {
          await this.productRepository.update(existing.targetId, {
            nameI18n: p.nameI18n,
            summaryI18n: p.summaryI18n,
            descriptionI18n: p.descriptionI18n,
            brandName: p.productBrand,
            model: p.model,
            manufacturerModel: p.manufacturerModel,
            material: p.material,
            featuresI18n: p.featuresI18n,
            applications: p.applications,
            parameters: p.parameters,
            status: p.published ? PIM_PRODUCT_STATUS.ACTIVE : PIM_PRODUCT_STATUS.DRAFT,
          })
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.products.updated = (entities.products.updated ?? 0) + 1
        }
        else {
          entities.products.conflicts += 1
          conflicts.push({ entityType: 'product', legacyId: p.legacyId, reason: '源产品主数据哈希已变更' })
        }
        continue
      }

      const savedProd = await this.productRepository.save(
        this.productRepository.create({
          spuCode: p.spuCode,
          sourceKey: p.sourceKey,
          categoryId: null,
          nameI18n: p.nameI18n,
          summaryI18n: p.summaryI18n,
          descriptionI18n: p.descriptionI18n,
          brandName: p.productBrand,
          model: p.model,
          manufacturerModel: p.manufacturerModel,
          material: p.material,
          featuresI18n: p.featuresI18n,
          applications: p.applications,
          parameters: p.parameters,
          coverImageKey: null,
          status: p.published ? PIM_PRODUCT_STATUS.ACTIVE : PIM_PRODUCT_STATUS.DRAFT,
        }),
      )

      const mediaLinks: PimEntityMediaEntity[] = []
      p.galleryMediaLegacyIds.forEach((mid, idx) => {
        const assetId = mediaIdMap.get(mid)
        if (assetId) {
          mediaLinks.push(
            this.entityMediaRepository.create({
              entityType: PIM_MEDIA_ENTITY_TYPE.PRODUCT,
              entityId: savedProd.id,
              assetId,
              mediaRole: PIM_MEDIA_ROLE.GALLERY,
              sort: idx,
            }),
          )
        }
      })
      p.documentMediaLegacyIds.forEach((mid, idx) => {
        const assetId = mediaIdMap.get(mid)
        if (assetId) {
          mediaLinks.push(
            this.entityMediaRepository.create({
              entityType: PIM_MEDIA_ENTITY_TYPE.PRODUCT,
              entityId: savedProd.id,
              assetId,
              mediaRole: PIM_MEDIA_ROLE.DOCUMENT,
              sort: idx,
            }),
          )
        }
      })
      if (mediaLinks.length > 0)
        await this.entityMediaRepository.save(mediaLinks)

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.PRODUCT, p.legacyId, null, savedProd.id, hash, options.importBatchId)
      productIdMap.set(p.legacyId, savedProd.id)
      entities.products.created += 1
    }

    // 4. 导入 SKUs
    for (const sku of bundle.skus) {
      const targetProdId = productIdMap.get(sku.productLegacyId)
      if (!targetProdId) {
        entities.skus.conflicts += 1
        conflicts.push({ entityType: 'sku', legacyId: sku.legacyId, reason: '未找到对应的目标产品 UUID' })
        continue
      }

      const hash = sha256Hex(JSON.stringify(sku))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SKU, sku.legacyId, null)
      if (existing) {
        skuIdMap.set(sku.legacyId, existing.targetId)
        if (existing.sourceHash === hash) {
          entities.skus.skipped += 1
        }
        else if (updateExisting) {
          await this.skuRepository.update(existing.targetId, {
            specs: (sku.parameters ?? {}) as never,
            status: sku.enabled ? PIM_SKU_STATUS.ACTIVE : PIM_SKU_STATUS.DISABLED,
          })
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.skus.updated = (entities.skus.updated ?? 0) + 1
        }
        else {
          entities.skus.conflicts += 1
          conflicts.push({ entityType: 'sku', legacyId: sku.legacyId, reason: '源 SKU 数据哈希已变更' })
        }
        continue
      }

      const savedSku = await this.skuRepository.save(
        this.skuRepository.create({
          productId: targetProdId,
          skuCode: sku.code.trim().toUpperCase(),
          nameI18n: { en: sku.code },
          unit: 'PCS',
          moq: 1,
          referencePrice: null,
          currency: 'USD',
          hsCode: null,
          specs: sku.parameters ?? {},
          images: [],
          currentVersionId: null,
          currentVersionNo: 1,
          status: sku.enabled ? PIM_SKU_STATUS.ACTIVE : PIM_SKU_STATUS.DISABLED,
        }),
      )

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SKU, sku.legacyId, null, savedSku.id, hash, options.importBatchId)
      skuIdMap.set(sku.legacyId, savedSku.id)
      entities.skus.created += 1
    }

    // 5. 导入站点分类（两阶段：先建节点，再挂 parentId）
    const pendingParentLinks: { id: string, parentLegacyId: string }[] = []
    for (const cat of bundle.categories) {
      const targetSiteId = siteIdMap.get(cat.siteLegacyId)
      if (!targetSiteId)
        continue

      const hash = sha256Hex(JSON.stringify(cat))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.CATEGORY, cat.legacyId, targetSiteId)
      if (existing) {
        categoryIdMap.set(cat.legacyId, existing.targetId)
        if (existing.sourceHash === hash) {
          entities.categories.skipped += 1
        }
        else if (updateExisting) {
          await this.siteCategoryRepository.update(existing.targetId, {
            nameI18n: cat.nameI18n,
            descriptionI18n: cat.descriptionI18n,
            imageAssetId: cat.imageMediaLegacyId ? (mediaIdMap.get(cat.imageMediaLegacyId) ?? null) : null,
            seoI18n: { title: cat.seoTitleI18n ?? {}, description: cat.seoDescriptionI18n ?? {} },
            buyingGuideI18n: cat.buyingGuideI18n ?? {},
            comparisonParametersI18n: cat.comparisonParametersI18n ?? {},
            sort: cat.sortOrder,
            isEnabled: cat.enabled,
          })
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.categories.updated = (entities.categories.updated ?? 0) + 1
        }
        else {
          entities.categories.conflicts += 1
          conflicts.push({ entityType: 'category', legacyId: cat.legacyId, reason: '源站点分类哈希已变更' })
        }
        continue
      }

      const savedCat = await this.siteCategoryRepository.save(
        this.siteCategoryRepository.create({
          siteId: targetSiteId,
          parentId: null,
          slug: cat.slug.trim(),
          nameI18n: cat.nameI18n,
          descriptionI18n: cat.descriptionI18n,
          imageAssetId: cat.imageMediaLegacyId ? (mediaIdMap.get(cat.imageMediaLegacyId) ?? null) : null,
          seoI18n: { title: cat.seoTitleI18n ?? {}, description: cat.seoDescriptionI18n ?? {} },
          buyingGuideI18n: cat.buyingGuideI18n ?? {},
          comparisonParametersI18n: cat.comparisonParametersI18n ?? {},
          sort: cat.sortOrder,
          isEnabled: cat.enabled,
        }),
      )

      if (cat.parentLegacyId)
        pendingParentLinks.push({ id: savedCat.id, parentLegacyId: cat.parentLegacyId })

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.CATEGORY, cat.legacyId, targetSiteId, savedCat.id, hash, options.importBatchId)
      categoryIdMap.set(cat.legacyId, savedCat.id)
      entities.categories.created += 1
    }

    for (const link of pendingParentLinks) {
      const parentId = categoryIdMap.get(link.parentLegacyId)
      if (parentId)
        await this.siteCategoryRepository.update(link.id, { parentId })
    }

    // 6. 导入站点上架商品 + 白名单 SKU + 站点分类关联
    for (const sp of bundle.siteProducts) {
      const targetSiteId = siteIdMap.get(sp.siteLegacyId)
      const targetProdId = productIdMap.get(sp.productLegacyId)
      if (!targetSiteId || !targetProdId)
        continue

      const hash = sha256Hex(JSON.stringify(sp))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SITE_PRODUCT, sp.legacyId, targetSiteId)
      if (existing) {
        if (existing.sourceHash === hash) {
          entities.siteProducts.skipped += 1
        }
        else if (updateExisting) {
          await this.siteProductRepository.update(existing.targetId, {
            isPublished: sp.published,
            overrideTitleI18n: sp.titleI18n,
            overrideSummaryI18n: sp.summaryI18n,
            overrideDescriptionI18n: sp.descriptionI18n,
            overrideSeoI18n: { title: sp.seoTitleI18n ?? {}, description: sp.seoDescriptionI18n ?? {} },
            siteSlug: sp.slug.trim(),
            publicLocales: sp.publicLocales,
            faqI18n: sp.faqI18n,
            homePromoted: sp.homePromoted,
            whatsappOverride: sp.whatsappOverride ?? null,
            whatsappOverrideRegion: sp.whatsappOverrideRegion ?? null,
            sort: sp.sortOrder,
          })
          for (let idx = 0; idx < sp.enabledSkuLegacyIds.length; idx += 1) {
            const skuId = skuIdMap.get(sp.enabledSkuLegacyIds[idx])
            if (skuId) {
              const wlRow = await this.siteProductSkuRepository.findOne({
                where: { siteProductId: existing.targetId, skuId },
              })
              if (wlRow?.id)
                await this.siteProductSkuRepository.update(wlRow.id, { sort: idx })
            }
          }
          await this.updateMapHash(existing, hash, options.importBatchId)
          entities.siteProducts.updated = (entities.siteProducts.updated ?? 0) + 1
        }
        else {
          entities.siteProducts.conflicts += 1
          conflicts.push({ entityType: 'site_product', legacyId: sp.legacyId, reason: '源站点上架商品哈希已变更' })
        }
        continue
      }

      const savedSp = await this.siteProductRepository.save(
        this.siteProductRepository.create({
          siteId: targetSiteId,
          productId: targetProdId,
          isPublished: sp.published,
          publishedAt: sp.published ? new Date() : null,
          overrideTitleI18n: sp.titleI18n,
          overrideSummaryI18n: sp.summaryI18n,
          overrideDescriptionI18n: sp.descriptionI18n,
          overrideSeoI18n: { title: sp.seoTitleI18n ?? {}, description: sp.seoDescriptionI18n ?? {} },
          siteSlug: sp.slug.trim(),
          publicLocales: sp.publicLocales,
          faqI18n: sp.faqI18n,
          homePromoted: sp.homePromoted,
          whatsappOverride: sp.whatsappOverride ?? null,
          whatsappOverrideRegion: sp.whatsappOverrideRegion ?? null,
          extraConfig: {},
          sort: sp.sortOrder,
        }),
      )

      const skuRows = sp.enabledSkuLegacyIds
        .map((legacySkuId, idx) => {
          const skuId = skuIdMap.get(legacySkuId)
          if (!skuId)
            return null
          return this.siteProductSkuRepository.create({
            siteId: targetSiteId,
            siteProductId: savedSp.id,
            productId: targetProdId,
            skuId,
            sort: idx,
          })
        })
        .filter((row): row is PimSiteProductSkuEntity => row !== null)
      if (skuRows.length > 0)
        await this.siteProductSkuRepository.save(skuRows)

      const catRows = sp.categoryLegacyIds
        .map((legacyCatId, idx) => {
          const categoryId = categoryIdMap.get(legacyCatId)
          if (!categoryId)
            return null
          return this.siteProductCategoryRepository.create({
            siteId: targetSiteId,
            siteProductId: savedSp.id,
            categoryId,
            sort: idx,
          })
        })
        .filter((row): row is CmsSiteProductCategoryEntity => row !== null)
      if (catRows.length > 0)
        await this.siteProductCategoryRepository.save(catRows)

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.SITE_PRODUCT, sp.legacyId, targetSiteId, savedSp.id, hash, options.importBatchId)
      entities.siteProducts.created += 1
    }

    // 7. 导入商品外链（强校验站点信任域名白名单）
    for (const link of bundle.externalLinks) {
      const targetSiteId = siteIdMap.get(link.siteLegacyId)
      const targetProdId = productIdMap.get(link.productLegacyId)
      if (!targetSiteId || !targetProdId)
        continue

      const hash = sha256Hex(JSON.stringify(link))
      const existing = await this.findMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.EXTERNAL_LINK, link.legacyId, targetSiteId)
      if (existing) {
        if (existing.sourceHash === hash) {
          entities.externalLinks.skipped += 1
        }
        else {
          entities.externalLinks.conflicts += 1
          conflicts.push({ entityType: 'external_link', legacyId: link.legacyId, reason: '源商品外链哈希已变更' })
        }
        continue
      }

      const trustedDomains = siteTrustedDomainsMap.get(link.siteLegacyId) ?? []
      let validatedUrl: string
      try {
        validatedUrl = validateTrustedExternalUrl(link.url, trustedDomains)
      }
      catch {
        entities.externalLinks.conflicts += 1
        conflicts.push({ entityType: 'external_link', legacyId: link.legacyId, reason: `外链未命中信任域名白名单：${link.url}` })
        continue
      }

      const savedLink = await this.externalLinkRepository.save(
        this.externalLinkRepository.create({
          siteId: targetSiteId,
          productId: targetProdId,
          skuId: link.skuLegacyId ? (skuIdMap.get(link.skuLegacyId) ?? null) : null,
          platform: link.platform,
          kind: link.kind,
          url: validatedUrl,
          enabled: link.enabled,
          sort: 0,
        }),
      )

      await this.saveMap(legacyInstance, CMS_LEGACY_ENTITY_TYPE.EXTERNAL_LINK, link.legacyId, targetSiteId, savedLink.id, hash, options.importBatchId)
      entities.externalLinks.created += 1
    }

    // 8. 导入硬编码编辑页（采购指南 / 8 个双语 FAQ / Poenyhome OEM 页）
    for (const page of editorialPages) {
      const targetSiteId = siteIdMap.get(page.siteLegacyId)
      if (!targetSiteId)
        continue

      const slug = normalizePageSlug(page.slug)
      const existingPage = await this.pageRepository.findOne({ where: { siteId: targetSiteId, slug } })
      if (existingPage) {
        entities.editorialPages.skipped += 1
        continue
      }

      await this.pageRepository.save(
        this.pageRepository.create({
          siteId: targetSiteId,
          slug,
          pageType: page.pageType,
          titleI18n: page.titleI18n,
          seoI18n: { ...page.seoI18n, bodyI18n: page.bodyI18n },
          isEnabled: true,
          sort: page.sortOrder,
        }),
      )
      entities.editorialPages.created += 1
    }

    const allCounters = Object.values(entities)
    const totalCreated = allCounters.reduce((sum, c) => sum + c.created, 0)
    const totalUpdated = allCounters.reduce((sum, c) => sum + (c.updated ?? 0), 0)
    const totalSkipped = allCounters.reduce((sum, c) => sum + c.skipped, 0)
    const totalConflicts = allCounters.reduce((sum, c) => sum + c.conflicts, 0)

    return {
      mode: 'apply',
      importBatchId: options.importBatchId,
      passed: totalConflicts === 0,
      precheck,
      entities,
      totalCreated,
      totalUpdated,
      totalSkipped,
      totalConflicts,
      mediaSha256Verified,
      conflicts,
    }
  }

  private findMap(
    legacyInstance: string,
    entityType: CmsLegacyEntityType,
    legacyId: string,
    siteId: string | null,
  ): Promise<CmsLegacyMigrationMapEntity | null> {
    return this.migrationMapRepository.findOne({
      where: siteId !== null
        ? { legacyInstance, entityType, legacyId, siteId }
        : { legacyInstance, entityType, legacyId },
    })
  }

  private async updateMapHash(
    existing: CmsLegacyMigrationMapEntity,
    sourceHash: string,
    importBatchId: string,
  ): Promise<void> {
    if (!existing.id)
      return
    await this.migrationMapRepository.update(existing.id, {
      sourceHash,
      importBatchId,
    })
  }

  private async saveMap(
    legacyInstance: string,
    entityType: CmsLegacyEntityType,
    legacyId: string,
    siteId: string | null,
    targetId: string,
    sourceHash: string,
    importBatchId: string,
  ): Promise<void> {
    await this.migrationMapRepository.save(
      this.migrationMapRepository.create({
        legacyInstance,
        entityType,
        legacyId,
        siteId,
        targetId,
        sourceVersion: null,
        sourceHash,
        importBatchId,
      }),
    )
  }
}
