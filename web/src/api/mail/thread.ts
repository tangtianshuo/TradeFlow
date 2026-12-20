/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（Mail）业务邮件线程、CRM 品牌发信、UNKNOWN 核查与待归站认领接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface MailThreadStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 邮件方向：1=入站，2=CRM 出站，3=外部客户端 Sent 归档 */
export const MAIL_DIRECTION = {
  INBOUND: 1,
  CRM_OUTBOUND: 2,
  CLIENT_SENT_ARCHIVE: 3,
} as const

export function getMailDirectionMeta(direction: number | undefined): MailThreadStatusMeta {
  switch (direction) {
    case MAIL_DIRECTION.INBOUND:
      return { label: '买家来信', tagType: 'primary' }
    case MAIL_DIRECTION.CRM_OUTBOUND:
      return { label: 'CRM 品牌发信', tagType: 'success' }
    case MAIL_DIRECTION.CLIENT_SENT_ARCHIVE:
      return { label: '客户端 Sent 归档', tagType: 'info' }
    default:
      return { label: direction === undefined ? '-' : `未知(${direction})`, tagType: 'info' }
  }
}

/** 邮件性质：0=正常业务，1=自动回复，2=NDR 退信，3=自发回流 */
export const MAIL_MESSAGE_KIND = {
  BUSINESS: 0,
  AUTO_REPLY: 1,
  NDR_BOUNCE: 2,
  SELF_LOOP: 3,
} as const

export function getMailKindMeta(kind: number | undefined): MailThreadStatusMeta {
  switch (kind) {
    case MAIL_MESSAGE_KIND.BUSINESS:
      return { label: '正常业务', tagType: 'success' }
    case MAIL_MESSAGE_KIND.AUTO_REPLY:
      return { label: '自动回复', tagType: 'info' }
    case MAIL_MESSAGE_KIND.NDR_BOUNCE:
      return { label: 'NDR 退信', tagType: 'danger' }
    case MAIL_MESSAGE_KIND.SELF_LOOP:
      return { label: '自发回流', tagType: 'warning' }
    default:
      return { label: kind === undefined ? '-' : `未知(${kind})`, tagType: 'info' }
  }
}

/** 投递状态：0=已入站/草稿，1=排队中，2=SMTP_ACCEPTED，3=已退信，4=失败，5=UNKNOWN，6=已取消 */
export const MAIL_DELIVERY_STATUS = {
  RECEIVED_OR_DRAFT: 0,
  QUEUED: 1,
  SMTP_ACCEPTED: 2,
  BOUNCED: 3,
  FAILED: 4,
  UNKNOWN: 5,
  CANCELLED: 6,
} as const

export type MailDeliveryStatus =
  (typeof MAIL_DELIVERY_STATUS)[keyof typeof MAIL_DELIVERY_STATUS]

export const MAIL_DELIVERY_STATUS_OPTIONS: readonly {
  value: MailDeliveryStatus
  label: string
}[] = [
  { value: MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT, label: '已入站' },
  { value: MAIL_DELIVERY_STATUS.QUEUED, label: '排队中' },
  { value: MAIL_DELIVERY_STATUS.SMTP_ACCEPTED, label: 'SMTP_ACCEPTED' },
  { value: MAIL_DELIVERY_STATUS.BOUNCED, label: '已退信' },
  { value: MAIL_DELIVERY_STATUS.FAILED, label: '发送失败' },
  { value: MAIL_DELIVERY_STATUS.UNKNOWN, label: 'UNKNOWN 待核查' },
  { value: MAIL_DELIVERY_STATUS.CANCELLED, label: '已取消' },
]

