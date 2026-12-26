/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（crm）共享常量、状态枚举、存储前缀与 Outbox 任务类型定义
 */

/** 客户状态：0=停用，1=正常，2=已合并归档 */
export const CRM_ACCOUNT_STATUS = {
  DISABLED: 0,
  ACTIVE: 1,
  MERGED_ARCHIVED: 2,
} as const

export type CrmAccountStatus = (typeof CRM_ACCOUNT_STATUS)[keyof typeof CRM_ACCOUNT_STATUS]

/** 客户分层等级：0=未分级，1=A 级重点，2=B 级潜力，3=C 级常规，4=D 级观察/低意向 */
export const CRM_CUSTOMER_TIER = {
  UNRATED: 0,
  A: 1,
  B: 2,
  C: 3,
  D: 4,
} as const

export type CrmCustomerTier = (typeof CRM_CUSTOMER_TIER)[keyof typeof CRM_CUSTOMER_TIER]

/** 询盘 AI 预审分诊状态：0=未触发，1=分析中，2=已就绪，3=分析失败 */
export const CRM_AI_TRIAGE_STATUS = {
  IDLE: 0,
  RUNNING: 1,
  READY: 2,
  FAILED: 3,
} as const

export type CrmAiTriageStatus = (typeof CRM_AI_TRIAGE_STATUS)[keyof typeof CRM_AI_TRIAGE_STATUS]

/** 人工跟进记录渠道 */
export const CRM_FOLLOW_UP_CHANNEL = {
  WHATSAPP: 'WHATSAPP',
  PHONE: 'PHONE',
  EXTERNAL_MAIL: 'EXTERNAL_MAIL',
  MEETING: 'MEETING',
  NOTE: 'NOTE',
} as const

export type CrmFollowUpChannel = (typeof CRM_FOLLOW_UP_CHANNEL)[keyof typeof CRM_FOLLOW_UP_CHANNEL]

/** 联系人身份渠道类型：1=EMAIL，2=WHATSAPP，3=PHONE，4=SOCIAL */
export const CRM_IDENTITY_TYPE = {
  EMAIL: 1,
  WHATSAPP: 2,
  PHONE: 3,
  SOCIAL: 4,
} as const

export type CrmIdentityType = (typeof CRM_IDENTITY_TYPE)[keyof typeof CRM_IDENTITY_TYPE]

/** 询盘来源类型：1=独立站表单，2=站点邮箱，3=销售手工登记 */
export const CRM_INQUIRY_SOURCE = {
  FORM: 1,
  MAIL: 2,
  MANUAL: 3,
} as const

export type CrmInquirySource = (typeof CRM_INQUIRY_SOURCE)[keyof typeof CRM_INQUIRY_SOURCE]

/** 询盘分配状态：0=待分配，1=待接单，2=已接单，3=待裁决 */
export const CRM_ASSIGNMENT_STATUS = {
  UNASSIGNED: 0,
  PENDING_ACCEPT: 1,
  ACCEPTED: 2,
  DISPUTED: 3,
} as const

export type CrmAssignmentStatus
  = (typeof CRM_ASSIGNMENT_STATUS)[keyof typeof CRM_ASSIGNMENT_STATUS]

/** 询盘有效性状态：0=待判定，1=有效，2=无效，3=重复 */
export const CRM_VALIDITY_STATUS = {
  PENDING: 0,
  VALID: 1,
  INVALID: 2,
  DUPLICATE: 3,
} as const

export type CrmValidityStatus = (typeof CRM_VALIDITY_STATUS)[keyof typeof CRM_VALIDITY_STATUS]

/** 询盘附件扫描状态：0=待扫描，1=安全，2=隔离 */
export const CRM_ATTACHMENT_SCAN_STATUS = {
  PENDING: 0,
  SAFE: 1,
  QUARANTINED: 2,
} as const

export type CrmAttachmentScanStatus
  = (typeof CRM_ATTACHMENT_SCAN_STATUS)[keyof typeof CRM_ATTACHMENT_SCAN_STATUS]

/** 商机推进阶段：0=待确认，1=需求确认，2=已报价，3=谈判，4=成交，5=丢单 */
export const CRM_OPPORTUNITY_STAGE = {
  NEW: 0,
  QUALIFYING: 1,
  QUOTED: 2,
  NEGOTIATING: 3,
  WON: 4,
  LOST: 5,
} as const

export type CrmOpportunityStage
  = (typeof CRM_OPPORTUNITY_STAGE)[keyof typeof CRM_OPPORTUNITY_STAGE]

