/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）共享常量、状态码枚举、快照结构与 Outbox 任务类型定义
 */

/** 多语言文本映射 */
export type CmsI18nText = Record<string, string>

/** 站点 URL 多语言模式：prefix=路径前缀（/{locale}/...），query=查询参数（?lang=...） */
export const CMS_URL_LOCALE_MODE = {
  PREFIX: 'prefix',
  QUERY: 'query',
} as const

export type CmsUrlLocaleMode = (typeof CMS_URL_LOCALE_MODE)[keyof typeof CMS_URL_LOCALE_MODE]

/** 站点首页轮播帧配置 */
export interface SiteHeroSlideConfig {
  enabled: boolean
  imageUrl: string | null
  imageFilename?: string | null
  imageWidth?: number | null
  imageHeight?: number | null
  imageAltI18n?: CmsI18nText
  categorySlug?: string | null
  categoryNameI18n?: CmsI18nText
  titleI18n: CmsI18nText
  descriptionI18n: CmsI18nText
}

/** 站点扩展业务配置（品牌名、WhatsApp、外链白名单、首页轮播、双图文案、Poenyhome 转化配置等） */
export interface SiteExtendedConfig {
  publicBrandNameI18n?: CmsI18nText
  organizationNameI18n?: CmsI18nText
  whatsapp?: string
  whatsappRegion?: string
  trustedDomains?: string[]
  autoReceipt?: boolean
  headlineI18n?: CmsI18nText
  introI18n?: CmsI18nText
  aboutI18n?: CmsI18nText
  contactI18n?: CmsI18nText
  privacyI18n?: CmsI18nText
  termsI18n?: CmsI18nText
  heroSlides?: SiteHeroSlideConfig[]
  shopConfig?: {
    enabled?: boolean
    label?: string
    url?: string
  }
  oemConfig?: {
    label?: string
    details?: string
  }
  [key: string]: unknown
}

/** 历史迁移映射实体类型 */
export const CMS_LEGACY_ENTITY_TYPE = {
  SITE: 'site',
  CATEGORY: 'category',
  PRODUCT: 'product',
  SKU: 'sku',
  SITE_PRODUCT: 'site_product',
  MEDIA: 'media',
  INQUIRY: 'inquiry',
  EXTERNAL_LINK: 'external_link',
} as const

export type CmsLegacyEntityType = (typeof CMS_LEGACY_ENTITY_TYPE)[keyof typeof CMS_LEGACY_ENTITY_TYPE]

/** 目录公开投影中的分类节点 */
export interface SnapshotCatalogCategory {
  id: string
  parentId: string | null
  slug: string
  nameI18n: CmsI18nText
  descriptionI18n: CmsI18nText
  imageUrl: string | null
  seoI18n: Record<string, unknown>
  buyingGuideI18n: CmsI18nText
  comparisonParametersI18n: CmsI18nText
  sort: number
}

/** 目录公开投影中的白名单 SKU */
export interface SnapshotCatalogSku {
  id: string
  skuCode: string
  versionNo: number
  nameI18n: CmsI18nText
  unit: string
  moq: number
  referencePrice: string | null
  currency: string
  specs: Record<string, unknown>
  images: string[]
  sort: number
}

/** 目录公开投影中的上架商品 */
export interface SnapshotCatalogProduct {
  siteProductId: string
  productId: string
  spuCode: string
  siteSlug: string
  brandName: string | null
  model: string | null
  manufacturerModel: string | null
  material: string | null
  featuresI18n: CmsI18nText[]
  applications: string[]
  parameters: { name: CmsI18nText, value: CmsI18nText, unit?: string }[]
  coverImageUrl: string | null
  gallery: { url: string, altI18n: CmsI18nText, legacyPublicPath: string | null }[]
  documents: { url: string, altI18n: CmsI18nText, locale: string | null, version: string | null, legacyPublicPath: string | null }[]
  titleI18n: CmsI18nText
  summaryI18n: CmsI18nText
  descriptionI18n: CmsI18nText
  seoI18n: Record<string, unknown> | null
  publicLocales: string[]
  faqI18n: { question: CmsI18nText, answer: CmsI18nText }[]
  homePromoted: boolean
  whatsappOverride: string | null
  whatsappOverrideRegion: string | null
  categoryIds: string[]
  skus: SnapshotCatalogSku[]
  externalLinks: { platform: string, kind: string, url: string, skuId: string | null }[]
  sort: number
  updatedAt: string
}

/** 发布版本冻结的完整目录公开投影 */
export interface PublishCatalogSnapshotPayload {
  categories: SnapshotCatalogCategory[]
  products: SnapshotCatalogProduct[]
  generatedAt: string
}

/** 通用启用/停用状态（模板、产品集合） */
export const CMS_ENABLE_STATUS = {
  DISABLED: 0,
  ENABLED: 1,
} as const

export type CmsEnableStatus = (typeof CMS_ENABLE_STATUS)[keyof typeof CMS_ENABLE_STATUS]

/** 产品集合选品模式：1=静态选品，2=规则筛选 */
export const CMS_COLLECTION_MODE = {
  STATIC: 1,
  RULE: 2,
} as const

export type CmsCollectionMode = (typeof CMS_COLLECTION_MODE)[keyof typeof CMS_COLLECTION_MODE]

