/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（CRM）分单规则、工作日历 SLA 与员工离职一键交接接口封装
 */
import { http } from '@/api/http'

/** 分单动作模式：1=指定人员，2=轮转分配，3=入公海 */
export const CRM_ROUTING_MODE = {
  ASSIGN_USER: 1,
  ROUND_ROBIN: 2,
  PUBLIC_POOL: 3,
} as const

export type CrmRoutingMode = (typeof CRM_ROUTING_MODE)[keyof typeof CRM_ROUTING_MODE]

export const CRM_ROUTING_MODE_OPTIONS: readonly { value: CrmRoutingMode, label: string }[] = [
  { value: CRM_ROUTING_MODE.ASSIGN_USER, label: '指定人员' },
  { value: CRM_ROUTING_MODE.ROUND_ROBIN, label: '轮转分配' },
  { value: CRM_ROUTING_MODE.PUBLIC_POOL, label: '进入公海' },
]

export function getRoutingModeLabel(mode: number | undefined): string {
  const matched = CRM_ROUTING_MODE_OPTIONS.find(item => item.value === mode)
  return matched ? matched.label : '-'
}

/** 离职交接状态：0=待执行，1=执行中，2=已完成，3=部分失败 */
export const CRM_HANDOVER_STATUS = {
  PENDING: 0,
  PROCESSING: 1,
  COMPLETED: 2,
  PARTIAL_FAILED: 3,
} as const

export type CrmHandoverStatus = (typeof CRM_HANDOVER_STATUS)[keyof typeof CRM_HANDOVER_STATUS]

