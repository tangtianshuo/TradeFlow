/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（CRM）销售工作台与主管团队队列接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 待办类型：1=待接单，2=待首复，3=跟进到期，4=售后任务，5=复购提醒 */
export const CRM_TODO_TYPE = {
  PENDING_ACCEPT: 1,
  PENDING_FIRST_REPLY: 2,
  FOLLOW_DUE: 3,
  AFTER_SALES: 4,
  REPURCHASE: 5,
} as const

export type CrmTodoType = (typeof CRM_TODO_TYPE)[keyof typeof CRM_TODO_TYPE]

export interface CrmStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const CRM_TODO_TYPE_OPTIONS: readonly { value: CrmTodoType, label: string }[] = [
  { value: CRM_TODO_TYPE.PENDING_ACCEPT, label: '待接单' },
  { value: CRM_TODO_TYPE.PENDING_FIRST_REPLY, label: '待首复' },
  { value: CRM_TODO_TYPE.FOLLOW_DUE, label: '跟进到期' },
  { value: CRM_TODO_TYPE.AFTER_SALES, label: '售后任务' },
  { value: CRM_TODO_TYPE.REPURCHASE, label: '复购提醒' },
]

export function getCrmTodoTypeMeta(todoType: number | undefined): CrmStatusMeta {
  switch (todoType) {
    case CRM_TODO_TYPE.PENDING_ACCEPT:
      return { label: '待接单', tagType: 'warning' }
    case CRM_TODO_TYPE.PENDING_FIRST_REPLY:
      return { label: '待首复', tagType: 'danger' }
    case CRM_TODO_TYPE.FOLLOW_DUE:
      return { label: '跟进到期', tagType: 'primary' }
    case CRM_TODO_TYPE.AFTER_SALES:
      return { label: '售后任务', tagType: 'info' }
    case CRM_TODO_TYPE.REPURCHASE:
      return { label: '复购提醒', tagType: 'success' }
    default:
      return { label: todoType === undefined ? '-' : `未知(${todoType})`, tagType: 'info' }
  }
}

/** 待办状态：0=待处理，1=已完成，2=已取消 */
export const CRM_TODO_STATUS = {
  PENDING: 0,
  COMPLETED: 1,
  CANCELLED: 2,
} as const

export type CrmTodoStatus = (typeof CRM_TODO_STATUS)[keyof typeof CRM_TODO_STATUS]

export const CRM_TODO_STATUS_OPTIONS: readonly { value: CrmTodoStatus, label: string }[] = [
  { value: CRM_TODO_STATUS.PENDING, label: '待处理' },
  { value: CRM_TODO_STATUS.COMPLETED, label: '已完成' },
  { value: CRM_TODO_STATUS.CANCELLED, label: '已取消' },
]

export function getCrmTodoStatusMeta(status: number | undefined): CrmStatusMeta {
  switch (status) {
    case CRM_TODO_STATUS.PENDING:
      return { label: '待处理', tagType: 'warning' }
    case CRM_TODO_STATUS.COMPLETED:
      return { label: '已完成', tagType: 'success' }
    case CRM_TODO_STATUS.CANCELLED:
      return { label: '已取消', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

export interface CrmTodoVO {
  mailThreadId?: string | null
  id: string
  siteId: string
  siteName?: string | null
  opportunityId: string | null
  oppNo?: string | null
  inquiryId: string | null
  inquiryNo?: string | null
  assigneeId: string
  assigneeName?: string | null
  todoType: CrmTodoType
  title: string
  dueAt: number | null
  status: CrmTodoStatus
  completedAt: number | null
  isOverdue?: boolean
  createTime: number
}

export interface CrmWorkbenchSummaryVO {
  pendingAcceptCount: number
  pendingFirstReplyCount: number
  overdueFollowCount: number
  afterSalesRepurchaseCount: number
}

export interface CrmWorkbenchVO {
  summary: CrmWorkbenchSummaryVO
  todos: PageResult<CrmTodoVO>
}

export interface CrmWorkbenchQueryParam extends Partial<PageParam> {
  siteId?: string
  todoType?: CrmTodoType
  status?: CrmTodoStatus
  overdueOnly?: boolean
}

/** 团队队列条目 */
export interface CrmTeamQueueItemVO {
  id: string
  queueType: 'UNASSIGNED' | 'PUBLIC_POOL' | 'DISPUTED' | 'SLA_ESCALATED' | 'HANDOVER'
  siteId: string
  siteName?: string | null
  inquiryId?: string | null
  inquiryNo?: string | null
  opportunityId?: string | null
  oppNo?: string | null
  matchReviewId?: string | null
  ownerId?: string | null
  ownerName?: string | null
  title: string
  dueAt: number | null
  isOverdue?: boolean
  createTime: number
}

export interface CrmTeamQueueSummaryVO {
  unassignedCount: number
  publicPoolCount: number
  disputedCount: number
  slaEscalatedCount: number
  pendingHandoverCount: number
}

export interface CrmTeamQueueVO {
  summary: CrmTeamQueueSummaryVO
  items: PageResult<CrmTeamQueueItemVO>
}

export interface CrmTeamQueueQueryParam extends Partial<PageParam> {
  siteId?: string
  queueType?: CrmTeamQueueItemVO['queueType']
}

/** 查询我的工作台 */
export async function getCrmWorkbenchApi(
  params: CrmWorkbenchQueryParam = {},
): Promise<CrmWorkbenchVO> {
  const { data } = await http.get<{ summary: CrmWorkbenchSummaryVO; todoPage: PageResult<CrmTodoVO> }>(
    '/crm/workbench', { params },
  )
  return { summary: data.summary, todos: data.todoPage }
}

export async function completeLetterTodo(id: string) {
  await http.post(`/crm/workbench/${id}/complete`)
}

/** 查询主管团队队列 */
export async function getCrmTeamQueueApi(
  params: CrmTeamQueueQueryParam = {},
): Promise<CrmTeamQueueVO> {
  const { data } = await http.get<CrmTeamQueueVO>('/crm/team-queue', { params })
  return data!
}