/** 匹配争议审核类型：1=共享邮箱/身份歧义，2=跨站撞单争议 */
export const CRM_MATCH_REVIEW_TYPE = {
  IDENTITY_AMBIGUITY: 1,
  CROSS_SITE_CONFLICT: 2,
} as const

export type CrmMatchReviewType
  = (typeof CRM_MATCH_REVIEW_TYPE)[keyof typeof CRM_MATCH_REVIEW_TYPE]

/** 匹配争议审核状态：0=待裁决，1=已归并，2=已建新 */
export const CRM_MATCH_REVIEW_STATUS = {
  PENDING: 0,
  MERGED: 1,
  CREATED_NEW: 2,
} as const

export type CrmMatchReviewStatus
  = (typeof CRM_MATCH_REVIEW_STATUS)[keyof typeof CRM_MATCH_REVIEW_STATUS]

/** 分单规则模式：1=指定人员，2=轮转分配，3=入公海 */
export const CRM_ROUTING_MODE = {
  ASSIGN_USER: 1,
  ROUND_ROBIN: 2,
  PUBLIC_POOL: 3,
} as const

export type CrmRoutingMode = (typeof CRM_ROUTING_MODE)[keyof typeof CRM_ROUTING_MODE]

/** 销售待办类型：1=待接单，2=待首复，3=跟进到期，4=售后任务，5=复购提醒 */
export const CRM_TODO_TYPE = {
  ACCEPT: 1,
  FIRST_REPLY: 2,
  FOLLOW_UP: 3,
  AFTER_SALES: 4,
  REPURCHASE: 5,
} as const

export type CrmTodoType = (typeof CRM_TODO_TYPE)[keyof typeof CRM_TODO_TYPE]

/** 销售待办状态：0=待处理，1=已完成，2=已取消 */
export const CRM_TODO_STATUS = {
  PENDING: 0,
  COMPLETED: 1,
  CANCELLED: 2,
} as const

export type CrmTodoStatus = (typeof CRM_TODO_STATUS)[keyof typeof CRM_TODO_STATUS]

/** 离职交接批次状态：0=处理中，1=成功，2=失败 */
export const CRM_HANDOVER_STATUS = {
  PROCESSING: 0,
  SUCCEEDED: 1,
  FAILED: 2,
} as const

/** 离职交接明细状态：1=成功，2=跳过，3=失败 */
export const CRM_HANDOVER_ITEM_STATUS = {
  SUCCEEDED: 1,
  SKIPPED: 2,
  FAILED: 3,
} as const

/** 售后任务类型：1=交付收货确认，2=定期使用回访 */
export const CRM_AFTER_SALES_TASK_TYPE = {
  DELIVERY_CONFIRM: 1,
  PERIODIC_CHECKIN: 2,
} as const

/** 售后任务状态：0=待回访，1=处理中，2=已完成关闭，3=无反馈暂搁 */
export const CRM_AFTER_SALES_TASK_STATUS = {
  PENDING: 0,
  IN_PROGRESS: 1,
  CLOSED: 2,
  DEFERRED: 3,
} as const

/** 售后问题类型：1=质量瑕疵，2=数量短少，3=物流破损延误，4=单证/操作疑问 */
export const CRM_AFTER_SALES_ISSUE_TYPE = {
  QUALITY_DEFECT: 1,
  SHORTAGE: 2,
  LOGISTICS_DAMAGE: 3,
  DOCUMENT_OR_USAGE: 4,
} as const

/** 售后问题状态：0=待处理，1=处理中，2=已解决，3=已关闭 */
export const CRM_AFTER_SALES_ISSUE_STATUS = {
  OPEN: 0,
  IN_PROGRESS: 1,
  RESOLVED: 2,
  CLOSED: 3,
} as const

/** 推荐规则触发类型：1=已购 SKU 配套配件，2=耗材补货周期，3=关联新品 */
export const CRM_RECOMMENDATION_TRIGGER = {
  ACCESSORY: 1,
  REPLENISHMENT_CYCLE: 2,
  RELATED_NEW_PRODUCT: 3,
} as const

/** 推荐任务状态 */
export const CRM_RECOMMENDATION_STATUS = {
  CANDIDATE: 0,
  QUEUED: 1,
  SENT: 2,
  REPLIED: 3,
  DEFERRED: 4,
  REJECTED: 5,
  SKIPPED_SUPPRESSED: 6,
  CANCELLED: 7,
  CONVERTED: 8,
} as const

