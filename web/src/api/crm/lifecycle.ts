/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户经营（CRM Lifecycle）售后回访、问题闭环、五重抑制定向推荐与复购商机归因接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface CrmLifecycleStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 售后任务类型：1=交付收货确认，2=定期使用回访 */
export const CRM_AFTER_SALES_TASK_TYPE = {
  DELIVERY_CONFIRM: 1,
  PERIODIC_FOLLOWUP: 2,
} as const

export function getAfterSalesTaskTypeLabel(taskType: number | undefined): string {
  switch (taskType) {
    case CRM_AFTER_SALES_TASK_TYPE.DELIVERY_CONFIRM:
      return '交付收货确认'
    case CRM_AFTER_SALES_TASK_TYPE.PERIODIC_FOLLOWUP:
      return '定期使用回访'
    default:
      return '-'
  }
}

/** 售后任务状态：0=待回访，1=处理中，2=已完成关闭，3=无反馈暂搁 */
export const CRM_AFTER_SALES_TASK_STATUS = {
  PENDING: 0,
  IN_PROGRESS: 1,
  CLOSED: 2,
  DEFERRED: 3,
} as const

export type CrmAfterSalesTaskStatus =
  (typeof CRM_AFTER_SALES_TASK_STATUS)[keyof typeof CRM_AFTER_SALES_TASK_STATUS]

export const CRM_AFTER_SALES_TASK_STATUS_OPTIONS: readonly {
  value: CrmAfterSalesTaskStatus
  label: string
}[] = [
  { value: CRM_AFTER_SALES_TASK_STATUS.PENDING, label: '待回访' },
  { value: CRM_AFTER_SALES_TASK_STATUS.IN_PROGRESS, label: '处理中' },
  { value: CRM_AFTER_SALES_TASK_STATUS.CLOSED, label: '已关闭' },
  { value: CRM_AFTER_SALES_TASK_STATUS.DEFERRED, label: '无反馈暂搁' },
]

