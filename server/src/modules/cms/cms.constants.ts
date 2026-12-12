/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）共享常量、状态码枚举、快照结构与 Outbox 任务类型定义
 */

/** 多语言文本映射 */
export type CmsI18nText = Record<string, string>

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