export function getHandoverStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  switch (status) {
    case CRM_HANDOVER_STATUS.PENDING:
      return { label: '待执行', tagType: 'info' }
    case CRM_HANDOVER_STATUS.PROCESSING:
      return { label: '执行中', tagType: 'primary' }
    case CRM_HANDOVER_STATUS.COMPLETED:
      return { label: '交接完成', tagType: 'success' }
    case CRM_HANDOVER_STATUS.PARTIAL_FAILED:
      return { label: '部分失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 校验离职交接移交人与接手人不能为同一人 */
export function isValidHandoverUsers(fromUserId: string, toUserId: string): boolean {
  if (!fromUserId.trim() || !toUserId.trim()) {
    return false
  }
  return fromUserId.trim() !== toUserId.trim()
}

export interface CrmRoutingRuleVO {
  id: string
  name: string
  priority: number
  siteIds: string[]
  locales: string[]
  countries: string[]
  routingMode: CrmRoutingMode
  targetUserIds: string[]
  isEnabled: boolean
  createTime?: number
}

export interface CrmRoutingRuleSaveItem {
  id?: string
  name: string
  priority: number
  siteIds: string[]
  locales: string[]
  countries: string[]
  routingMode: CrmRoutingMode
  targetUserIds: string[]
  isEnabled: boolean
}

export interface CrmWorkHourWindow {
  start: string
  end: string
}

export interface CrmSlaPolicyVO {
  id: string
  siteId: string
  siteName?: string | null
  timezone: string
  workDays: number[]
  workHours: CrmWorkHourWindow[]
  holidays: string[]
  acceptTimeoutMinutes: number
  firstReplyTimeoutMinutes: number
  autoReassignOnAcceptTimeout: boolean
  escalateOnTimeout: boolean
}

export interface CrmSlaPolicySaveData {
  timezone: string
  workDays: number[]
  workHours: CrmWorkHourWindow[]
  holidays: string[]
  acceptTimeoutMinutes: number
  firstReplyTimeoutMinutes: number
  autoReassignOnAcceptTimeout: boolean
  escalateOnTimeout: boolean
}

export interface CrmHandoverSiteMapping {
  siteId: string
  toUserId: string
}

export interface CrmHandoverCreateData {
  fromUserId: string
  toUserId: string
  siteMappings?: CrmHandoverSiteMapping[]
  handoverReason: string
  includeMailAccess?: boolean
}

export interface CrmHandoverItemVO {
  id: string
  objectType: string
  objectId: string
  objectLabel?: string | null
  toUserId: string
  status: number
  errorMessage: string | null
}

export interface CrmHandoverVO {
  id: string
  fromUserId: string
  fromUserName?: string | null
  toUserId: string
  toUserName?: string | null
  status: CrmHandoverStatus
  handoverReason: string
  summaryCounts: {
    accounts?: number
    opportunities?: number
    todos?: number
    mailThreads?: number
  }
  items?: CrmHandoverItemVO[]
  createTime: number
}

/** 查询分单规则列表 */
export async function getRoutingRulesApi(): Promise<CrmRoutingRuleVO[]> {
  const { data } = await http.get<CrmRoutingRuleVO[]>('/crm/routing-rules')
  return data!
}

/** 覆盖保存分单规则列表 */
export async function saveRoutingRulesApi(
  rules: CrmRoutingRuleSaveItem[],
): Promise<CrmRoutingRuleVO[]> {
  const { data } = await http.put<CrmRoutingRuleVO[]>('/crm/routing-rules', { rules })
  return data!
}

/** 查询全部站点工作日历与 SLA 配置 */
export async function getSlaPoliciesApi(): Promise<CrmSlaPolicyVO[]> {
  const { data } = await http.get<CrmSlaPolicyVO[]>('/crm/sla-policies')
  return data!
}

/** 更新指定站点的工作日历与 SLA 时限 */
export async function saveSlaPolicyApi(
  siteId: string,
  payload: CrmSlaPolicySaveData,
): Promise<CrmSlaPolicyVO> {
  const { data } = await http.put<CrmSlaPolicyVO>(`/crm/sla-policies/${siteId}`, payload)
  return data!
}

/** 执行员工离职交接（即时停用账号并批量转移名下资源） */
export async function executeHandoverApi(
  payload: CrmHandoverCreateData,
): Promise<CrmHandoverVO> {
  const { data } = await http.post<CrmHandoverVO>('/crm/handovers', payload)
  return data!
}

export interface CrmAutoReceiptLocaleTemplate {
  subject: string
  bodyHtml: string
}

export type CrmAutoReceiptTemplateI18n = Record<string, CrmAutoReceiptLocaleTemplate>

export interface SiteIntakeReadinessDetailVO {
  ready: boolean
  status: 'ready' | 'optional_off' | 'blocked'
  message: string
}

export interface SiteIntakeReadinessVO {
  siteReady: boolean
  directOwnerReady: boolean
  brandMailReady: boolean
  aiWorkerReady: boolean
  allReady: boolean
  pillars: {
    site: SiteIntakeReadinessDetailVO
    directOwner: SiteIntakeReadinessDetailVO
    brandMail: SiteIntakeReadinessDetailVO & {
      routeBound: boolean
      mailboxHealthy: boolean
      defaultSenderReady: boolean
      senderEmail: string | null
    }
    aiWorker: SiteIntakeReadinessDetailVO & {
      providerReady: boolean
      workerName: string | null
      missingPermissions: string[]
    }
  }
}

export interface SiteIntakePolicyVO {
  siteId: string
  siteCode: string
  siteName: string
  siteStatus: number
  publishedReleaseId: string | null
  directAssignEnabled: boolean
  directOwnerId: string | null
  directOwnerName: string | null
  aiTriageEnabled: boolean
  aiWorkerId: string | null
  aiWorkerName: string | null
  autoQuoteDraftEnabled: boolean
  autoReceiptEnabled: boolean
  autoReceiptSenderIdentityId: string | null
  autoReceiptTemplateI18n: CrmAutoReceiptTemplateI18n
  readiness: SiteIntakeReadinessVO
}

export interface SiteIntakePolicyUpsertData {
  directAssignEnabled: boolean
  directOwnerId?: string | null
  aiTriageEnabled: boolean
  aiWorkerId?: string | null
  autoQuoteDraftEnabled?: boolean
  autoReceiptEnabled?: boolean
  autoReceiptSenderIdentityId?: string | null
  autoReceiptTemplateI18n?: CrmAutoReceiptTemplateI18n
}

export interface BootstrapAiWorkerData {
  bindAllSites?: boolean
  siteIds?: string[]
  enableDirectAssign?: boolean
  enableAiTriage?: boolean
}

export interface BootstrapAiWorkerResultVO {
  workerId: string
  workerName: string
  skillId: string
  grantedPermissions: string[]
  boundSiteIds: string[]
}

/** 获取各独立站单人直通与 AI 协同投产策略及四维就绪度联检报告 */
export async function getIntakePoliciesApi(): Promise<SiteIntakePolicyVO[]> {
  const { data } = await http.get<SiteIntakePolicyVO[]>('/crm/intake-policies')
  return data!
}

/** 保存单站直通负责人、AI 跟单专员与买家自动回执模板配置 */
export async function saveIntakePolicyApi(
  siteId: string,
  payload: SiteIntakePolicyUpsertData,
): Promise<SiteIntakePolicyVO> {
  const { data } = await http.put<SiteIntakePolicyVO>(`/crm/intake-policies/${siteId}`, payload)
  return data!
}

/** 一键幂等初始化/补齐「AI 外贸跟单专员」员工卡与内置跟单技能 */
export async function bootstrapAiWorkerApi(
  payload: BootstrapAiWorkerData = { bindAllSites: true, enableDirectAssign: true, enableAiTriage: true },
): Promise<BootstrapAiWorkerResultVO> {
  const { data } = await http.post<BootstrapAiWorkerResultVO>(
    '/crm/intake-policies/bootstrap-ai-worker',
    payload,
  )
  return data!
}

/** 查询离职交接明细 */
export async function getHandoverDetailApi(id: string): Promise<CrmHandoverVO> {
  const { data } = await http.get<CrmHandoverVO>(`/crm/handovers/${id}`)
  return data!
}
