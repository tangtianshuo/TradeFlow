/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（Mail）独立子域名 ESP 授权群发通道、群发批次与全局退订抑制名单接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface MailCampaignStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 群发批次状态：0=排队中，1=投递中，2=已完成，3=已取消 */
export const MAIL_CAMPAIGN_STATUS = {
  QUEUED: 0,
  SENDING: 1,
  COMPLETED: 2,
  CANCELLED: 3,
} as const

export type MailCampaignStatus =
  (typeof MAIL_CAMPAIGN_STATUS)[keyof typeof MAIL_CAMPAIGN_STATUS]

export const MAIL_CAMPAIGN_STATUS_OPTIONS: readonly {
  value: MailCampaignStatus
  label: string
}[] = [
  { value: MAIL_CAMPAIGN_STATUS.QUEUED, label: '排队中' },
  { value: MAIL_CAMPAIGN_STATUS.SENDING, label: '投递中' },
  { value: MAIL_CAMPAIGN_STATUS.COMPLETED, label: '已完成' },
  { value: MAIL_CAMPAIGN_STATUS.CANCELLED, label: '已取消' },
]

export function getCampaignSendStatusMeta(status: number | undefined): MailCampaignStatusMeta {
  switch (status) {
    case MAIL_CAMPAIGN_STATUS.QUEUED:
      return { label: '排队中', tagType: 'warning' }
    case MAIL_CAMPAIGN_STATUS.SENDING:
      return { label: '投递中', tagType: 'primary' }
    case MAIL_CAMPAIGN_STATUS.COMPLETED:
      return { label: '已完成', tagType: 'success' }
    case MAIL_CAMPAIGN_STATUS.CANCELLED:
      return { label: '已取消', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 抑制原因类型：1=用户退订，2=硬退信，3=垃圾投诉，4=明确拒绝 */
export const MAIL_SUPPRESSION_REASON = {
  UNSUBSCRIBE: 1,
  HARD_BOUNCE: 2,
  SPAM_COMPLAINT: 3,
  EXPLICIT_REJECT: 4,
} as const

export type MailSuppressionReason =
  (typeof MAIL_SUPPRESSION_REASON)[keyof typeof MAIL_SUPPRESSION_REASON]

export const MAIL_SUPPRESSION_REASON_OPTIONS: readonly {
  value: MailSuppressionReason
  label: string
}[] = [
  { value: MAIL_SUPPRESSION_REASON.UNSUBSCRIBE, label: '用户退订' },
  { value: MAIL_SUPPRESSION_REASON.HARD_BOUNCE, label: '硬退信' },
  { value: MAIL_SUPPRESSION_REASON.SPAM_COMPLAINT, label: '垃圾投诉' },
  { value: MAIL_SUPPRESSION_REASON.EXPLICIT_REJECT, label: '明确拒绝' },
]

export function getSuppressionReasonMeta(reasonType: number | undefined): MailCampaignStatusMeta {
  switch (reasonType) {
    case MAIL_SUPPRESSION_REASON.UNSUBSCRIBE:
      return { label: '用户退订', tagType: 'warning' }
    case MAIL_SUPPRESSION_REASON.HARD_BOUNCE:
      return { label: '硬退信', tagType: 'danger' }
    case MAIL_SUPPRESSION_REASON.SPAM_COMPLAINT:
      return { label: '垃圾投诉', tagType: 'danger' }
    case MAIL_SUPPRESSION_REASON.EXPLICIT_REJECT:
      return { label: '明确拒绝', tagType: 'info' }
    default:
      return { label: reasonType === undefined ? '-' : `未知(${reasonType})`, tagType: 'info' }
  }
}

/** 仅排队中的群发批次允许取消 */
export function canCancelMailCampaign(status: number): boolean {
  return status === MAIL_CAMPAIGN_STATUS.QUEUED
}

/** 校验独立发信子域名格式（须含子域段，禁止主域名裸域如 brand.com 直接群发） */
export function isValidEspSubdomain(domain: string): boolean {
  const trimmed = domain.trim().toLowerCase()
  if (!trimmed || trimmed.includes('://') || trimmed.includes('/')) {
    return false
  }
  const labels = trimmed.split('.').filter(Boolean)
  return labels.length >= 3
}

export interface MailEspChannelVO {
  id: string
  name: string
  providerCode: string
  sendingDomain: string
  fromEmail: string
  replyToEmail: string
  dailyLimit: number
  isEnabled: boolean
  hasApiKey?: boolean
  createTime?: number
}

export interface MailCampaignSendVO {
  id: string
  espChannelId: string
  espChannelName?: string
  sendingDomain?: string
  siteId: string
  siteName?: string
  subject: string
  templateHtml?: string
  filterCriteria: Record<string, unknown>
  status: MailCampaignStatus
  totalCount: number
  sentCount: number
  suppressedCount: number
  bouncedCount: number
  createTime: number
}

export interface MailCampaignSendPageParam extends Partial<PageParam> {
  siteId?: string
  status?: MailCampaignStatus
  keyword?: string
}

export interface MailCampaignCreateData {
  espChannelId: string
  siteId: string
  subject: string
  templateHtml: string
  recipientEmails?: string[]
  filterCriteria?: Record<string, unknown>
}

export interface MailSuppressionVO {
  id: string
  email: string
  reasonType: MailSuppressionReason
  sourceDetail: string | null
  suppressedAt: number
  createTime: number
}

export interface MailSuppressionPageParam extends Partial<PageParam> {
  keyword?: string
  reasonType?: MailSuppressionReason
}

export interface MailSuppressionCreateData {
  email: string
  reasonType: MailSuppressionReason
  sourceDetail?: string
}

/** 查询可用的独立子域名 ESP 通道列表 */
export async function getEspChannelsApi(): Promise<MailEspChannelVO[]> {
  const { data } = await http.get<MailEspChannelVO[]>('/mail/esp-channels')
  return data!
}

/** 分页查询授权群发批次 */
export async function getMailCampaignPageApi(
  params: MailCampaignSendPageParam,
): Promise<PageResult<MailCampaignSendVO>> {
  const { data } = await http.get<PageResult<MailCampaignSendVO>>('/mail/campaigns', { params })
  return data
}

/** 创建授权群发批次 */
export async function createMailCampaignApi(
  payload: MailCampaignCreateData,
): Promise<MailCampaignSendVO> {
  const { data } = await http.post<MailCampaignSendVO>('/mail/campaigns', payload)
  return data!
}

/** 取消排队中的群发批次 */
export async function cancelMailCampaignApi(id: string): Promise<void> {
  await http.post<null>(`/mail/campaigns/${id}/cancel`)
}

/** 分页查询全局退订与退信抑制名单 */
export async function getMailSuppressionPageApi(
  params: MailSuppressionPageParam,
): Promise<PageResult<MailSuppressionVO>> {
  const { data } = await http.get<PageResult<MailSuppressionVO>>('/mail/suppressions', { params })
  return data
}

/** 新增邮箱至抑制名单 */
export async function createMailSuppressionApi(
  payload: MailSuppressionCreateData,
): Promise<MailSuppressionVO> {
  const { data } = await http.post<MailSuppressionVO>('/mail/suppressions', payload)
  return data!
}

/** 从抑制名单移除 */
export async function deleteMailSuppressionApi(id: string): Promise<void> {
  await http.delete<null>(`/mail/suppressions/${id}`)
}
