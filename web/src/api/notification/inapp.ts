/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（Notification）站内待办与提醒消息接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface NotificationStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const NOTIFICATION_EVENT_OPTIONS: readonly { value: string, label: string }[] = [
  { value: 'INQUIRY_ASSIGNED', label: '新询盘待接单' },
  { value: 'INQUIRY_REASSIGNED', label: '询盘改派' },
  { value: 'SLA_ACCEPT_WARN', label: '接单临期/超时' },
  { value: 'SLA_REPLY_OVERDUE', label: '首复超时告警' },
  { value: 'AFTER_SALES_ASSIGNED', label: '售后任务/问题' },
  { value: 'RECOMMENDATION_REPLIED', label: '推荐客户回复' },
  { value: 'ORDER_EVENT', label: '订单与交付事件' },
]

export function getNotificationEventMeta(eventType: string | undefined): NotificationStatusMeta {
  switch (eventType) {
    case 'INQUIRY_ASSIGNED':
      return { label: '新询盘待接单', tagType: 'primary' }
    case 'INQUIRY_REASSIGNED':
      return { label: '询盘改派', tagType: 'warning' }
    case 'SLA_ACCEPT_WARN':
      return { label: '接单临期/超时', tagType: 'danger' }
    case 'SLA_REPLY_OVERDUE':
      return { label: '首复超时告警', tagType: 'danger' }
    case 'AFTER_SALES_ASSIGNED':
      return { label: '售后任务/问题', tagType: 'warning' }
    case 'RECOMMENDATION_REPLIED':
      return { label: '推荐客户回复', tagType: 'success' }
    case 'ORDER_EVENT':
      return { label: '订单与交付事件', tagType: 'info' }
    default:
      return { label: eventType || '-', tagType: 'info' }
  }
}

export interface NotificationInappMessageVO {
  id: string
  recipientUserId: string
  siteId: string | null
  siteName?: string | null
  eventType: string
  bizType: string
  bizId: string
  title: string
  summary: string
  deepLinkPath: string
  dueAt: number | null
  isRead: boolean
  readAt: number | null
  createTime: number
}

export interface NotificationInappPageParam extends Partial<PageParam> {
  isRead?: boolean
  eventType?: string
  siteId?: string
}

export interface NotificationInappPageResult extends PageResult<NotificationInappMessageVO> {
  unreadCount: number
}

/** 规范化深链路径，防止外部协议开放重定向 */
export function normalizeInappDeepLink(deepLinkPath: string | null | undefined): string {
  const trimmed = (deepLinkPath ?? '').trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('://')) {
    return '/home'
  }
  return trimmed
}

/** 分页查询当前登录用户的站内待办与通知（含未读数） */
export async function getInappNotificationsApi(
  params: NotificationInappPageParam,
): Promise<NotificationInappPageResult> {
  const { data } = await http.get<NotificationInappPageResult>('/notification/inapp', { params })
  return data
}

/** 标记单条站内消息为已读 */
export async function markInappReadApi(id: string): Promise<void> {
  await http.put<null>(`/notification/inapp/${id}/read`)
}

/** 全部标记为已读 */
export async function markAllInappReadApi(): Promise<void> {
  await http.put<null>('/notification/inapp/read-all')
}
