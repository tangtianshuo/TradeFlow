/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: Payload -> TradeFlow 迁移包结构契约与预检引擎（只读冲突检测，不自动合并同码异物或不同品牌商品）
 */
export interface LegacySiteRecord {
  legacyId: string
  slug: string
  name: string
  host: string
  enabled: boolean
  publicLocales: string[]
  publicBrandNameI18n?: Record<string, string>
  organizationNameI18n?: Record<string, string>
  businessEmail?: string | null
  autoReceipt?: boolean
  whatsapp?: string | null
  whatsappRegion?: string | null
  trustedDomains: string[]
}

export interface LegacyCategoryRecord {
  legacyId: string
  siteLegacyId: string
  parentLegacyId: string | null
  slug: string
  nameI18n: Record<string, string>
  descriptionI18n: Record<string, string>
  imageMediaLegacyId?: string | null
  seoTitleI18n?: Record<string, string>
  seoDescriptionI18n?: Record<string, string>
  buyingGuideI18n?: Record<string, string>
  comparisonParametersI18n?: Record<string, string>
  sortOrder: number
  enabled: boolean
}

export interface LegacyProductRecord {
  legacyId: string
  sourceKey: string | null
  spuCode: string
  nameI18n: Record<string, string>
  summaryI18n: Record<string, string>
  descriptionI18n: Record<string, string>
  model: string | null
  manufacturerModel: string | null
  productBrand: string | null
  material: string | null
  featuresI18n: Record<string, string>[]
  applications: string[]
  parameters: { name: Record<string, string>, value: Record<string, string>, unit?: string }[]
  galleryMediaLegacyIds: string[]
  documentMediaLegacyIds: string[]
  published: boolean
}

export interface LegacySkuParameterItem {
  labelI18n: Record<string, string>
  value: string
  unit: string
}

export interface LegacySkuRecord {
  legacyId: string
  productLegacyId: string
  code: string
  enabled: boolean
  parameters: Record<string, unknown>
  parameterList?: LegacySkuParameterItem[]
}

export interface LegacySiteProductRecord {
  legacyId: string
  siteLegacyId: string
  productLegacyId: string
  slug: string
  titleI18n: Record<string, string>
  summaryI18n: Record<string, string>
  descriptionI18n: Record<string, string>
  seoTitleI18n?: Record<string, string>
  seoDescriptionI18n?: Record<string, string>
  categoryLegacyIds: string[]
  enabledSkuLegacyIds: string[]
  publicLocales: string[]
  faqI18n: { question: Record<string, string>, answer: Record<string, string> }[]
  homePromoted: boolean
  whatsappOverride?: string | null
  whatsappOverrideRegion?: string | null
  sortOrder: number
  published: boolean
}

export interface LegacyMediaRecord {
  legacyId: string
  siteLegacyId: string | null
  filename: string
  legacyPublicPath: string
  mimeType: string
  fileSize: number
  sha256: string
  altI18n: Record<string, string>
  isPublic: boolean
  width?: number | null
  height?: number | null
  locale?: string | null
  version?: string | null
}

export interface LegacyExternalLinkRecord {
  legacyId: string
  siteLegacyId: string
  productLegacyId: string
  skuLegacyId: string | null
  platform: string
  kind: 'product' | 'store'
  url: string
  enabled: boolean
}

export interface LegacyInquiryRecord {
  legacyId: string
  siteLegacyId: string
  reference: string
  locale: string
  name: string
  email: string
  company?: string | null
  country?: string | null
  phone?: string | null
  message: string
  customizationType?: 'oem' | 'odm' | 'undecided' | null
  estimatedQuantity?: number | null
  items: {
    skuCode?: string | null
    productName?: string | null
    parameters?: unknown
    quantity?: number | null
    unit?: string | null
    url?: string | null
  }[]
  sourceUrl?: string | null
  consentAt?: string | null
  processingStatus: 'pending' | 'processed'
  createdAt: string
}

export interface LegacyHeroSlideRecord {
  enabled: boolean
  imageMediaLegacyId: string | null
  categoryLegacyId: string | null
  titleI18n: Record<string, string>
  descriptionI18n: Record<string, string>
}

export interface LegacySiteContentRecord {
  legacyId: string
  siteLegacyId: string
  headlineI18n: Record<string, string>
  introI18n: Record<string, string>
  homeSeoTitleI18n: Record<string, string>
  homeSeoDescriptionI18n: Record<string, string>
  shopEnabled: boolean
  shopLabel: string | null
  shopUrl: string | null
  oemLabel: string | null
  oemDetails: string | null
  aboutI18n: Record<string, string>
  contactI18n: Record<string, string>
  privacyI18n: Record<string, string>
  termsI18n: Record<string, string>
  heroSlides?: LegacyHeroSlideRecord[]
}

export interface LegacyEditorialPageRecord {
  legacyId: string
  siteLegacyId: string
  slug: string
  pageType: number
  titleI18n: Record<string, string>
  seoI18n: Record<string, unknown>
  bodyI18n: Record<string, string>
  sortOrder: number
}

export interface LegacyMigrationBundle {
  schemaVersion: '2.0'
  exportedAt: string
  legacyInstance: string
  sites: LegacySiteRecord[]
  categories: LegacyCategoryRecord[]
  products: LegacyProductRecord[]
  skus: LegacySkuRecord[]
  siteProducts: LegacySiteProductRecord[]
  siteContents?: LegacySiteContentRecord[]
  editorialPages?: LegacyEditorialPageRecord[]
  media: LegacyMediaRecord[]
  externalLinks: LegacyExternalLinkRecord[]
  inquiries: LegacyInquiryRecord[]
}

