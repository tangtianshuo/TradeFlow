/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Storefront 公开解析与 SEO 服务：Host 路由解析、别名 301 重定向、预览态绕过缓存与 Sitemap/Robots 生成
 */
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { STORAGE_SERVICE, normalizeStorageKey } from '../../../common/storage/storage.interface'
import { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import { CMS_ENABLE_STATUS, CMS_SITE_STATUS, CMS_URL_LOCALE_MODE } from '../cms.constants'
import type {
  CmsUrlLocaleMode,
  PublishCatalogSnapshotPayload,
  SnapshotCatalogCategory,
  SnapshotCatalogProduct,
  SnapshotPage,
} from '../cms.constants'
import {
  buildCanonicalUrl,
  buildHreflangLinks,
  buildRedirectPrimaryUrl,
  escapeXml,
  normalizeHost,
  normalizePageSlug,
} from '../cms.utils'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsPublishCatalogSnapshotEntity } from '../entities/cms-publish-catalog-snapshot.entity'
import { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsCatalogSnapshotBuilder } from '../publish/catalog-snapshot.builder'
import { CmsPublishService } from '../publish/publish.service'
import { CmsCollectionService } from '../template/collection.service'
import type {
  StorefrontPageVo,
  StorefrontPagesQueryDto,
  StorefrontProductDetailQueryDto,
  StorefrontProductsQueryDto,
  StorefrontPublicProductVo,
  StorefrontResolveVo,
} from './dto/storefront.dto'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ResolvedPublicMediaResult
  = | { notModified: true, mimeType: string, etag: string }
    | { notModified?: false, buffer: Buffer, mimeType: string, etag: string }

