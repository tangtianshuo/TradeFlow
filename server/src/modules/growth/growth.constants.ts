/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）共享常量、状态枚举、白名单参数与 Outbox 任务类型定义
 */

/** 推广活动渠道类型 */
export const GROWTH_CAMPAIGN_CHANNELS = [
  'google_ads',
  'meta',
  'linkedin',
  'seo',
  'edm',
  'other',
] as const

export type GrowthCampaignChannel = (typeof GROWTH_CAMPAIGN_CHANNELS)[number]

/** 推广活动状态：0=草稿，1=进行中，2=已暂停，3=已结束 */
export const GROWTH_CAMPAIGN_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  PAUSED: 2,
  ENDED: 3,
} as const

export type GrowthCampaignStatus
  = (typeof GROWTH_CAMPAIGN_STATUS)[keyof typeof GROWTH_CAMPAIGN_STATUS]

/** 非表单引导入口类型 */
export const GROWTH_LEAD_CHANNEL_TYPES = ['whatsapp', 'mailto', 'wechat_qr'] as const

export type GrowthLeadChannelType = (typeof GROWTH_LEAD_CHANNEL_TYPES)[number]

/** 广告点击 ID 与 UTM 参数白名单 */
export const GROWTH_UTM_WHITELIST_KEYS = [
  'gclid',
  'fbclid',
  'ttclid',
  'li_fat_id',
  'msclkid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'tf_cid',
  'first_landing_url',
  'referrer',
] as const

export type GrowthUtmWhitelistKey = (typeof GROWTH_UTM_WHITELIST_KEYS)[number]

/** AI 提供商协议类型 */
export const GROWTH_AI_PROVIDER_TYPE = {
  OPENAI_COMPATIBLE: 'openai_compatible',
} as const

/** 通用启停状态 */
export const GROWTH_ENABLE_STATUS = {
  DISABLED: 0,
  ENABLED: 1,
} as const

/** AI 草稿类型：1=产品详情，2=SEO Meta，3=社媒推广包 */
export const GROWTH_AI_DRAFT_TYPE = {
  PRODUCT_DETAIL: 1,
  SEO_META: 2,
  SOCIAL_PACK: 3,
} as const

export type GrowthAiDraftType
  = (typeof GROWTH_AI_DRAFT_TYPE)[keyof typeof GROWTH_AI_DRAFT_TYPE]

/** AI 草稿来源类型：1=AI 生成，2=AI+人工修订，3=纯人工降级撰写 */
export const GROWTH_AI_SOURCE_TYPE = {
  AI_GENERATED: 1,
  AI_HUMAN_EDITED: 2,
  MANUAL_FALLBACK: 3,
} as const

export type GrowthAiSourceType
  = (typeof GROWTH_AI_SOURCE_TYPE)[keyof typeof GROWTH_AI_SOURCE_TYPE]

/** AI 草稿状态：0=排队中，1=AI已生成，2=AI失败待人工，3=人工已编辑，4=已采纳应用 */
export const GROWTH_AI_DRAFT_STATUS = {
  QUEUED: 0,
  GENERATED: 1,
  FAILED: 2,
  EDITED: 3,
  PUBLISHED: 4,
} as const

export type GrowthAiDraftStatus
  = (typeof GROWTH_AI_DRAFT_STATUS)[keyof typeof GROWTH_AI_DRAFT_STATUS]

/** AI 草稿采纳回写目标类型 */
export const GROWTH_AI_APPLY_TARGET_TYPES = [
  'pim_site_product',
  'cms_page_block',
] as const

export type GrowthAiApplyTargetType = (typeof GROWTH_AI_APPLY_TARGET_TYPES)[number]

/** GSC 授权类型：1=OAuth Refresh Token，2=Service Account JSON */
export const GROWTH_GSC_AUTH_TYPE = {
  OAUTH_REFRESH_TOKEN: 1,
  SERVICE_ACCOUNT_JSON: 2,
} as const

export type GrowthGscAuthType
  = (typeof GROWTH_GSC_AUTH_TYPE)[keyof typeof GROWTH_GSC_AUTH_TYPE]

/** GSC 连接同步状态：0=待同步，1=正常，2=授权/同步异常 */
export const GROWTH_GSC_SYNC_STATUS = {
  PENDING: 0,
  HEALTHY: 1,
  ERROR: 2,
} as const

export type GrowthGscSyncStatus
  = (typeof GROWTH_GSC_SYNC_STATUS)[keyof typeof GROWTH_GSC_SYNC_STATUS]

/** SEO 待办问题类型：1=高展现低CTR，2=排名下滑，3=索引异常 */
export const GROWTH_SEO_ISSUE_TYPE = {
  LOW_CTR: 1,
  RANK_DROP: 2,
  INDEX_ERROR: 3,
} as const

export type GrowthSeoIssueType
  = (typeof GROWTH_SEO_ISSUE_TYPE)[keyof typeof GROWTH_SEO_ISSUE_TYPE]

/** SEO 待办严重程度：1=高，2=中，3=低 */
export const GROWTH_SEO_SEVERITY = {
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
} as const

export type GrowthSeoSeverity
  = (typeof GROWTH_SEO_SEVERITY)[keyof typeof GROWTH_SEO_SEVERITY]

/** SEO 待办状态：0=待处理，1=处理中，2=已完成，3=已忽略 */
export const GROWTH_SEO_TODO_STATUS = {
  OPEN: 0,
  IN_PROGRESS: 1,
  DONE: 2,
  IGNORED: 3,
} as const

export type GrowthSeoTodoStatus
  = (typeof GROWTH_SEO_TODO_STATUS)[keyof typeof GROWTH_SEO_TODO_STATUS]

/** Outbox 异步任务类型常量 */
export const GROWTH_OUTBOX_TASKS = {
  AI_GENERATE: 'growth.ai.generate',
  PROSPECT_RUN: 'growth.prospect.run',
  GSC_SYNC: 'growth.gsc.sync',
  BOARD_SYNC: 'growth.board.sync',
} as const

/** GSC 异常检测阈值常量 */
export const GSC_LOW_CTR_LOOKBACK_DAYS = 14
export const GSC_LOW_CTR_MIN_IMPRESSIONS = 500
export const GSC_LOW_CTR_THRESHOLD = 0.015
export const GSC_RANK_DROP_WINDOW_DAYS = 7
export const GSC_RANK_DROP_DELTA_THRESHOLD = 5

/** AI 草稿结构化内容契约 */
export interface GrowthDraftContentPayload {
  title?: string
  summary?: string
  body?: string
  seo?: {
    title?: string
    description?: string
    keywords?: string
    slug?: string
    [key: string]: unknown
  }
  posts?: Record<string, unknown>[]
  [key: string]: unknown
}
