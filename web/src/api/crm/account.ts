/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（CRM）客户公司主档、联系人身份、多项目商机、丢单重开与合并接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface CrmAccountStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 客户状态：0=停用，1=正常，2=已合并归档 */
export const CRM_ACCOUNT_STATUS = {
  DISABLED: 0,
  ACTIVE: 1,
  MERGED: 2,
} as const

export type CrmAccountStatus = (typeof CRM_ACCOUNT_STATUS)[keyof typeof CRM_ACCOUNT_STATUS]

export const CRM_ACCOUNT_STATUS_OPTIONS: readonly { value: CrmAccountStatus, label: string }[] = [
  { value: CRM_ACCOUNT_STATUS.ACTIVE, label: '正常' },
  { value: CRM_ACCOUNT_STATUS.MERGED, label: '已合并归档' },
  { value: CRM_ACCOUNT_STATUS.DISABLED, label: '已停用' },
]

export function getAccountStatusMeta(status: number | undefined): CrmAccountStatusMeta {
  switch (status) {
    case CRM_ACCOUNT_STATUS.ACTIVE:
      return { label: '正常', tagType: 'success' }
    case CRM_ACCOUNT_STATUS.MERGED:
      return { label: '已合并归档', tagType: 'info' }
    case CRM_ACCOUNT_STATUS.DISABLED:
      return { label: '已停用', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 商机阶段：0=待确认，1=需求确认，2=已报价，3=谈判中，4=成交，5=丢单 */
export const CRM_OPPORTUNITY_STAGE = {
  NEW: 0,
  QUALIFYING: 1,
  QUOTED: 2,
  NEGOTIATING: 3,
  WON: 4,
  LOST: 5,
} as const

export type CrmOpportunityStage =
  (typeof CRM_OPPORTUNITY_STAGE)[keyof typeof CRM_OPPORTUNITY_STAGE]

export const CRM_OPPORTUNITY_STAGE_OPTIONS: readonly {
  value: CrmOpportunityStage
  label: string
}[] = [
  { value: CRM_OPPORTUNITY_STAGE.NEW, label: '待确认' },
  { value: CRM_OPPORTUNITY_STAGE.QUALIFYING, label: '需求确认' },
  { value: CRM_OPPORTUNITY_STAGE.QUOTED, label: '已报价' },
  { value: CRM_OPPORTUNITY_STAGE.NEGOTIATING, label: '谈判中' },
  { value: CRM_OPPORTUNITY_STAGE.WON, label: '成交' },
  { value: CRM_OPPORTUNITY_STAGE.LOST, label: '丢单' },
]

export function getOpportunityStageMeta(stage: number | undefined): CrmAccountStatusMeta {
  switch (stage) {
    case CRM_OPPORTUNITY_STAGE.NEW:
      return { label: '待确认', tagType: 'info' }
    case CRM_OPPORTUNITY_STAGE.QUALIFYING:
      return { label: '需求确认', tagType: 'primary' }
    case CRM_OPPORTUNITY_STAGE.QUOTED:
      return { label: '已报价', tagType: 'warning' }
    case CRM_OPPORTUNITY_STAGE.NEGOTIATING:
      return { label: '谈判中', tagType: 'warning' }
    case CRM_OPPORTUNITY_STAGE.WON:
      return { label: '成交', tagType: 'success' }
    case CRM_OPPORTUNITY_STAGE.LOST:
      return { label: '丢单', tagType: 'danger' }
    default:
      return { label: stage === undefined ? '-' : `未知(${stage})`, tagType: 'info' }
  }
}

/** 仅丢单商机允许主管重开 */
export function canReopenOpportunity(stage: number): boolean {
  return stage === CRM_OPPORTUNITY_STAGE.LOST
}

/** 客户分层等级：0=未分级，1=A 级重点，2=B 级潜力，3=C 级常规，4=D 级观察 */
export const CRM_CUSTOMER_TIER = {
  UNRATED: 0,
  A: 1,
  B: 2,
  C: 3,
  D: 4,
} as const

export type CrmCustomerTier = (typeof CRM_CUSTOMER_TIER)[keyof typeof CRM_CUSTOMER_TIER]

export const CRM_CUSTOMER_TIER_OPTIONS: readonly { value: CrmCustomerTier, label: string }[] = [
  { value: CRM_CUSTOMER_TIER.UNRATED, label: '未分级' },
  { value: CRM_CUSTOMER_TIER.A, label: 'A 级重点' },
  { value: CRM_CUSTOMER_TIER.B, label: 'B 级潜力' },
  { value: CRM_CUSTOMER_TIER.C, label: 'C 级常规' },
  { value: CRM_CUSTOMER_TIER.D, label: 'D 级观察' },
]

export function getCustomerTierMeta(tier: number | undefined): CrmAccountStatusMeta {
  switch (tier) {
    case CRM_CUSTOMER_TIER.A:
      return { label: 'A 级重点', tagType: 'danger' }
    case CRM_CUSTOMER_TIER.B:
      return { label: 'B 级潜力', tagType: 'warning' }
    case CRM_CUSTOMER_TIER.C:
      return { label: 'C 级常规', tagType: 'primary' }
    case CRM_CUSTOMER_TIER.D:
      return { label: 'D 级观察', tagType: 'info' }
    default:
      return { label: '未分级', tagType: 'info' }
  }
}

/** 人工跟进记录渠道 */
export const CRM_FOLLOW_UP_CHANNEL = {
  WHATSAPP: 'WHATSAPP',
  PHONE: 'PHONE',
  EXTERNAL_MAIL: 'EXTERNAL_MAIL',
  MEETING: 'MEETING',
  NOTE: 'NOTE',
} as const

export type CrmFollowUpChannel = (typeof CRM_FOLLOW_UP_CHANNEL)[keyof typeof CRM_FOLLOW_UP_CHANNEL]

export const CRM_FOLLOW_UP_CHANNEL_OPTIONS: readonly {
  value: CrmFollowUpChannel
  label: string
}[] = [
  { value: CRM_FOLLOW_UP_CHANNEL.WHATSAPP, label: 'WhatsApp 沟通' },
  { value: CRM_FOLLOW_UP_CHANNEL.PHONE, label: '电话沟通' },
  { value: CRM_FOLLOW_UP_CHANNEL.EXTERNAL_MAIL, label: '邮件外部沟通' },
  { value: CRM_FOLLOW_UP_CHANNEL.MEETING, label: '线下/视频会面' },
  { value: CRM_FOLLOW_UP_CHANNEL.NOTE, label: '内部跟进备注' },
]

/** 渠道身份类型：1=EMAIL，2=WHATSAPP，3=PHONE，4=SOCIAL */
export const CRM_IDENTITY_TYPE = {
  EMAIL: 1,
  WHATSAPP: 2,
  PHONE: 3,
  SOCIAL: 4,
} as const

export function getIdentityTypeLabel(identityType: number | undefined): string {
  switch (identityType) {
    case CRM_IDENTITY_TYPE.EMAIL:
      return '邮箱'
    case CRM_IDENTITY_TYPE.WHATSAPP:
      return 'WhatsApp'
    case CRM_IDENTITY_TYPE.PHONE:
      return '电话'
    case CRM_IDENTITY_TYPE.SOCIAL:
      return '社交账号'
    default:
      return '-'
  }
}

export interface CrmContactIdentityVO {
  id: string
  contactId: string
  identityType: number
  identityValue: string
  isSharedMailbox: boolean
  verified: boolean
}

export interface CrmContactVO {
  id: string
  accountId: string | null
  fullName: string
  jobTitle: string | null
  primaryEmail: string | null
  phone: string | null
  whatsapp?: string | null
  locale: string | null
  ownerId: string | null
  isPrimary: boolean
  identities?: CrmContactIdentityVO[]
}

export interface CrmActivityLogVO {
  id: string
  accountId: string | null
  opportunityId: string | null
  inquiryId: string | null
  actorId: string | null
  actorName?: string | null
  activityType: string
  summary: string
  metadata: Record<string, unknown>
  occurredAt: number
}

export interface CrmOpportunityVO {
  id: string
  oppNo: string
  title: string
  accountId: string | null
  companyName?: string | null
  primaryContactId: string | null
  primaryContactName?: string | null
  originSiteId: string
  originSiteName?: string | null
  ownerId: string | null
  ownerName?: string | null
  stage: CrmOpportunityStage
  estimatedAmount: number | string | null
  currency: string
  nextStep: string | null
  nextFollowAt: number | null
  firstResponseAt: number | null
  firstResponseDurationSec: number | null
  lostReason: string | null
  originOrderId: string | null
  originRecommendationId: string | null
  createTime: number
}

export interface CrmAccountVO {
  id: string
  accountNo: string
  companyName: string
  countryCode: string | null
  emailDomain: string | null
  website: string | null
  ownerId: string | null
  ownerName?: string | null
  primarySiteId: string | null
  primarySiteName?: string | null
  status: CrmAccountStatus
  mergedIntoId: string | null
  customerTier?: number
  tags?: string[]
  industry?: string | null
  aiProfileSummary?: string | null
  contactsCount?: number
  openOpportunityCount?: number
  createTime: number
}

export interface CrmAccountDetailVO extends CrmAccountVO {
  contacts: CrmContactVO[]
  opportunities: CrmOpportunityVO[]
  activities: CrmActivityLogVO[]
}

export interface CrmAccountPageParam extends Partial<PageParam> {
  keyword?: string
  countryCode?: string
  ownerId?: string
  primarySiteId?: string
  status?: CrmAccountStatus
}

export interface CrmAccountUpdateData {
  companyName?: string
  countryCode?: string | null
  emailDomain?: string | null
  website?: string | null
  ownerId?: string
  status?: CrmAccountStatus
  customerTier?: number
  tags?: string[]
  industry?: string | null
  aiProfileSummary?: string | null
}

export interface CrmContactIdentityInput {
  identityType: number
  identityValue: string
  isSharedMailbox?: boolean
}

export interface CrmContactSaveData {
  fullName: string
  jobTitle?: string | null
  primaryEmail?: string | null
  phone?: string | null
  whatsapp?: string | null
  locale?: string | null
  isPrimary?: boolean
  identities?: CrmContactIdentityInput[]
}

export interface CrmFollowUpCreateData {
  inquiryId?: string
  opportunityId?: string
  accountId?: string
  channel: CrmFollowUpChannel
  content: string
  nextStep?: string | null
  nextFollowAt?: string | null
  advanceStage?: CrmOpportunityStage
  lostReason?: string | null
}

export interface CrmFollowUpVO {
  activityLogId: string
  accountId: string | null
  opportunityId: string | null
  inquiryId: string | null
  stage: number | null
  nextStep: string | null
  nextFollowAt: string | null
  todoId: string | null
  occurredAt: string
}

export interface CrmAccountMergeData {
  sourceAccountId: string
  targetAccountId: string
  reason: string
}

export interface CrmOpportunityPageParam extends Partial<PageParam> {
  keyword?: string
  accountId?: string
  originSiteId?: string
  ownerId?: string
  stage?: CrmOpportunityStage
}

export interface CrmOpportunityCreateData {
  title: string
  accountId: string
  primaryContactId?: string
  originSiteId: string
  estimatedAmount?: number
  currency?: string
  nextStep?: string
  nextFollowAt?: number
}

export interface CrmOpportunityUpdateData {
  title?: string
  stage?: CrmOpportunityStage
  estimatedAmount?: number
  currency?: string
  nextStep?: string
  nextFollowAt?: number
  lostReason?: string
}

export interface CrmOpportunityReopenData {
  reason: string
}

/** 分页查询客户主档 */
export async function getAccountPageApi(
  params: CrmAccountPageParam,
): Promise<PageResult<CrmAccountVO>> {
  const { data } = await http.get<PageResult<CrmAccountVO>>('/crm/accounts', { params })
  return data
}

/** 获取客户详情（含联系人、多项目商机与时间线） */
export async function getAccountDetailApi(id: string): Promise<CrmAccountDetailVO> {
  const { data } = await http.get<CrmAccountDetailVO & { timeline?: CrmActivityLogVO[] }>(`/crm/accounts/${id}`)
  return { ...data, activities: data.timeline ?? data.activities ?? [] }
}

/** 更新客户档案 */
export async function updateAccountApi(
  id: string,
  payload: CrmAccountUpdateData,
): Promise<void> {
  await http.put<null>(`/crm/accounts/${id}`, payload)
}

/** 合并重复客户公司并写入审计 */
export async function mergeAccountApi(payload: CrmAccountMergeData): Promise<void> {
  await http.post<null>('/crm/accounts/merge', payload)
}

/** 分页查询多项目商机列表 */
export async function getOpportunityPageApi(
  params: CrmOpportunityPageParam,
): Promise<PageResult<CrmOpportunityVO>> {
  const { data } = await http.get<PageResult<CrmOpportunityVO>>('/crm/opportunities', { params })
  return data
}

/** 新建采购项目商机 */
export async function createOpportunityApi(
  payload: CrmOpportunityCreateData,
): Promise<CrmOpportunityVO> {
  const { data } = await http.post<CrmOpportunityVO>('/crm/opportunities', payload)
  return data!
}

/** 推进商机阶段与下一步计划 */
export async function updateOpportunityApi(
  id: string,
  payload: CrmOpportunityUpdateData,
): Promise<void> {
  await http.put<null>(`/crm/opportunities/${id}`, payload)
}

/** 主管重开已丢单商机 */
export async function reopenOpportunityApi(
  id: string,
  payload: CrmOpportunityReopenData,
): Promise<void> {
  await http.post<null>(`/crm/opportunities/${id}/reopen`, payload)
}

/** 在客户档案下新增联系人及多渠道身份 */
export async function createAccountContactApi(
  accountId: string,
  payload: CrmContactSaveData,
): Promise<CrmContactVO> {
  const { data } = await http.post<CrmContactVO>(`/crm/accounts/${accountId}/contacts`, payload)
  return data!
}

/** 编辑联系人信息、主联系人标记与多渠道身份 */
export async function updateContactApi(
  contactId: string,
  payload: Partial<CrmContactSaveData>,
): Promise<CrmContactVO> {
  const { data } = await http.put<CrmContactVO>(`/crm/contacts/${contactId}`, payload)
  return data!
}

/** 软删除联系人并释放其渠道身份唯一占位 */
export async function deleteContactApi(contactId: string): Promise<{ deleted: true }> {
  const { data } = await http.delete<{ deleted: true }>(`/crm/contacts/${contactId}`)
  return data!
}

/** 登记人工跟进小记（可选推进商机阶段与生成跟进待办） */
export async function createFollowUpApi(payload: CrmFollowUpCreateData): Promise<CrmFollowUpVO> {
  const { data } = await http.post<CrmFollowUpVO>('/crm/follow-ups', payload)
  return data!
}