/** 联系人营销抑制类型：1=明确拒绝推荐，2=频次冷静期 */
export const CRM_CONTACT_SUPPRESSION_TYPE = {
  REJECTED: 1,
  COOLDOWN: 2,
} as const

/** 复购归因口径：1=推荐直接促成，2=有推荐历史同期自然复购，3=纯自然复购 */
export const CRM_REPURCHASE_ATTRIBUTION_KIND = {
  DIRECT_RECOMMENDATION: 1,
  ORGANIC_WITH_REC_HISTORY: 2,
  PURE_ORGANIC: 3,
} as const

/** 整单交付售后任务哨兵批次 ID（保证标准 TypeORM 唯一索引在无拆分批次时依然幂等） */
export const CRM_WHOLE_ORDER_BATCH_ID = '00000000-0000-0000-0000-000000000000'

/** 私有存储路径前缀 */
export const CRM_INQUIRY_ATTACHMENTS_PREFIX = 'private/crm/inquiries'
export const CRM_AFTER_SALES_EVIDENCE_PREFIX = 'private/crm/after-sales'

/** Outbox 任务类型 */
export const CRM_OUTBOX_TASKS = {
  ATTACHMENT_SCAN: 'crm.attachment.scan',
  SLA_CHECK: 'crm.sla.check',
  ORDER_DELIVERY_CONFIRMED: 'order.delivery.confirmed',
  RECOMMENDATION_DISPATCH: 'crm.recommendation.dispatch',
  RECOMMENDATION_SCAN_DUE: 'crm.recommendation.scan_due',
} as const

/** 默认联系人营销触达频次上限（14 天内最多 2 封推荐邮件） */
export const CRM_REC_FREQUENCY_WINDOW_DAYS = 14
export const CRM_REC_FREQUENCY_MAX_COUNT = 2
export const CRM_REC_ATTRIBUTION_WINDOW_DAYS = 90

/** 单附件最大体积：10 MB */
export const CRM_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

/** 公开表单单附件大小上限：5 MiB */
export const CRM_ATTACHMENT_SINGLE_MAX_BYTES = 5 * 1024 * 1024

/** 公开表单单次提交原始附件合计上限：6.5 MiB（Base64 后兼容边缘 10m / 主服 15mb 限制） */
export const CRM_ATTACHMENT_TOTAL_MAX_BYTES = 6_815_744

/** 常见免费/公共邮箱域名（不作为企业唯一域名归并依据） */
export const PUBLIC_EMAIL_DOMAINS = new Set<string>([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'qq.com',
  '163.com',
  '126.com',
  'sina.com',
  'foxmail.com',
  'yandex.com',
  'mail.ru',
])

/** 常见企业共享采购/公共邮箱前缀（触发身份歧义人工核对） */
export const SHARED_MAILBOX_PREFIXES = new Set<string>([
  'info',
  'sales',
  'purchasing',
  'purchase',
  'procurement',
  'contact',
  'support',
  'admin',
  'hello',
  'inquiry',
  'inquiries',
  'enquiries',
  'office',
  'service',
  'noreply',
])

export interface WorkShiftWindow {
  start: string
  end: string
}

export interface WorkCalendarConfig {
  timezone: string
  workDays: number[]
  workShifts: WorkShiftWindow[]
  holidays: string[]
}

export interface RecommendedSkuSnapshot {
  skuId: string
  skuCode?: string
  productId?: string
  productName?: string
  unit?: string
  note?: string
}

export interface AfterSalesSkuSummaryItem {
  skuId: string
  skuCode?: string
  productName?: string
  quantity: number
  unit?: string
}

export interface CrmInquiryCustomizationMeta {
  customizationType?: 'oem' | 'odm' | 'undecided'
  estimatedQuantity?: number
  targetMarket?: string
  customNotes?: string
}

export interface CrmAiTriageSnapshot {
  analyzedAt: string
  spamRisk: 'LOW' | 'MEDIUM' | 'HIGH'
  intentScore: number
  suggestedValidity: number
  validityReason: string
  suggestedTier: number
  suggestedTags: string[]
  suggestedIndustry?: string
  buyerProfileSummary: string
  keyQuestions?: string[]
  draftReplySubject: string
  draftReplyBodyHtml: string
  draftQuoteId?: string
  draftQuoteGroupNo?: string
}

export interface CrmAutoReceiptLocaleTemplate {
  subject: string
  bodyHtml: string
}

export type CrmAutoReceiptTemplateI18n = Record<string, CrmAutoReceiptLocaleTemplate>