function matchesIfNoneMatch(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch?.trim() || !etag)
    return false
  return ifNoneMatch
    .split(',')
    .map(part => part.trim().replace(/^W\//i, '').replace(/^"|"$/g, ''))
    .some(token => token === '*' || token === etag)
}

/** SafetyBackpack 历史 sentra-* -> safetybackpack-* 产品 slug 兼容映射 */
function resolveLegacySafetySlug(slug: string): string | null {
  const match = /^sentra-(fir|ppe|res)-(\d{3})$/i.exec(slug)
  if (!match)
    return null
  return `safetybackpack-${match[1].toLowerCase()}-${match[2]}`
}

@Injectable()
export class StorefrontPublicService {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepository: Repository<CmsSiteDomainEntity>,
    @InjectRepository(CmsPageEntity)
    private readonly pageRepository: Repository<CmsPageEntity>,
    @InjectRepository(CmsPageBlockEntity)
    private readonly blockRepository: Repository<CmsPageBlockEntity>,
    @InjectRepository(CmsPublishReleaseEntity)
    private readonly releaseRepository: Repository<CmsPublishReleaseEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepository: Repository<PimSiteProductEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepository: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    private readonly publishService: CmsPublishService,
    private readonly collections: CmsCollectionService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    @Optional()
    @InjectRepository(CmsPublishCatalogSnapshotEntity)
    private readonly catalogSnapshotRepository?: Repository<CmsPublishCatalogSnapshotEntity>,
    @Optional()
    @InjectRepository(CmsSiteCategoryEntity)
    private readonly siteCategoryRepository?: Repository<CmsSiteCategoryEntity>,
    @Optional()
    @InjectRepository(PimMediaAssetEntity)
    private readonly mediaAssetRepository?: Repository<PimMediaAssetEntity>,
    @Optional()
    private readonly catalogSnapshotBuilder?: CmsCatalogSnapshotBuilder,
  ) {}

  /** 校验受控 Host 与传入 siteId 是否归属同一站点（防止跨站篡改 siteId） */
  async assertHostMatchesSite(rawHost: string | undefined, siteId: string): Promise<void> {
    if (!rawHost?.trim())
      return
    let normalizedHost: string
    try {
      normalizedHost = normalizeHost(rawHost)
    }
    catch {
      return
    }
    const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
    if (domain && domain.siteId !== siteId) {
      throw businessError(CmsErrorCode.STOREFRONT_HOST_MISMATCH.message, {
        status: 403,
        code: CmsErrorCode.STOREFRONT_HOST_MISMATCH,
      })
    }
  }

  /** 获取站点已发布（或预览态）的分类树列表 */
  async getCategories(
    siteId: string,
    previewToken?: string,
  ): Promise<SnapshotCatalogCategory[]> {
    if (!UUID_REGEX.test(siteId?.trim() ?? ''))
      throw businessError('站点 ID 格式不正确', { status: 400 })

    const site = await this.assertPublicSiteAccessible(siteId, previewToken)
    const isPreview = Boolean(previewToken?.trim())

    if (isPreview) {
      if (this.catalogSnapshotBuilder) {
        const built = await this.catalogSnapshotBuilder.buildCatalogSnapshot(site)
        return built.payload.categories
      }
    }
    else {
      const catalog = await this.loadActiveCatalogSnapshot(site)
      if (catalog)
        return catalog.categories
    }

    if (!this.siteCategoryRepository)
      return []

    const rows = await this.siteCategoryRepository.find({
      where: { siteId: site.id, isEnabled: true },
      order: { sort: 'ASC', createTime: 'ASC' },
    })
    return rows.map(cat => ({
      id: cat.id,
      parentId: cat.parentId,
      slug: cat.slug,
      nameI18n: cat.nameI18n ?? {},
      descriptionI18n: cat.descriptionI18n ?? {},
      imageUrl: null,
      seoI18n: cat.seoI18n ?? {},
      buyingGuideI18n: cat.buyingGuideI18n ?? {},
      comparisonParametersI18n: cat.comparisonParametersI18n ?? {},
      sort: cat.sort,
    }))
  }

  /** 兼容旧站 /api/media/file/:filename 公开素材直出（强校验公开授权与站点归属） */
  async resolveLegacyPublicMedia(
    rawHost: string,
    filename: string,
    ifNoneMatch?: string,
  ): Promise<ResolvedPublicMediaResult | null> {
    if (!this.mediaAssetRepository || !rawHost?.trim() || !filename?.trim())
      return null

    if (filename.includes('/') || filename.includes('\\') || filename.includes('..'))
      return null

    let normalizedHost: string
    try {
      normalizedHost = normalizeHost(rawHost)
    }
    catch {
      return null
    }

    const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
    if (!domain)
      return null

    const site = await this.siteRepository.findOne({ where: { id: domain.siteId } })
    if (!site || site.status === CMS_SITE_STATUS.DISABLED)
      return null

    const legacyPath = `/api/media/file/${filename}`
    const asset = await this.mediaAssetRepository.findOne({
      where: { legacyPublicPath: legacyPath },
    })
    if (!asset?.isPublic || !asset.storageKey?.startsWith('public/'))
      return null
    if (asset.siteId !== null && asset.siteId !== site.id)
      return null

    const mimeType = asset.mimeType || 'application/octet-stream'
    if (matchesIfNoneMatch(ifNoneMatch, asset.sha256)) {
      return {
        notModified: true,
        mimeType,
        etag: asset.sha256,
      }
    }

    try {
      const buffer = await this.storage.getObject(asset.storageKey)
      return {
        buffer,
        mimeType,
        etag: asset.sha256,
      }
    }
    catch {
      return null
    }
  }

  /** 按素材资产 UUID 流式直出已授权公开图片/PDF（校验 isPublic、public/ 前缀、所属站点启用态与跨站隔离） */
  async resolvePublicMediaAssetById(
    rawHost: string | undefined,
    assetId: string,
    ifNoneMatch?: string,
  ): Promise<ResolvedPublicMediaResult | null> {
    if (!this.mediaAssetRepository || !UUID_REGEX.test(assetId))
      return null

    const asset = await this.mediaAssetRepository.findOne({ where: { id: assetId } })
    if (!asset?.isPublic || !asset.storageKey?.startsWith('public/'))
      return null

    if (asset.siteId !== null) {
      const ownerSite = await this.siteRepository.findOne({ where: { id: asset.siteId } })
      if (!ownerSite || ownerSite.status === CMS_SITE_STATUS.DISABLED)
        return null

      // 若请求来自已绑定的独立站域名，禁止跨站读取另一站点的专属素材（中央共享素材 siteId=null 除外）
      if (rawHost?.trim()) {
        try {
          const normalizedHost = normalizeHost(rawHost)
          const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
          if (domain && domain.siteId !== asset.siteId)
            return null
        }
        catch {
          // 管理后台 IP:端口等非独立站域名允许预览缩略图
        }
      }
    }

    const mimeType = asset.mimeType || 'application/octet-stream'
    if (matchesIfNoneMatch(ifNoneMatch, asset.sha256)) {
      return {
        notModified: true,
        mimeType,
        etag: asset.sha256,
      }
    }

    try {
      const buffer = await this.storage.getObject(asset.storageKey)
      return {
        buffer,
        mimeType,
        etag: asset.sha256,
      }
    }
    catch {
      return null
    }
  }

  /** 流式直出 public/* 公开对象存储文件（拒绝任何非 public/ 前缀键） */
  async resolvePublicStorageFile(
    rawKey: string,
  ): Promise<{ buffer: Buffer, mimeType: string } | null> {
    if (!rawKey?.trim())
      return null

    let normalized: string
    try {
      normalized = normalizeStorageKey(rawKey)
    }
    catch {
      return null
    }

    if (!normalized.startsWith('public/'))
      return null

    const ext = normalized.split('.').pop()?.toLowerCase() ?? ''
    const mimeMap: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      svg: 'image/svg+xml',
      pdf: 'application/pdf',
    }

    try {
      const buffer = await this.storage.getObject(normalized)
      return {
        buffer,
        mimeType: mimeMap[ext] ?? 'application/octet-stream',
      }
    }
    catch {
      return null
    }
  }

  /**
   * 按 Host（及可选 previewToken）解析独立站上下文：
   * - 未知/停用/草稿无有效令牌返回 NOT_FOUND
   * - 别名域返回 REDIRECT（301 跳转主域并保留路径与查询参数）
   * - 有效预览令牌绕过快照返回草稿并标记 isPreview=true, noindex=true
   */
  async resolve(
    rawHost: string,
    options: {
      previewToken?: string
      path?: string
      queryParams?: Record<string, string | string[] | undefined>
    } = {},
  ): Promise<StorefrontResolveVo> {
    if (!rawHost?.trim())
      return this.notFoundResponse('DOMAIN_NOT_FOUND')

    let normalizedHost: string
    try {
      normalizedHost = normalizeHost(rawHost)
    }
    catch {
      return this.notFoundResponse('DOMAIN_NOT_FOUND')
    }

    const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
    if (!domain)
      return this.notFoundResponse('DOMAIN_NOT_FOUND')

    const site = await this.siteRepository.findOne({ where: { id: domain.siteId } })
    if (!site || site.status === CMS_SITE_STATUS.DISABLED)
      return this.notFoundResponse('SITE_DISABLED')

    const previewToken = options.previewToken?.trim()
    let isPreview = false
    if (previewToken) {
      const valid = await this.publishService.validatePreviewToken(site.id, previewToken)
      if (!valid)
        return this.notFoundResponse('PREVIEW_TOKEN_INVALID')
      isPreview = true
    }
    else if (site.status !== CMS_SITE_STATUS.ACTIVE) {
      return this.notFoundResponse('SITE_NOT_PUBLISHED')
    }

    // 命中别名域名时，跳转至主域（保留路径与追踪参数）
    if (!domain.isPrimary) {
      const primaryDomain = await this.domainRepository.findOne({
        where: { siteId: site.id, isPrimary: true },
      })
      if (!primaryDomain)
        return this.notFoundResponse('PRIMARY_DOMAIN_MISSING')

      const redirectUrl = buildRedirectPrimaryUrl(
        primaryDomain.host,
        options.path ?? '/',
        options.queryParams ?? {},
      )
      return {
        status: 'REDIRECT',
        action: 'REDIRECT',
        isPreview,
        noindex: isPreview,
        primaryHost: primaryDomain.host,
        redirectToPrimaryUrl: redirectUrl,
      }
    }

    if (isPreview) {
      return {
        status: 'OK',
        action: 'RENDER',
        isPreview: true,
        noindex: true,
        primaryHost: domain.host,
        releaseVersion: null,
        site: {
          id: site.id,
          code: site.code,
          name: site.name,
          locales: site.locales ?? ['en'],
          defaultLocale: site.defaultLocale,
          urlLocaleMode: site.urlLocaleMode ?? CMS_URL_LOCALE_MODE.QUERY,
          siteConfig: site.siteConfig ?? {},
          themeConfig: site.themeConfig ?? {},
          contactConfig: site.contactConfig ?? {},
          navigationI18n: site.navigationI18n ?? {},
          seoDefaultsI18n: site.seoDefaultsI18n ?? {},
        },
      }
    }

    if (!site.publishedReleaseId)
      return this.notFoundResponse('SITE_NOT_PUBLISHED')

    const release = await this.releaseRepository.findOne({
      where: { id: site.publishedReleaseId, siteId: site.id },
    })
    if (!release?.snapshotPayload)
      return this.notFoundResponse('RELEASE_NOT_FOUND')

    const snapshot = release.snapshotPayload
    const path = normalizePageSlug(options.path ?? '/')
    const cacheKey = `${site.id}:${domain.host}:${snapshot.site.defaultLocale}:${path}:v${release.versionNo}`

    return {
      status: 'OK',
      action: 'RENDER',
      isPreview: false,
      noindex: false,
      primaryHost: domain.host,
      releaseVersion: release.versionNo,
      cacheKey,
      site: {
        id: snapshot.site.id,
        code: snapshot.site.code,
        name: snapshot.site.name,
        locales: snapshot.site.locales,
        defaultLocale: snapshot.site.defaultLocale,
        urlLocaleMode: snapshot.site.urlLocaleMode ?? site.urlLocaleMode ?? CMS_URL_LOCALE_MODE.QUERY,
        siteConfig: snapshot.site.siteConfig ?? site.siteConfig ?? {},
        themeConfig: snapshot.site.themeConfig,
        contactConfig: snapshot.site.contactConfig,
        navigationI18n: snapshot.site.navigationI18n,
        seoDefaultsI18n: snapshot.site.seoDefaultsI18n,
      },
    }
  }

  /** 获取站点页面内容、区块、canonical 与 hreflang */
  async getPage(dto: StorefrontPagesQueryDto): Promise<StorefrontPageVo> {
    const site = await this.assertPublicSiteAccessible(dto.siteId, dto.previewToken)
    const isPreview = Boolean(dto.previewToken?.trim())
    const targetSlug = normalizePageSlug(dto.slug ?? '/')

    if (isPreview) {
      const primaryDomain = await this.domainRepository.findOne({
        where: { siteId: site.id, isPrimary: true },
      })
      const primaryHost = primaryDomain?.host ?? `${site.code}.local`
      const locales = site.locales ?? [site.defaultLocale]
      const locale = dto.locale && locales.includes(dto.locale) ? dto.locale : site.defaultLocale

      const page = await this.pageRepository.findOne({
        where: { siteId: site.id, slug: targetSlug, isEnabled: true },
      })
      if (!page) {
        throw businessError(CmsErrorCode.PAGE_NOT_EXISTS.message, {
          status: 404,
          code: CmsErrorCode.PAGE_NOT_EXISTS,
        })
      }

      const blocks = await this.blockRepository.find({
        where: { pageId: page.id, isVisible: true },
        order: { sort: 'ASC', createTime: 'ASC' },
      })

      const urlMode = this.resolveUrlLocaleMode(site.urlLocaleMode)
      return {
        siteId: site.id,
        locale,
        defaultLocale: site.defaultLocale,
        slug: page.slug,
        pageType: page.pageType,
        title: page.titleI18n?.[locale] ?? page.titleI18n?.[site.defaultLocale] ?? site.name,
        titleI18n: page.titleI18n ?? {},
        seoI18n: page.seoI18n ?? {},
        blocks: blocks.map(b => ({
          id: b.id,
          blockKey: b.blockKey,
          blockType: b.blockType,
          config: b.config ?? {},
          contentI18n: b.contentI18n ?? {},
          sort: b.sort,
          isVisible: b.isVisible,
        })),
        canonical: buildCanonicalUrl(primaryHost, page.slug, locale, site.defaultLocale, urlMode),
        hreflang: buildHreflangLinks(primaryHost, page.slug, locales, site.defaultLocale, urlMode),
        isPreview: true,
        noindex: true,
        releaseVersion: null,
      }
    }

    const release = await this.getActiveRelease(site)
    const snapshot = release.snapshotPayload
    const locales = snapshot.site.locales ?? [snapshot.site.defaultLocale]
    const defaultLocale = snapshot.site.defaultLocale
    const locale = dto.locale && locales.includes(dto.locale) ? dto.locale : defaultLocale
    const primaryHost = snapshot.primaryHost
    const urlMode = this.resolveUrlLocaleMode(snapshot.site.urlLocaleMode ?? site.urlLocaleMode)

    const snapshotPage: SnapshotPage | undefined = snapshot.pages.find(
      p => normalizePageSlug(p.slug) === targetSlug,
    )
    if (!snapshotPage) {
      throw businessError(CmsErrorCode.PAGE_NOT_EXISTS.message, {
        status: 404,
        code: CmsErrorCode.PAGE_NOT_EXISTS,
      })
    }

    return {
      siteId: site.id,
      locale,
      defaultLocale,
      slug: snapshotPage.slug,
      pageType: snapshotPage.pageType,
      title: snapshotPage.titleI18n?.[locale] ?? snapshotPage.titleI18n?.[defaultLocale] ?? snapshot.site.name,
      titleI18n: snapshotPage.titleI18n ?? {},
      seoI18n: snapshotPage.seoI18n ?? {},
      blocks: snapshotPage.blocks ?? [],
      canonical: buildCanonicalUrl(primaryHost, snapshotPage.slug, locale, defaultLocale, urlMode),
      hreflang: buildHreflangLinks(primaryHost, snapshotPage.slug, locales, defaultLocale, urlMode),
      isPreview: false,
      noindex: false,
      releaseVersion: release.versionNo,
    }
  }

  /** 分页获取站点已上架且含有效（非停用）SKU 的公开产品列表（非预览态优先读取不可变目录快照） */
  async getProducts(dto: StorefrontProductsQueryDto): Promise<PageResult<StorefrontPublicProductVo>> {
    const site = await this.assertPublicSiteAccessible(dto.siteId, dto.previewToken)
    const isPreview = Boolean(dto.previewToken?.trim())

    let selected: Set<string> | undefined
    if (dto.collectionId) {
      const collection = await this.collections.getExists(dto.collectionId)
      if (collection.status !== CMS_ENABLE_STATUS.ENABLED)
        return { list: [], total: 0 }
      selected = new Set(await this.collections.resolveProductIds(collection))
    }

    const keyword = dto.keyword?.trim().toLowerCase()

    // 非预览态读取生效版本冻结目录快照；预览态实时复用同一快照构建器以保证 100% 投影同构
    const catalog = isPreview
      ? (this.catalogSnapshotBuilder ? (await this.catalogSnapshotBuilder.buildCatalogSnapshot(site)).payload : null)
      : await this.loadActiveCatalogSnapshot(site)
    if (catalog) {
      const visibleItems: StorefrontPublicProductVo[] = []
      for (const item of catalog.products) {
        if (selected && !selected.has(item.productId))
          continue
        if (keyword) {
          const hitSpu = item.spuCode.toLowerCase().includes(keyword)
          const hitSlug = item.siteSlug.toLowerCase().includes(keyword)
          const hitTitle = Object.values(item.titleI18n).some(v => v.toLowerCase().includes(keyword))
          if (!hitSpu && !hitSlug && !hitTitle)
            continue
        }
        visibleItems.push(this.snapshotProductToVo(item))
      }
      const start = (dto.pageNo - 1) * dto.pageSize
      return {
        list: visibleItems.slice(start, start + dto.pageSize),
        total: visibleItems.length,
      }
    }

    const siteProducts = await this.siteProductRepository.find({
      where: { siteId: dto.siteId, isPublished: true },
      order: { sort: 'ASC', createTime: 'DESC' },
    })

    if (siteProducts.length === 0)
      return { list: [], total: 0 }

    const productIds = [...new Set(siteProducts.map(sp => sp.productId))]
    const [products, skus] = await Promise.all([
      this.productRepository.find({ where: { id: In(productIds) } }),
      this.skuRepository.find({ where: { productId: In(productIds) } }),
    ])

    const productById = new Map(products.map(p => [p.id, p]))
    const skusByProduct = new Map<string, PimSkuEntity[]>()
    for (const sku of skus) {
      if (sku.status !== PIM_SKU_STATUS.ACTIVE)
        continue
      const list = skusByProduct.get(sku.productId) ?? []
      list.push(sku)
      skusByProduct.set(sku.productId, list)
    }

    const visibleItems: StorefrontPublicProductVo[] = []

    for (const sp of siteProducts) {
      if (selected && !selected.has(sp.productId))
        continue
      const product = productById.get(sp.productId)
      if (product?.status !== PIM_PRODUCT_STATUS.ACTIVE)
        continue

      const activeSkus = skusByProduct.get(product.id) ?? []
      if (activeSkus.length === 0)
        continue

      const titleI18n = this.mergeI18nOverride(product.nameI18n, sp.overrideTitleI18n)
      const slug = sp.siteSlug ?? product.spuCode

      if (keyword) {
        const hitSpu = product.spuCode.toLowerCase().includes(keyword)
        const hitSlug = slug.toLowerCase().includes(keyword)
        const hitTitle = Object.values(titleI18n).some(v => v.toLowerCase().includes(keyword))
        if (!hitSpu && !hitSlug && !hitTitle)
          continue
      }

      visibleItems.push(this.toPublicProductVo(sp, product, activeSkus))
    }

    const start = (dto.pageNo - 1) * dto.pageSize
    return {
      list: visibleItems.slice(start, start + dto.pageSize),
      total: visibleItems.length,
    }
  }

  /** 按 slug 获取站点单产品公开详情与可选 SKU 规格表（非预览态优先读取不可变目录快照） */
  async getProductBySlug(
    slug: string,
    dto: StorefrontProductDetailQueryDto,
  ): Promise<StorefrontPublicProductVo> {
    const site = await this.assertPublicSiteAccessible(dto.siteId, dto.previewToken)
    const isPreview = Boolean(dto.previewToken?.trim())
    const trimmedSlug = slug.trim()
    const mappedSafetySlug = site.code === 'safetybackpack' ? resolveLegacySafetySlug(trimmedSlug) : null

    const catalog = isPreview
      ? (this.catalogSnapshotBuilder ? (await this.catalogSnapshotBuilder.buildCatalogSnapshot(site)).payload : null)
      : await this.loadActiveCatalogSnapshot(site)
    if (catalog) {
      const matched = catalog.products.find(
        p =>
          p.siteSlug === trimmedSlug
          || p.spuCode === trimmedSlug
          || (mappedSafetySlug !== null && p.siteSlug === mappedSafetySlug),
      )
      if (!matched)
        throw businessError('站点商品不存在', { status: 404 })

      let primaryHost: string
      let siteLocales: string[]
      let defaultLocale: string
      let urlMode: CmsUrlLocaleMode

      if (isPreview) {
        const primaryDomain = await this.domainRepository.findOne({
          where: { siteId: site.id, isPrimary: true },
        })
        primaryHost = primaryDomain?.host ?? `${site.code}.local`
        siteLocales = site.locales ?? [site.defaultLocale]
        defaultLocale = site.defaultLocale
        urlMode = this.resolveUrlLocaleMode(site.urlLocaleMode)
      }
      else {
        const release = await this.getActiveRelease(site)
        primaryHost = release.snapshotPayload.primaryHost
        siteLocales = release.snapshotPayload.site.locales ?? [site.defaultLocale]
        defaultLocale = release.snapshotPayload.site.defaultLocale
        urlMode = this.resolveUrlLocaleMode(
          release.snapshotPayload.site.urlLocaleMode ?? site.urlLocaleMode,
        )
      }

      const locales = matched.publicLocales.length > 0 ? matched.publicLocales : siteLocales
      const locale = dto.locale && locales.includes(dto.locale) ? dto.locale : defaultLocale
      const productPath = `/products/${encodeURIComponent(matched.siteSlug)}`

      return {
        ...this.snapshotProductToVo(matched),
        canonical: buildCanonicalUrl(primaryHost, productPath, locale, defaultLocale, urlMode),
        hreflang: buildHreflangLinks(primaryHost, productPath, locales, defaultLocale, urlMode),
      }
    }

    let siteProduct = await this.siteProductRepository.findOne({
      where: { siteId: dto.siteId, siteSlug: trimmedSlug, isPublished: true },
    })

    let product: PimProductEntity | null = null
    if (siteProduct) {
      product = await this.productRepository.findOne({ where: { id: siteProduct.productId } })
    }
    else {
      // 若未设置自定义 siteSlug，尝试按 spuCode 匹配
      const bySpu = await this.productRepository.findOne({ where: { spuCode: trimmedSlug } })
      if (bySpu) {
        siteProduct = await this.siteProductRepository.findOne({
          where: { siteId: dto.siteId, productId: bySpu.id, isPublished: true },
        })
        if (siteProduct)
          product = bySpu
      }
    }

    if (!siteProduct || product?.status !== PIM_PRODUCT_STATUS.ACTIVE) {
      throw businessError('站点商品不存在', { status: 404 })
    }

    const skus = await this.skuRepository.find({ where: { productId: product.id } })
    const validSkus = skus.filter(s => s.status === PIM_SKU_STATUS.ACTIVE)
    if (validSkus.length === 0)
      throw businessError('站点商品暂无可用规格', { status: 404 })

    const primaryDomain = await this.domainRepository.findOne({
      where: { siteId: site.id, isPrimary: true },
    })
    const primaryHost = primaryDomain?.host ?? `${site.code}.local`
    const locales = site.locales ?? [site.defaultLocale]
    const locale = dto.locale && locales.includes(dto.locale) ? dto.locale : site.defaultLocale
    const urlMode = this.resolveUrlLocaleMode(site.urlLocaleMode)
    const productPath = `/products/${encodeURIComponent(siteProduct.siteSlug ?? product.spuCode)}`

    return {
      ...this.toPublicProductVo(siteProduct, product, validSkus),
      canonical: buildCanonicalUrl(primaryHost, productPath, locale, site.defaultLocale, urlMode),
      hreflang: buildHreflangLinks(primaryHost, productPath, locales, site.defaultLocale, urlMode),
    }
  }

  /** 生成按主域隔离的多语言 Sitemap XML（草稿/停用返回 found=false） */
  async buildSitemapXml(rawHost: string): Promise<{ found: boolean, xml: string }> {
    let normalizedHost: string
    try {
      normalizedHost = normalizeHost(rawHost)
    }
    catch {
      return { found: false, xml: '' }
    }

    const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
    if (!domain)
      return { found: false, xml: '' }

    const site = await this.siteRepository.findOne({ where: { id: domain.siteId } })
    if (site?.status !== CMS_SITE_STATUS.ACTIVE || !site.publishedReleaseId)
      return { found: false, xml: '' }

    const primaryDomain = domain.isPrimary
      ? domain
      : await this.domainRepository.findOne({ where: { siteId: site.id, isPrimary: true } })
    if (!primaryDomain)
      return { found: false, xml: '' }

    const release = await this.releaseRepository.findOne({
      where: { id: site.publishedReleaseId, siteId: site.id },
    })
    if (!release?.snapshotPayload)
      return { found: false, xml: '' }

    const snapshot = release.snapshotPayload
    const primaryHost = primaryDomain.host
    const locales = snapshot.site.locales ?? [snapshot.site.defaultLocale]
    const defaultLocale = snapshot.site.defaultLocale
    const urlMode = this.resolveUrlLocaleMode(snapshot.site.urlLocaleMode ?? site.urlLocaleMode)

    const urlEntries: { slug: string, lastmod: string, locales: string[] }[] = snapshot.pages.map(
      page => ({
        slug: page.slug,
        lastmod: page.updatedAt || snapshot.generatedAt,
        locales,
      }),
    )

    const catalog = await this.loadActiveCatalogSnapshot(site)
    if (catalog) {
      if (catalog.products.length > 0 && !urlEntries.some(e => normalizePageSlug(e.slug) === '/products')) {
        urlEntries.push({
          slug: '/products',
          lastmod: catalog.generatedAt,
          locales,
        })
      }
      if (site.code === 'poenyhome') {
        for (const extraSlug of ['/oem-odm', '/contact', '/privacy']) {
          if (!urlEntries.some(e => normalizePageSlug(e.slug) === extraSlug)) {
            urlEntries.push({
              slug: extraSlug,
              lastmod: catalog.generatedAt,
              locales,
            })
          }
        }
      }
      for (const cat of catalog.categories) {
        urlEntries.push({
          slug: `/categories/${encodeURIComponent(cat.slug)}`,
          lastmod: catalog.generatedAt,
          locales,
        })
      }
      for (const prod of catalog.products) {
        urlEntries.push({
          slug: `/products/${encodeURIComponent(prod.siteSlug)}`,
          lastmod: prod.updatedAt || catalog.generatedAt,
          locales: prod.publicLocales.length > 0 ? prod.publicLocales : locales,
        })
      }
    }
    else {
      const siteProducts = await this.siteProductRepository.find({
        where: { siteId: site.id, isPublished: true },
        order: { sort: 'ASC' },
      })
      if (siteProducts.length > 0) {
        const productIds = [...new Set(siteProducts.map(sp => sp.productId))]
        const [products, skus] = await Promise.all([
          this.productRepository.find({ where: { id: In(productIds) } }),
          this.skuRepository.find({ where: { productId: In(productIds) } }),
        ])
        const productMap = new Map(products.map(p => [p.id, p]))
        const validSkuProductIds = new Set(
          skus.filter(s => s.status === PIM_SKU_STATUS.ACTIVE).map(s => s.productId),
        )

        for (const sp of siteProducts) {
          const product = productMap.get(sp.productId)
          if (product?.status !== PIM_PRODUCT_STATUS.ACTIVE)
            continue
          if (!validSkuProductIds.has(product.id))
            continue
          const productSlug = sp.siteSlug ?? product.spuCode
          urlEntries.push({
            slug: `/products/${encodeURIComponent(productSlug)}`,
            lastmod: (sp.updateTime ?? new Date()).toISOString(),
            locales,
          })
        }
      }
    }

    const urlNodes: string[] = []
    for (const entry of urlEntries) {
      const targetLocales = urlMode === CMS_URL_LOCALE_MODE.PREFIX
        ? entry.locales
        : [defaultLocale]
      const alternates = buildHreflangLinks(
        primaryHost,
        entry.slug,
        entry.locales,
        defaultLocale,
        urlMode,
      )
        .map(
          link =>
            `    <xhtml:link rel="alternate" hreflang="${escapeXml(link.locale)}" href="${escapeXml(link.url)}" />`,
        )
        .join('\n')

      for (const locLocale of targetLocales) {
        const loc = buildCanonicalUrl(primaryHost, entry.slug, locLocale, defaultLocale, urlMode)
        urlNodes.push(
          [
            '  <url>',
            `    <loc>${escapeXml(loc)}</loc>`,
            `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`,
            alternates,
            '  </url>',
          ].join('\n'),
        )
      }
    }

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      ...urlNodes,
      '</urlset>',
      '',
    ].join('\n')

    return { found: true, xml }
  }

  /** 生成站点 Robots.txt：启用站点允许抓取并指向 Sitemap；草稿/停用/预览态强制 Disallow: / */
  async buildRobotsTxt(rawHost: string, previewToken?: string): Promise<string> {
    if (previewToken?.trim()) {
      return 'User-agent: *\nDisallow: /\n'
    }

    let normalizedHost: string
    try {
      normalizedHost = normalizeHost(rawHost)
    }
    catch {
      return 'User-agent: *\nDisallow: /\n'
    }

    const domain = await this.domainRepository.findOne({ where: { host: normalizedHost } })
    if (!domain)
      return 'User-agent: *\nDisallow: /\n'

    const site = await this.siteRepository.findOne({ where: { id: domain.siteId } })
    if (site?.status !== CMS_SITE_STATUS.ACTIVE || !site.publishedReleaseId)
      return 'User-agent: *\nDisallow: /\n'

    const primaryDomain = domain.isPrimary
      ? domain
      : await this.domainRepository.findOne({ where: { siteId: site.id, isPrimary: true } })
    if (!primaryDomain)
      return 'User-agent: *\nDisallow: /\n'

    return [
      'User-agent: *',
      'Allow: /',
      '',
      `Sitemap: https://${primaryDomain.host}/sitemap.xml`,
      '',
    ].join('\n')
  }

  private async assertPublicSiteAccessible(siteId: string, previewToken?: string): Promise<CmsSiteEntity> {
    const site = await this.siteRepository.findOne({ where: { id: siteId } })
    if (!site || site.status === CMS_SITE_STATUS.DISABLED)
      throw businessError(CmsErrorCode.SITE_DISABLED_FORBIDDEN.message, { status: 404, code: CmsErrorCode.SITE_DISABLED_FORBIDDEN })

    const trimmedToken = previewToken?.trim()
    if (trimmedToken) {
      const valid = await this.publishService.validatePreviewToken(site.id, trimmedToken)
      if (!valid) {
        throw businessError(CmsErrorCode.PREVIEW_TOKEN_INVALID.message, {
          status: 403,
          code: CmsErrorCode.PREVIEW_TOKEN_INVALID,
        })
      }
      return site
    }

    if (site.status !== CMS_SITE_STATUS.ACTIVE) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        status: 404,
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }

    return site
  }

  private async getActiveRelease(site: CmsSiteEntity): Promise<CmsPublishReleaseEntity> {
    if (!site.publishedReleaseId) {
      throw businessError(CmsErrorCode.RELEASE_NOT_EXISTS.message, {
        status: 404,
        code: CmsErrorCode.RELEASE_NOT_EXISTS,
      })
    }
    const release = await this.releaseRepository.findOne({
      where: { id: site.publishedReleaseId, siteId: site.id },
    })
    if (!release) {
      throw businessError(CmsErrorCode.RELEASE_NOT_EXISTS.message, {
        status: 404,
        code: CmsErrorCode.RELEASE_NOT_EXISTS,
      })
    }
    return release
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

  private publicImageUrl(key: string | null): string | null {
    if (!key?.startsWith('public/'))
      return null
    const raw = this.storage.getPublicUrl(key)
    if (raw.startsWith('/public/'))
      return `/api/public/storefront/public-file?key=${encodeURIComponent(key)}`
    return raw
  }

  private toPublicProductVo(
    sp: PimSiteProductEntity,
    product: PimProductEntity,
    skus: PimSkuEntity[],
  ): StorefrontPublicProductVo {
    return {
      id: sp.id,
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
      coverImageKey: product.coverImageKey?.startsWith('public/') ? product.coverImageKey : null,
      coverImageUrl: this.publicImageUrl(product.coverImageKey),
      gallery: [],
      documents: [],
      titleI18n: this.mergeI18nOverride(product.nameI18n, sp.overrideTitleI18n),
      summaryI18n: this.mergeI18nOverride(product.summaryI18n, sp.overrideSummaryI18n),
      descriptionI18n: this.mergeI18nOverride(product.descriptionI18n, sp.overrideDescriptionI18n),
      seoI18n: sp.overrideSeoI18n ?? null,
      publicLocales: sp.publicLocales ?? [],
      faqI18n: sp.faqI18n ?? [],
      homePromoted: sp.homePromoted ?? false,
      whatsappOverride: sp.whatsappOverride ?? null,
      whatsappOverrideRegion: sp.whatsappOverrideRegion ?? null,
      categoryIds: [],
      externalLinks: [],
      sort: sp.sort ?? 0,
      skus: skus.map(sku => ({
        id: sku.id,
        skuCode: sku.skuCode,
        nameI18n: sku.nameI18n ?? {},
        unit: sku.unit,
        moq: sku.moq,
        referencePrice: sku.referencePrice,
        currency: sku.currency,
        specs: sku.specs ?? {},
        images: (sku.images ?? []).map(key => this.publicImageUrl(key)).filter((url): url is string => Boolean(url)),
      })),
    }
  }

  /** 加载站点当前生效版本对应的目录公开投影（自动解析回滚引用链） */
  private async loadActiveCatalogSnapshot(
    site: CmsSiteEntity,
  ): Promise<PublishCatalogSnapshotPayload | null> {
    if (!this.catalogSnapshotRepository || !site.publishedReleaseId)
      return null

    const snap = await this.catalogSnapshotRepository.findOne({
      where: { releaseId: site.publishedReleaseId, siteId: site.id },
    })
    if (!snap)
      return null
    if (snap.catalogPayload)
      return snap.catalogPayload
    if (!snap.sourceCatalogReleaseId)
      return null

    const source = await this.catalogSnapshotRepository.findOne({
      where: { releaseId: snap.sourceCatalogReleaseId, siteId: site.id },
    })
    return source?.catalogPayload ?? null
  }

  private resolveUrlLocaleMode(mode?: CmsUrlLocaleMode): CmsUrlLocaleMode {
    return mode === CMS_URL_LOCALE_MODE.PREFIX
      ? CMS_URL_LOCALE_MODE.PREFIX
      : CMS_URL_LOCALE_MODE.QUERY
  }

  private snapshotProductToVo(item: SnapshotCatalogProduct): StorefrontPublicProductVo {
    return {
      id: item.siteProductId,
      productId: item.productId,
      spuCode: item.spuCode,
      siteSlug: item.siteSlug,
      brandName: item.brandName,
      model: item.model,
      manufacturerModel: item.manufacturerModel,
      material: item.material,
      featuresI18n: item.featuresI18n,
      applications: item.applications,
      parameters: item.parameters,
      coverImageKey: null,
      coverImageUrl: item.coverImageUrl,
      gallery: item.gallery,
      documents: item.documents,
      titleI18n: item.titleI18n,
      summaryI18n: item.summaryI18n,
      descriptionI18n: item.descriptionI18n,
      seoI18n: item.seoI18n,
      publicLocales: item.publicLocales,
      faqI18n: item.faqI18n,
      homePromoted: item.homePromoted,
      whatsappOverride: item.whatsappOverride,
      whatsappOverrideRegion: item.whatsappOverrideRegion,
      categoryIds: item.categoryIds,
      externalLinks: item.externalLinks,
      sort: item.sort,
      skus: item.skus.map(sku => ({
        id: sku.id,
        skuCode: sku.skuCode,
        nameI18n: sku.nameI18n,
        unit: sku.unit,
        moq: sku.moq,
        referencePrice: sku.referencePrice,
        currency: sku.currency,
        specs: sku.specs,
        images: sku.images,
      })),
    }
  }

  private notFoundResponse(reason: string): StorefrontResolveVo {
    return {
      status: 'NOT_FOUND',
      action: 'NOT_FOUND',
      isPreview: false,
      noindex: true,
      reason,
    }
  }
}