export function getDeliveryStatusMeta(status: number | undefined): MailThreadStatusMeta {
  switch (status) {
    case MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT:
      return { label: '已入站', tagType: 'info' }
    case MAIL_DELIVERY_STATUS.QUEUED:
      return { label: '排队中', tagType: 'primary' }
    case MAIL_DELIVERY_STATUS.SMTP_ACCEPTED:
      return { label: 'SMTP_ACCEPTED', tagType: 'success' }
    case MAIL_DELIVERY_STATUS.BOUNCED:
      return { label: '已退信', tagType: 'danger' }
    case MAIL_DELIVERY_STATUS.FAILED:
      return { label: '发送失败', tagType: 'danger' }
    case MAIL_DELIVERY_STATUS.UNKNOWN:
      return { label: 'UNKNOWN 待核查', tagType: 'warning' }
    case MAIL_DELIVERY_STATUS.CANCELLED:
      return { label: '已取消', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 待归站歧义队列状态：0=待认领，1=已归站转CRM，2=已忽略 */
export const MAIL_UNASSIGNED_STATUS = {
  PENDING: 0,
  RESOLVED_TO_CRM: 1,
  IGNORED: 2,
} as const

export function getUnassignedStatusMeta(status: number | undefined): MailThreadStatusMeta {
  switch (status) {
    case MAIL_UNASSIGNED_STATUS.PENDING:
      return { label: '待认领', tagType: 'warning' }
    case MAIL_UNASSIGNED_STATUS.RESOLVED_TO_CRM:
      return { label: '已归站归档', tagType: 'success' }
    case MAIL_UNASSIGNED_STATUS.IGNORED:
      return { label: '已忽略', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 排队和失败重试中的出站邮件允许撤销 */
export function canCancelMailMessage(status: number): boolean {
  return status === MAIL_DELIVERY_STATUS.QUEUED || status === MAIL_DELIVERY_STATUS.FAILED
}

/** 仅 UNKNOWN 状态的邮件允许人工核查确认或重放 */
export function canResolveUnknownMail(status: number): boolean {
  return status === MAIL_DELIVERY_STATUS.UNKNOWN
}

/** 拼装私有邮件附件受控下载链接 */
export function buildMailAttachmentDownloadUrl(storageKey: string, filename?: string): string {
  const params = new URLSearchParams({ key: storageKey })
  if (filename?.trim()) {
    params.set('filename', filename.trim())
  }
  return `/api/system/storage/download?${params.toString()}`
}

export interface MailAttachmentVO {
  id: string
  messageId: string
  siteId: string | null
  fileName: string
  storageKey: string
  mimeType: string | null
  fileSize: number | null
  scanStatus: number
}

export interface MailMessageVO {
  id: string
  threadId: string
  mailboxId: string
  siteId: string | null
  rfcMessageId: string | null
  inReplyTo: string | null
  direction: number
  messageKind: number
  fromAddress: string
  toAddresses: string[]
  ccAddresses: string[]
  subject: string
  bodyText: string | null
  bodyHtmlSanitized: string | null
  routingEvidence: Record<string, unknown>
  deliveryStatus: MailDeliveryStatus
  sentOrReceivedAt: number
  attachments?: MailAttachmentVO[]
}

export interface MailThreadVO {
  id: string
  siteId: string
  siteName?: string | null
  accountId: string | null
  companyName?: string | null
  contactId: string | null
  contactName?: string | null
  opportunityId: string | null
  oppNo?: string | null
  ownerId: string | null
  ownerName?: string | null
  subject: string
  lastMessageAt: number
  messageCount: number
  latestDeliveryStatus?: MailDeliveryStatus
  hasUnknownDelivery?: boolean
  createTime: number
}

export interface MailThreadDetailVO extends MailThreadVO {
  messages: MailMessageVO[]
}

export interface MailThreadPageParam extends Partial<PageParam> {
  keyword?: string
  siteId?: string
  deliveryStatus?: MailDeliveryStatus
  opportunityId?: string
}

export interface MailSendMessageData {
  threadId?: string
  siteId: string
  senderIdentityId: string
  opportunityId?: string
  toAddresses: string[]
  ccAddresses?: string[]
  subject: string
  bodyHtml: string
  inReplyTo?: string
}

export interface MailResolveUnknownData {
  resolution: 'MARK_SENT' | 'REPLAY'
  note: string
}

export interface MailUnassignedVO {
  id: string
  messageId: string
  mailboxId: string
  mailboxEmail?: string
  queueType?: 'UNASSIGNED_INBOUND' | 'CLIENT_SENT_CONFIRM'
  fromAddress?: string
  toAddresses?: string[]
  subject?: string
  reason: string
  candidateSiteIds: string[]
  status: number
  resolvedSiteId: string | null
  resolvedBy: string | null
  resolvedAt: number | null
  receivedAt?: number
  createTime: number
}

export interface MailUnassignedPageParam extends Partial<PageParam> {
  status?: number
  mailboxId?: string
}

export interface MailUnassignedResolveData {
  action: 'ASSIGN_SITE' | 'ARCHIVE_SENT' | 'IGNORE'
  siteId?: string
  ownerId?: string
  note?: string
}

/** 分页查询业务邮件线程 */
export async function getMailThreadPageApi(
  params: MailThreadPageParam,
): Promise<PageResult<MailThreadVO>> {
  const { data } = await http.get<PageResult<MailThreadVO>>('/mail/threads', { params })
  return data
}

/** 获取邮件线程详情（含消息时间线与附件） */
export async function getMailThreadDetailApi(id: string): Promise<MailThreadDetailVO> {
  const { data } = await http.get<MailThreadDetailVO>(`/mail/threads/${id}`)
  return data!
}

/** CRM 品牌对客发信（入队 Outbox） */
export async function sendMailMessageApi(
  payload: MailSendMessageData,
): Promise<MailMessageVO> {
  const { data } = await http.post<MailMessageVO>('/mail/messages/send', payload)
  return data!
}

/** 在实际投递前撤销排队邮件 */
export async function cancelMailMessageApi(id: string): Promise<void> {
  await http.post<null>(`/mail/messages/${id}/cancel`)
}

/** 人工核查 UNKNOWN 投递状态（确认已发或重放） */
export async function resolveUnknownMailApi(
  id: string,
  payload: MailResolveUnknownData,
): Promise<void> {
  await http.post<null>(`/mail/messages/${id}/resolve-unknown`, payload)
}

/** 分页查询待归站与待确认 Client Sent 队列 */
export async function getUnassignedMailPageApi(
  params: MailUnassignedPageParam,
): Promise<PageResult<MailUnassignedVO>> {
  const { data } = await http.get<PageResult<MailUnassignedVO>>('/mail/unassigned', { params })
  return data
}

/** 人工确认归站、归档 Sent 或忽略 */
export async function resolveUnassignedMailApi(
  id: string,
  payload: MailUnassignedResolveData,
): Promise<void> {
  await http.post<null>(`/mail/unassigned/${id}/resolve`, payload)
}

/** 携带鉴权头下载邮件私有附件 */
export async function downloadMailAttachmentApi(
  storageKey: string,
  filename?: string,
): Promise<Blob> {
  const response = await http.get<Blob>('/system/storage/download', {
    params: {
      key: storageKey,
      ...(filename ? { filename } : {}),
    },
    responseType: 'blob',
  })
  return response.data
}
