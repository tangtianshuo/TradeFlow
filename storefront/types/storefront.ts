/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: TradeFlow Storefront 公开解析、页面区块、商品目录、归因与询盘类型契约定义
 */

export type StorefrontLocale = 'en' | 'zh-CN'

export type StorefrontUrlLocaleMode = 'prefix' | 'query'

export type I18nMap<T = string> = Record<string, T>

export interface ApiEnvelope<T = unknown> {
  code: number
  message?: string
  data?: T
}

export interface NavItem {
  label?: string
  labelI18n?: I18nMap
  href: string
  external?: boolean
}

export interface StorefrontNavigation {
  header?: NavItem[]
  footer?: NavItem[]
}

export interface StorefrontThemeConfig {
  logoUrl?: string
  faviconUrl?: string
  primaryColor?: string
  accentColor?: string
  fontFamily?: string
  [key: string]: unknown
}

export interface StorefrontSocialLink {
  label: string
  url: string
}

export interface StorefrontContactConfig {
  whatsapp?: string
  whatsappUrl?: string
  email?: string
  phone?: string
  address?: string
  socialLinks?: StorefrontSocialLink[]
  [key: string]: unknown
}

export interface StorefrontSeoDefaults {
  titleSuffix?: string
  defaultDescription?: string
  analyticsId?: string
}

export interface StorefrontHeroSlideConfig {
  enabled: boolean
  imageUrl: string | null
  imageFilename?: string | null
  imageWidth?: number | null
  imageHeight?: number | null
  imageAltI18n?: I18nMap
  categorySlug?: string | null
  categoryNameI18n?: I18nMap
  titleI18n: I18nMap
  descriptionI18n: I18nMap
}