export interface PrecheckIssue {
  severity: 'error' | 'warning'
  entityType: string
  legacyId: string
  message: string
}

export interface BundlePrecheckReport {
  passed: boolean
  counts: Record<string, number>
  errors: PrecheckIssue[]
  warnings: PrecheckIssue[]
}

/** 对迁移包执行只读预检：检测主键/编码冲突、断链、缺失哈希与跨站引用 */
export function precheckMigrationBundle(bundle: LegacyMigrationBundle): BundlePrecheckReport {
  const errors: PrecheckIssue[] = []
  const warnings: PrecheckIssue[] = []

  const siteIds = new Set(bundle.sites.map(s => s.legacyId))
  const productIds = new Set(bundle.products.map(p => p.legacyId))
  const skuById = new Map(bundle.skus.map(s => [s.legacyId, s]))
  const categoryById = new Map(bundle.categories.map(c => [c.legacyId, c]))

  // 1. SKU 编码全局唯一检查（禁止自动合并同码异物）
  const skuCodeOwner = new Map<string, string>()
  for (const sku of bundle.skus) {
    const code = sku.code.trim().toUpperCase()
    if (!code) {
      errors.push({ severity: 'error', entityType: 'sku', legacyId: sku.legacyId, message: 'SKU 编码为空' })
      continue
    }
    const existing = skuCodeOwner.get(code)
    if (existing && existing !== sku.legacyId) {
      errors.push({
        severity: 'error',
        entityType: 'sku',
        legacyId: sku.legacyId,
        message: `SKU 编码 ${code} 与旧记录 ${existing} 冲突，需人工裁决，禁止自动合并`,
      })
    }
    else {
      skuCodeOwner.set(code, sku.legacyId)
    }

    if (!productIds.has(sku.productLegacyId)) {
      errors.push({
        severity: 'error',
        entityType: 'sku',
        legacyId: sku.legacyId,
        message: `SKU 引用了不存在的产品 ${sku.productLegacyId}`,
      })
    }
  }

  // 2. 站点分类站内 slug 唯一与同站父级检查
  const categorySlugSet = new Set<string>()
  for (const cat of bundle.categories) {
    if (!siteIds.has(cat.siteLegacyId)) {
      errors.push({ severity: 'error', entityType: 'category', legacyId: cat.legacyId, message: `未知站点 ${cat.siteLegacyId}` })
      continue
    }
    const slugKey = `${cat.siteLegacyId}:${cat.slug.trim()}`
    if (categorySlugSet.has(slugKey)) {
      errors.push({ severity: 'error', entityType: 'category', legacyId: cat.legacyId, message: `站内分类 slug 重复：${cat.slug}` })
    }
    categorySlugSet.add(slugKey)

    if (cat.parentLegacyId) {
      const parent = categoryById.get(cat.parentLegacyId)
      if (parent?.siteLegacyId !== cat.siteLegacyId) {
        errors.push({ severity: 'error', entityType: 'category', legacyId: cat.legacyId, message: `上级分类 ${cat.parentLegacyId} 不存在或跨站` })
      }
    }
  }

  // 3. 站点上架商品 slug 唯一与白名单 SKU 归属检查
  const listingSlugSet = new Set<string>()
  for (const sp of bundle.siteProducts) {
    const slugKey = `${sp.siteLegacyId}:${sp.slug.trim()}`
    if (listingSlugSet.has(slugKey)) {
      errors.push({ severity: 'error', entityType: 'site_product', legacyId: sp.legacyId, message: `站内商品 slug 重复：${sp.slug}` })
    }
    listingSlugSet.add(slugKey)

    if (!productIds.has(sp.productLegacyId)) {
      errors.push({ severity: 'error', entityType: 'site_product', legacyId: sp.legacyId, message: `引用了不存在的产品 ${sp.productLegacyId}` })
    }
    for (const skuId of sp.enabledSkuLegacyIds) {
      const sku = skuById.get(skuId)
      if (sku?.productLegacyId !== sp.productLegacyId) {
        errors.push({ severity: 'error', entityType: 'site_product', legacyId: sp.legacyId, message: `白名单 SKU ${skuId} 不属于产品 ${sp.productLegacyId}` })
      }
    }
    if (sp.published && sp.enabledSkuLegacyIds.length === 0) {
      warnings.push({ severity: 'warning', entityType: 'site_product', legacyId: sp.legacyId, message: '已发布商品未配置白名单 SKU' })
    }
  }

  // 4. 媒体 SHA-256 完整性检查
  for (const media of bundle.media) {
    if (media.sha256?.length !== 64) {
      errors.push({ severity: 'error', entityType: 'media', legacyId: media.legacyId, message: `媒体 ${media.filename} 缺少有效 SHA-256 哈希` })
    }
  }

  // 5. 询盘原编号唯一检查
  const refSet = new Set<string>()
  for (const inq of bundle.inquiries) {
    if (refSet.has(inq.reference)) {
      errors.push({ severity: 'error', entityType: 'inquiry', legacyId: inq.legacyId, message: `历史询盘编号重复：${inq.reference}` })
    }
    refSet.add(inq.reference)
  }

  return {
    passed: errors.length === 0,
    counts: {
      sites: bundle.sites.length,
      categories: bundle.categories.length,
      products: bundle.products.length,
      skus: bundle.skus.length,
      siteProducts: bundle.siteProducts.length,
      siteContents: bundle.siteContents?.length ?? 0,
      editorialPages: bundle.editorialPages?.length ?? 0,
      media: bundle.media.length,
      externalLinks: bundle.externalLinks.length,
      inquiries: bundle.inquiries.length,
    },
    errors,
    warnings,
  }
}