/** 站点状态：0=草稿，1=启用已发布，2=已停用 */
export const CMS_SITE_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  DISABLED: 2,
} as const

export type CmsSiteStatus = (typeof CMS_SITE_STATUS)[keyof typeof CMS_SITE_STATUS]

/** 域名 DNS 验证状态：0=待验证，1=已验证，2=解析异常 */
export const CMS_DNS_STATUS = {
  PENDING: 0,
  VERIFIED: 1,
  FAILED: 2,
} as const

export type CmsDnsStatus = (typeof CMS_DNS_STATUS)[keyof typeof CMS_DNS_STATUS]

/** 域名 TLS 证书状态：0=未签发，1=有效，2=即将到期，3=异常 */
export const CMS_TLS_STATUS = {
  UNISSUED: 0,
  VALID: 1,
  EXPIRING: 2,
  ERROR: 3,
} as const

export type CmsTlsStatus = (typeof CMS_TLS_STATUS)[keyof typeof CMS_TLS_STATUS]

/** 批量建站批次状态：0=处理中，1=全部成功，2=部分成功，3=全部失败 */
export const CMS_PROVISION_BATCH_STATUS = {
  PROCESSING: 0,
  ALL_SUCCEEDED: 1,
  PARTIAL_SUCCESS: 2,
  ALL_FAILED: 3,
} as const

export type CmsProvisionBatchStatus
  = (typeof CMS_PROVISION_BATCH_STATUS)[keyof typeof CMS_PROVISION_BATCH_STATUS]

/** 批量建站子项状态：0=待执行，1=成功，2=失败 */
export const CMS_PROVISION_ITEM_STATUS = {
  PENDING: 0,
  SUCCEEDED: 1,
  FAILED: 2,
} as const

export type CmsProvisionItemStatus
  = (typeof CMS_PROVISION_ITEM_STATUS)[keyof typeof CMS_PROVISION_ITEM_STATUS]

/** 页面类型：1=首页，2=产品列表，3=关于我们，4=联系我们，5=专题落地页 */
export const CMS_PAGE_TYPE = {
  HOME: 1,
  PRODUCT_LIST: 2,
  ABOUT: 3,
  CONTACT: 4,
  LANDING: 5,
} as const

export type CmsPageType = (typeof CMS_PAGE_TYPE)[keyof typeof CMS_PAGE_TYPE]

/** 发布版本状态：0=发布中，1=已生效，2=已被新版替代，3=发布失败 */
export const CMS_RELEASE_STATUS = {
  PUBLISHING: 0,
  ACTIVE: 1,
  SUPERSEDED: 2,
  FAILED: 3,
} as const

export type CmsReleaseStatus = (typeof CMS_RELEASE_STATUS)[keyof typeof CMS_RELEASE_STATUS]

/** Outbox 异步任务类型常量 */
export const CMS_OUTBOX_TASKS = {
  SITE_PUBLISH: 'cms.site.publish',
  DOMAIN_VERIFY: 'cms.domain.verify',
} as const

/** 草稿预览令牌默认有效期（分钟） */
export const CMS_PREVIEW_TOKEN_DEFAULT_TTL_MINUTES = 30

/** TLS 证书临期判定阈值（天数） */
export const CMS_TLS_EXPIRING_THRESHOLD_DAYS = 14

/** 模板默认区块定义 */
export interface TemplateBlockSchema {
  blockKey: string
  blockType: string
  config?: Record<string, unknown>
  contentI18n?: Record<string, unknown>
  sort?: number
  isVisible?: boolean
}

/** 模板默认页面定义 */
export interface TemplatePageSchema {
  slug: string
  pageType: number
  titleI18n: CmsI18nText
  seoI18n?: Record<string, unknown>
  isEnabled?: boolean
  sort?: number
  blocks?: TemplateBlockSchema[]
}

/** 产品集合规则筛选条件 */
export interface CollectionFilterRule {
  categoryIds?: string[]
  brandNames?: string[]
  keyword?: string
  [key: string]: unknown
}

/** 发布版本冻结的区块快照 */
export interface SnapshotPageBlock {
  id: string
  blockKey: string
  blockType: string
  config: Record<string, unknown>
  contentI18n: Record<string, unknown>
  sort: number
  isVisible: boolean
}

/** 发布版本冻结的页面快照 */
export interface SnapshotPage {
  id: string
  slug: string
  pageType: number
  titleI18n: CmsI18nText
  seoI18n: Record<string, unknown>
  sort: number
  blocks: SnapshotPageBlock[]
  updatedAt: string
}

/** 发布版本冻结的整站不可变快照 */
export interface PublishSnapshotPayload {
  site: {
    id: string
    code: string
    name: string
    locales: string[]
    defaultLocale: string
    urlLocaleMode?: CmsUrlLocaleMode
    siteConfig?: SiteExtendedConfig
    themeConfig: Record<string, unknown>
    contactConfig: Record<string, unknown>
    navigationI18n: Record<string, unknown>
    seoDefaultsI18n: Record<string, unknown>
    defaultCollectionId: string | null
  }
  primaryHost: string
  aliasHosts: string[]
  pages: SnapshotPage[]
  generatedAt: string
}