export interface StorefrontSiteExtendedConfig {
  publicBrandNameI18n?: I18nMap
  organizationNameI18n?: I18nMap
  whatsapp?: string
  whatsappRegion?: string
  trustedDomains?: string[]
  autoReceipt?: boolean
  headlineI18n?: I18nMap
  introI18n?: I18nMap
  aboutI18n?: I18nMap
  contactI18n?: I18nMap
  privacyI18n?: I18nMap
  termsI18n?: I18nMap
  heroSlides?: StorefrontHeroSlideConfig[]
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

export interface StorefrontSiteInfo {
  id: string
  code: string
  name: string
  primaryHost?: string
  locales: string[]
  defaultLocale: string
  urlLocaleMode?: StorefrontUrlLocaleMode
  siteConfig?: StorefrontSiteExtendedConfig
  themeConfig?: StorefrontThemeConfig
  contactConfig?: StorefrontContactConfig
  extendedConfig?: StorefrontSiteExtendedConfig
  navigationI18n?: Record<string, StorefrontNavigation>
  seoDefaultsI18n?: Record<string, StorefrontSeoDefaults>
}

export type ResolveStatus = 'OK' | 'REDIRECT' | 'NOT_FOUND'

export interface StorefrontResolveResponse {
  status: ResolveStatus
  primaryHost?: string
  redirectToPrimaryUrl?: string | null
  isPreview?: boolean
  releaseVersion?: number | null
  locales?: string[]
  defaultLocale?: string
  site?: StorefrontSiteInfo | null
  navigation?: StorefrontNavigation | Record<string, StorefrontNavigation>
}

export interface HreflangLink {
  locale?: string
  url?: string
  hreflang?: string
  href?: string
}

export interface StorefrontSeoMeta {
  title?: string
  description?: string
  keywords?: string
  ogImage?: string
  canonical?: string
  hreflang?: HreflangLink[]
  robots?: string
}

export type BlockType =
  | 'HERO'
  | 'PRODUCT_GRID'
  | 'FEATURE_LIST'
  | 'FAQ'
  | 'INQUIRY_FORM'
  | 'RICH_TEXT'

export interface StorefrontPageBlock {
  id?: string
  blockKey: string
  blockType: BlockType | string
  config?: Record<string, unknown>
  content?: Record<string, unknown>
  contentI18n?: Record<string, Record<string, unknown>>
  sort?: number
  isVisible?: boolean
}

export interface StorefrontPageInfo {
  id?: string
  slug: string
  pageType?: number
  title?: string
  titleI18n?: I18nMap
  seo?: StorefrontSeoMeta
  seoI18n?: Record<string, StorefrontSeoMeta>
}

/** 页面详情响应：与后端 /api/public/storefront/pages 平铺返回结构对齐（无 page 嵌套层） */
export interface StorefrontPageResponse {
  siteId: string
  locale: string
  defaultLocale: string
  slug: string
  pageType?: number
  title?: string
  titleI18n?: I18nMap
  seoI18n?: Record<string, StorefrontSeoMeta>
  blocks: StorefrontPageBlock[]
  canonical?: string
  hreflang?: HreflangLink[]
  isPreview?: boolean
  products?: StorefrontProductSummary[]
}

export interface StorefrontSkuSpec {
  label: string
  value: string
}

export interface StorefrontSku {
  id: string
  skuCode: string
  nameI18n?: I18nMap
  unit?: string
  moq?: number
  referencePrice?: string | null
  currency?: string
  images?: string[]
  specs?: Record<string, unknown> | StorefrontSkuSpec[]
}

export interface StorefrontProductGalleryItem {
  url: string
  altI18n?: I18nMap
  legacyPublicPath?: string | null
}

export interface StorefrontProductDocumentItem {
  url: string
  altI18n?: I18nMap
  locale?: string | null
  version?: string | null
  legacyPublicPath?: string | null
}

export interface StorefrontProductExternalLink {
  platform: string
  kind: string
  url: string
  skuId: string | null
}

export interface StorefrontProductFaqItem {
  question: I18nMap
  answer: I18nMap
}

export interface StorefrontProductParameter {
  name: I18nMap
  value: I18nMap
  unit?: string
}

export interface StorefrontCategory {
  id: string
  parentId?: string | null
  slug: string
  nameI18n: I18nMap
  descriptionI18n?: I18nMap
  imageUrl?: string | null
  seoI18n?: Record<string, StorefrontSeoMeta>
  buyingGuideI18n?: I18nMap
  comparisonParametersI18n?: I18nMap
  sort?: number
}

export interface StorefrontProductSummary {
  /** 站点商品 ID，仅用于站内展示。 */
  id: string
  productId: string
  siteSlug: string
  spuCode: string
  titleI18n: I18nMap
  summaryI18n?: I18nMap
  descriptionI18n?: I18nMap
  seoI18n?: Record<string, StorefrontSeoMeta> | null
  brandName?: string | null
  model?: string | null
  manufacturerModel?: string | null
  material?: string | null
  applications?: string[]
  coverImageKey?: string | null
  coverImageUrl?: string | null
  categoryIds?: string[]
  gallery?: StorefrontProductGalleryItem[]
  documents?: StorefrontProductDocumentItem[]
  publicLocales?: string[]
  faqI18n?: StorefrontProductFaqItem[]
  homePromoted?: boolean
  whatsappOverride?: string | null
  whatsappOverrideRegion?: string | null
  externalLinks?: StorefrontProductExternalLink[]
  parameters?: StorefrontProductParameter[]
  featuresI18n?: I18nMap[]
  sort?: number
  skus: StorefrontSku[]
}

export interface StorefrontProductListResponse {
  list: StorefrontProductSummary[]
  total: number
}

export interface StorefrontProductDetailResponse extends StorefrontProductSummary {
  canonical?: string
  hreflang?: HreflangLink[]
}

export interface TouchSnapshot {
  gclid?: string
  fbclid?: string
  ttclid?: string
  li_fat_id?: string
  msclkid?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_content?: string
  utm_term?: string
  tf_cid?: string
  first_landing_url?: string
  landing_url?: string
  referrer?: string
  captured_at: number
}

export interface AttributionState {
  firstTouch: TouchSnapshot | null
  submitTouch: TouchSnapshot | null
}

export interface InquiryCartItem {
  productId: string
  skuId: string
  skuCode: string
  productName: string
  specSummary?: string
  quantity: number
  unit: string
  customRequirement?: string
}

export interface PublicInquiryPayload {
  siteId: string
  submissionKey: string
  locale: StorefrontLocale
  fullName: string
  companyName?: string
  email?: string
  phone?: string
  countryCode?: string
  messageBody?: string
  items: Array<{
    productId?: string
    skuId?: string
    skuCode?: string
    productName?: string
    quantity: number
    unit?: string
    customRequirement?: string
  }>
  firstTouch: TouchSnapshot | null
  submitTouch: TouchSnapshot | null
}

export interface PublicInquiryResult {
  inquiryNo: string
  id?: string
}