export function getAfterSalesTaskStatusMeta(status: number | undefined): CrmLifecycleStatusMeta {
  switch (status) {
    case CRM_AFTER_SALES_TASK_STATUS.PENDING:
      return { label: '待回访', tagType: 'warning' }
    case CRM_AFTER_SALES_TASK_STATUS.IN_PROGRESS:
      return { label: '处理中', tagType: 'primary' }
    case CRM_AFTER_SALES_TASK_STATUS.CLOSED:
      return { label: '已关闭', tagType: 'success' }
    case CRM_AFTER_SALES_TASK_STATUS.DEFERRED:
      return { label: '无反馈暂搁', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 售后问题类型：1=质量瑕疵，2=数量短少，3=物流破损延误，4=单证/操作疑问 */
export const CRM_AFTER_SALES_ISSUE_TYPE = {
  QUALITY: 1,
  SHORTAGE: 2,
  LOGISTICS: 3,
  DOCUMENT: 4,
} as const

export type CrmAfterSalesIssueType =
  (typeof CRM_AFTER_SALES_ISSUE_TYPE)[keyof typeof CRM_AFTER_SALES_ISSUE_TYPE]

export const CRM_AFTER_SALES_ISSUE_TYPE_OPTIONS: readonly {
  value: CrmAfterSalesIssueType
  label: string
}[] = [
  { value: CRM_AFTER_SALES_ISSUE_TYPE.QUALITY, label: '质量瑕疵' },
  { value: CRM_AFTER_SALES_ISSUE_TYPE.SHORTAGE, label: '数量短少' },
  { value: CRM_AFTER_SALES_ISSUE_TYPE.LOGISTICS, label: '物流破损延误' },
  { value: CRM_AFTER_SALES_ISSUE_TYPE.DOCUMENT, label: '单证/操作疑问' },
]

export function getAfterSalesIssueTypeLabel(issueType: number | undefined): string {
  const matched = CRM_AFTER_SALES_ISSUE_TYPE_OPTIONS.find(item => item.value === issueType)
  return matched ? matched.label : '-'
}

/** 售后问题状态：0=待处理，1=处理中，2=已解决，3=已关闭 */
export const CRM_AFTER_SALES_ISSUE_STATUS = {
  OPEN: 0,
  IN_PROGRESS: 1,
  RESOLVED: 2,
  CLOSED: 3,
} as const

export function getAfterSalesIssueStatusMeta(status: number | undefined): CrmLifecycleStatusMeta {
  switch (status) {
    case CRM_AFTER_SALES_ISSUE_STATUS.OPEN:
      return { label: '待处理', tagType: 'danger' }
    case CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS:
      return { label: '处理中', tagType: 'warning' }
    case CRM_AFTER_SALES_ISSUE_STATUS.RESOLVED:
      return { label: '已解决', tagType: 'success' }
    case CRM_AFTER_SALES_ISSUE_STATUS.CLOSED:
      return { label: '已关闭', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 定向推荐任务状态 */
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

export type CrmRecommendationStatus =
  (typeof CRM_RECOMMENDATION_STATUS)[keyof typeof CRM_RECOMMENDATION_STATUS]

export function getRecommendationStatusMeta(status: number | undefined): CrmLifecycleStatusMeta {
  switch (status) {
    case CRM_RECOMMENDATION_STATUS.CANDIDATE:
      return { label: '候选', tagType: 'info' }
    case CRM_RECOMMENDATION_STATUS.QUEUED:
      return { label: '排队待发', tagType: 'primary' }
    case CRM_RECOMMENDATION_STATUS.SENT:
      return { label: '已发送', tagType: 'success' }
    case CRM_RECOMMENDATION_STATUS.REPLIED:
      return { label: '已回复', tagType: 'warning' }
    case CRM_RECOMMENDATION_STATUS.DEFERRED:
      return { label: '已暂缓', tagType: 'info' }
    case CRM_RECOMMENDATION_STATUS.REJECTED:
      return { label: '已拒绝/退订', tagType: 'danger' }
    case CRM_RECOMMENDATION_STATUS.SKIPPED_SUPPRESSED:
      return { label: '抑制拦截', tagType: 'danger' }
    case CRM_RECOMMENDATION_STATUS.CANCELLED:
      return { label: '已撤销', tagType: 'info' }
    case CRM_RECOMMENDATION_STATUS.CONVERTED:
      return { label: '已转复购商机', tagType: 'success' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 推荐触发规则类型：1=配套配件，2=耗材补货周期，3=关联新品 */
export const CRM_RECOMMENDATION_TRIGGER_TYPE = {
  ACCESSORY: 1,
  CONSUMABLE_CYCLE: 2,
  NEW_RELATED: 3,
} as const

export const CRM_RECOMMENDATION_TRIGGER_OPTIONS: readonly { value: number, label: string }[] = [
  { value: CRM_RECOMMENDATION_TRIGGER_TYPE.ACCESSORY, label: '已购SKU配套配件' },
  { value: CRM_RECOMMENDATION_TRIGGER_TYPE.CONSUMABLE_CYCLE, label: '耗材补货周期' },
  { value: CRM_RECOMMENDATION_TRIGGER_TYPE.NEW_RELATED, label: '关联新品推荐' },
]

/** 复购归因口径：1=直接推荐促成，2=有推荐历史同期自然复购，3=纯自然复购 */
export const CRM_REPURCHASE_ATTRIBUTION_KIND = {
  DIRECT_REC: 1,
  NATURAL_WITH_REC_HISTORY: 2,
  PURE_NATURAL: 3,
} as const

export const CRM_REPURCHASE_ATTRIBUTION_OPTIONS: readonly { value: number, label: string }[] = [
  { value: CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_REC, label: '直接推荐促成复购' },
  { value: CRM_REPURCHASE_ATTRIBUTION_KIND.NATURAL_WITH_REC_HISTORY, label: '有推荐历史同期自然复购' },
  { value: CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_NATURAL, label: '无推荐历史纯自然复购' },
]

export function getRepurchaseAttributionLabel(kind: number | undefined): string {
  const matched = CRM_REPURCHASE_ATTRIBUTION_OPTIONS.find(item => item.value === kind)
  return matched ? matched.label : '-'
}

/** 问题关闭门禁：存在 status IN (0, 1) 的售后问题时禁止关闭售后任务 */
export function canCloseAfterSalesTask(
  issues: Pick<CrmAfterSalesIssueVO, 'status'>[] | undefined,
): boolean {
  if (!issues || issues.length === 0) {
    return true
  }
  return !issues.some(
    issue =>
      issue.status === CRM_AFTER_SALES_ISSUE_STATUS.OPEN
      || issue.status === CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS,
  )
}

/** 排队中的推荐才允许销售在发送前撤销 */
export function canCancelRecommendation(status: number): boolean {
  return status === CRM_RECOMMENDATION_STATUS.QUEUED
}

/** 五重抑制检查详情 */
export interface CrmSuppressionCheckItem {
  /** 1=未结售后 2=全局退订 3=明确拒绝 4=硬退信/投诉 5=频次上限 */
  layer: 1 | 2 | 3 | 4 | 5
  layerName: string
  blocked: boolean
  reason: string | null
}

/** 是否允许发送推荐（五重抑制全部未命中） */
export function canDispatchRecommendation(
  suppressions: CrmSuppressionCheckItem[] | undefined,
): boolean {
  if (!suppressions || suppressions.length === 0) {
    return true
  }
  return !suppressions.some(item => item.blocked)
}

export interface CrmAfterSalesSkuItem {
  skuId?: string
  skuCode: string
  productName: string
  quantity: number
  unit?: string
}

export interface CrmAfterSalesIssueVO {
  id: string
  taskId: string
  accountId: string
  orderId: string
  issueType: CrmAfterSalesIssueType
  severity: number
  assigneeId: string | null
  assigneeName?: string | null
  description: string
  resolutionNote: string | null
  evidenceStorageKey: string | null
  status: number
  resolvedAt: number | null
  createTime: number
}

export interface CrmAfterSalesTaskVO {
  id: string
  accountId: string
  companyName?: string | null
  contactId: string | null
  contactName?: string | null
  siteId: string
  siteName?: string | null
  sourceOrderId: string
  sourceOrderNo?: string | null
  fulfillmentBatchId: string | null
  taskType: number
  ownerId: string
  ownerName?: string | null
  skuSummary: CrmAfterSalesSkuItem[]
  status: CrmAfterSalesTaskStatus
  feedbackSummary: string | null
  nextContactAt: number | null
  closedAt: number | null
  openIssueCount?: number
  issues?: CrmAfterSalesIssueVO[]
  createTime: number
}

export interface CrmAfterSalesTaskPageParam extends Partial<PageParam> {
  siteId?: string
  status?: CrmAfterSalesTaskStatus
  ownerId?: string
  keyword?: string
}

export interface CrmAfterSalesTaskUpdateData {
  status?: CrmAfterSalesTaskStatus
  feedbackSummary?: string
  nextContactAt?: number | null
}

export interface CrmAfterSalesIssueCreateData {
  taskId: string
  accountId: string
  orderId: string
  issueType: CrmAfterSalesIssueType
  severity: number
  assigneeId?: string
  description: string
}

export interface CrmAfterSalesIssueResolveData {
  resolutionNote: string
  evidenceStorageKey?: string
}

export interface CrmRecommendationRuleVO {
  id: string
  name: string
  triggerType: number
  sourceSkuIds: string[]
  targetSkuIds: string[]
  cycleDays: number | null
  reasonTemplate: string
  isEnabled: boolean
}

export interface CrmRecommendationRuleSaveItem {
  id?: string
  name: string
  triggerType: number
  sourceSkuIds: string[]
  targetSkuIds: string[]
  cycleDays: number | null
  reasonTemplate: string
  isEnabled: boolean
}

export interface CrmRecommendationCandidateSku {
  skuId: string
  skuCode: string
  productName: string
  siteAvailable: boolean
  reason: string
}

export interface CrmRecommendationTaskVO {
  id: string
  accountId: string
  companyName?: string | null
  contactId: string
  contactName?: string | null
  contactEmail?: string | null
  siteId: string
  siteName?: string | null
  originOrderId: string | null
  originOrderNo?: string | null
  ruleId: string | null
  recommendedSkus: CrmRecommendationCandidateSku[]
  reasonText: string
  senderIdentityId: string | null
  emailSubject: string | null
  emailBodyHtml: string | null
  ownerId: string
  scheduledAt: number | null
  mailMessageId: string | null
  status: CrmRecommendationStatus
  suppressionReason: string | null
  repliedAt: number | null
  createTime: number
}

export interface CrmRecommendationCandidatesResponseVO {
  accountId: string
  companyName?: string
  contactId: string | null
  contactName?: string | null
  contactEmail?: string | null
  siteId: string
  suppressionChecks: CrmSuppressionCheckItem[]
  isSuppressed: boolean
  candidates: CrmRecommendationCandidateSku[]
  recentTasks: CrmRecommendationTaskVO[]
}

export interface CrmRecommendationSendData {
  accountId: string
  contactId: string
  siteId: string
  originOrderId?: string
  ruleId?: string
  recommendedSkus: CrmRecommendationCandidateSku[]
  reasonText: string
  senderIdentityId: string
  emailSubject: string
  emailBodyHtml: string
  scheduledAt?: number
}

export interface CrmRecommendationOutcomeData {
  outcome: 'DEFER' | 'REJECT' | 'CONVERT_OPPORTUNITY'
  nextContactAt?: number
  rejectScope?: string
  note?: string
}

export interface CrmRepurchaseOpportunityCreateData {
  accountId: string
  contactId?: string
  originOrderId: string
  originRecommendationId?: string
  activeSiteId: string
  title: string
  estimatedAmount?: number
  currency?: string
}

export interface CrmRepurchaseAttributionVO {
  id: string
  repurchaseOpportunityId: string
  oppNo?: string
  accountId: string
  originOrderId: string
  originRecommendationId: string | null
  activeSiteId: string
  attributionKind: number
  attributedAt: number
}

/** 分页查询售后回访任务 */
export async function getAfterSalesTaskPageApi(
  params: CrmAfterSalesTaskPageParam,
): Promise<PageResult<CrmAfterSalesTaskVO>> {
  const { data } = await http.get<PageResult<CrmAfterSalesTaskVO>>('/crm/after-sales/tasks', {
    params,
  })
  return data
}

/** 查看售后任务详情与关联问题工单 */
export async function getAfterSalesTaskDetailApi(id: string): Promise<CrmAfterSalesTaskVO> {
  const { data } = await http.get<CrmAfterSalesTaskVO>(`/crm/after-sales/tasks/${id}`)
  return data!
}

/** 登记买家收货反馈与下次推荐时间 */
export async function updateAfterSalesTaskApi(
  id: string,
  payload: CrmAfterSalesTaskUpdateData,
): Promise<void> {
  await http.put<null>(`/crm/after-sales/tasks/${id}`, payload)
}

/** 校验无未决问题后关闭售后任务 */
export async function closeAfterSalesTaskApi(id: string): Promise<void> {
  await http.post<null>(`/crm/after-sales/tasks/${id}/close`)
}

/** 登记售后问题并指派处理 */
export async function createAfterSalesIssueApi(
  payload: CrmAfterSalesIssueCreateData,
): Promise<CrmAfterSalesIssueVO> {
  const { data } = await http.post<CrmAfterSalesIssueVO>('/crm/after-sales/issues', payload)
  return data!
}

/** 提交凭证并解决售后问题 */
export async function resolveAfterSalesIssueApi(
  issueId: string,
  payload: CrmAfterSalesIssueResolveData,
): Promise<void> {
  await http.put<null>(`/crm/after-sales/issues/${issueId}/resolve`, payload)
}

/** 获取推荐规则配置 */
export async function getRecommendationRulesApi(): Promise<CrmRecommendationRuleVO[]> {
  const { data } = await http.get<CrmRecommendationRuleVO[]>('/crm/recommendation-rules')
  return data!
}

/** 维护推荐规则配置 */
export async function saveRecommendationRulesApi(
  rules: CrmRecommendationRuleSaveItem[],
): Promise<CrmRecommendationRuleVO[]> {
  const { data } = await http.put<CrmRecommendationRuleVO[]>('/crm/recommendation-rules', {
    rules,
  })
  return data!
}

/** 查询客户的推荐候选与五重抑制预检状态 */
export async function getRecommendationCandidatesApi(
  accountId: string,
  params: { siteId?: string } = {},
): Promise<CrmRecommendationCandidatesResponseVO> {
  const { data } = await http.get<CrmRecommendationCandidatesResponseVO>(
    `/crm/accounts/${accountId}/recommendation-candidates`,
    { params },
  )
  return data!
}

/** 人工审校选品与正文后排期一对一推荐发送 */
export async function sendRecommendationApi(
  payload: CrmRecommendationSendData,
): Promise<CrmRecommendationTaskVO> {
  const { data } = await http.post<CrmRecommendationTaskVO>('/crm/recommendations/send', payload)
  return data!
}

/** 在实际投递前撤销排队推荐 */
export async function cancelRecommendationApi(id: string): Promise<void> {
  await http.post<null>(`/crm/recommendations/${id}/cancel`)
}

/** 标注推荐回复意向（暂缓/拒绝抑制/转复购商机） */
export async function markRecommendationOutcomeApi(
  id: string,
  payload: CrmRecommendationOutcomeData,
): Promise<void> {
  await http.post<null>(`/crm/recommendations/${id}/outcome`, payload)
}

/** 发起关联复购商机并固化归因 */
export async function createRepurchaseOpportunityApi(
  payload: CrmRepurchaseOpportunityCreateData,
): Promise<CrmRepurchaseAttributionVO> {
  const { data } = await http.post<CrmRepurchaseAttributionVO>(
    '/crm/repurchase/opportunities',
    payload,
  )
  return data!
}
