/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（mail）共享常量：健康状态、路由类型、方向与性质、投递状态、群发抑制与 Outbox 任务类型
 */

/** 物理邮箱健康状态：0=待检，1=正常，2=凭据错，3=限额或超时 */
export const MAIL_HEALTH_STATUS = {
  PENDING: 0,
  HEALTHY: 1,
  CREDENTIAL_ERROR: 2,
  RATE_OR_TIMEOUT: 3,
} as const

export type MailHealthStatus = (typeof MAIL_HEALTH_STATUS)[keyof typeof MAIL_HEALTH_STATUS]

/** 收件路由类型：1=独立主箱，2=共箱别名 */
export const MAIL_ROUTE_TYPE = {
  DEDICATED: 1,
  SHARED_ALIAS: 2,
} as const

export type MailRouteType = (typeof MAIL_ROUTE_TYPE)[keyof typeof MAIL_ROUTE_TYPE]

/** 邮件方向：1=入站，2=CRM 出站，3=外部客户端 Sent 归档 */
export const MAIL_DIRECTION = {
  INBOUND: 1,
  CRM_OUTBOUND: 2,
  CLIENT_SENT_ARCHIVE: 3,
} as const

export type MailDirection = (typeof MAIL_DIRECTION)[keyof typeof MAIL_DIRECTION]

/** 邮件性质：0=正常业务，1=自动回复，2=NDR 退信，3=自发回流 */
export const MAIL_MESSAGE_KIND = {
  BUSINESS: 0,
  AUTO_REPLY: 1,
  NDR_BOUNCE: 2,
  SELF_LOOP: 3,
} as const

export type MailMessageKind = (typeof MAIL_MESSAGE_KIND)[keyof typeof MAIL_MESSAGE_KIND]

/** 投递状态：0=已入站/草稿，1=排队中，2=SMTP 已接受，3=已退信，4=失败，5=UNKNOWN，6=已取消 */
export const MAIL_DELIVERY_STATUS = {
  RECEIVED_OR_DRAFT: 0,
  QUEUED: 1,
  SMTP_ACCEPTED: 2,
  BOUNCED: 3,
  FAILED: 4,
  UNKNOWN: 5,
  CANCELLED: 6,
} as const

export type MailDeliveryStatus
  = (typeof MAIL_DELIVERY_STATUS)[keyof typeof MAIL_DELIVERY_STATUS]

/** 待归站歧义队列状态：0=待认领，1=已归站转 CRM，2=已忽略 */
export const MAIL_UNASSIGNED_STATUS = {
  PENDING: 0,
  RESOLVED_TO_CRM: 1,
  IGNORED: 2,
} as const

export type MailUnassignedStatus
  = (typeof MAIL_UNASSIGNED_STATUS)[keyof typeof MAIL_UNASSIGNED_STATUS]

/** 待归站队列类型：1=入站待归站，2=客户端 Sent 待确认（ADR-06 人工确认清单） */
export const MAIL_UNASSIGNED_QUEUE_TYPE = {
  UNASSIGNED_INBOUND: 1,
  CLIENT_SENT_CONFIRM: 2,
} as const

export type MailUnassignedQueueType
  = (typeof MAIL_UNASSIGNED_QUEUE_TYPE)[keyof typeof MAIL_UNASSIGNED_QUEUE_TYPE]

/** 邮件附件扫描状态：0=待扫描，1=安全，2=隔离 */
export const MAIL_ATTACHMENT_SCAN_STATUS = {
  PENDING: 0,
  SAFE: 1,
  QUARANTINED: 2,
} as const

export type MailAttachmentScanStatus
  = (typeof MAIL_ATTACHMENT_SCAN_STATUS)[keyof typeof MAIL_ATTACHMENT_SCAN_STATUS]

/** 群发抑制原因类型：1=用户退订，2=硬退信，3=垃圾投诉，4=明确拒绝 */
export const MAIL_SUPPRESSION_REASON = {
  UNSUBSCRIBE: 1,
  HARD_BOUNCE: 2,
  SPAM_COMPLAINT: 3,
  EXPLICIT_REJECT: 4,
} as const

export type MailSuppressionReason
  = (typeof MAIL_SUPPRESSION_REASON)[keyof typeof MAIL_SUPPRESSION_REASON]

/** 群发批次状态：0=排队中，1=投递中，2=已完成，3=已取消 */
export const MAIL_CAMPAIGN_STATUS = {
  QUEUED: 0,
  SENDING: 1,
  COMPLETED: 2,
  CANCELLED: 3,
} as const

export type MailCampaignStatus = (typeof MAIL_CAMPAIGN_STATUS)[keyof typeof MAIL_CAMPAIGN_STATUS]

/** 群发收件人状态：0=待发，1=已交 ESP，2=已送达，3=硬退信，4=退订，5=抑制跳过，6=已取消 */
export const MAIL_CAMPAIGN_RECIPIENT_STATUS = {
  PENDING: 0,
  SENT_TO_ESP: 1,
  DELIVERED: 2,
  HARD_BOUNCED: 3,
  UNSUBSCRIBED: 4,
  SKIPPED_SUPPRESSED: 5,
  CANCELLED: 6,
} as const

export type MailCampaignRecipientStatus
  = (typeof MAIL_CAMPAIGN_RECIPIENT_STATUS)[keyof typeof MAIL_CAMPAIGN_RECIPIENT_STATUS]

/** ESP Webhook 事件类型（统一大写归一） */
export const MAIL_ESP_EVENT_TYPES = {
  PROCESSED: 'PROCESSED',
  DELIVERED: 'DELIVERED',
  BOUNCE: 'BOUNCE',
  HARD_BOUNCE: 'HARD_BOUNCE',
  SOFT_BOUNCE: 'SOFT_BOUNCE',
  SPAM_COMPLAINT: 'SPAM_COMPLAINT',
  UNSUBSCRIBE: 'UNSUBSCRIBE',
  OPENED: 'OPENED',
  CLICKED: 'CLICKED',
} as const

/** IMAP 同步文件夹常量 */
export const MAIL_IMAP_INBOX_FOLDER = 'INBOX'
export const MAIL_IMAP_SENT_FOLDER = 'Sent'

/** 私有存储路径前缀：邮件附件 */
export const MAIL_ATTACHMENTS_PREFIX = 'private/mail/attachments'

/** Outbox 任务类型（task_type 契约见设计文档 §7） */
export const MAIL_OUTBOX_TASKS = {
  /** 拉取 INBOX 与 Sent，过滤环路与垃圾邮件，入库后推进游标 */
  IMAP_SYNC: 'mail.imap.sync',
  /** 品牌一对一发信，发送前复核未取消且未抑制 */
  SMTP_SEND: 'mail.smtp.send',
  /** 授权群发逐收件人投递，发送前复核未取消与抑制名单 */
  ESP_BATCH_SEND: 'mail.esp.batch_send',
  /** 邮件转 CRM 受理失败后的异步重试（幂等键 mail:intake:{messageId}） */
  INTAKE_RETRY: 'mail.inbound.intake_retry',
} as const

/** Webhook 签名时间窗（毫秒）：超出视为重放拒绝 */
export const MAIL_WEBHOOK_TIMESTAMP_TOLERANCE_MS = 10 * 60 * 1000

/** 群发批次单批收件人上限 */
export const MAIL_CAMPAIGN_MAX_RECIPIENTS = 5000
