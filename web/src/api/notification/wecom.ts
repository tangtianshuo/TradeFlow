/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（Notification）企业微信自建应用配置、员工 UserID 映射、测试发送与诊断日志接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

export interface WecomStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 企微通道健康状态：0=待验，1=正常，2=失败告警 */
export const WECOM_HEALTH_STATUS = {
  PENDING: 0,
  HEALTHY: 1,
  ERROR: 2,
} as const

export function getWecomHealthMeta(status: number | undefined): WecomStatusMeta {
  switch (status) {
    case WECOM_HEALTH_STATUS.PENDING:
      return { label: '待验证', tagType: 'info' }
    case WECOM_HEALTH_STATUS.HEALTHY:
      return { label: '推送正常', tagType: 'success' }
    case WECOM_HEALTH_STATUS.ERROR:
      return { label: '推送告警', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 成员企微 UserID 验证状态：0=未测试，1=已验证，2=失败/不在可见范围 */
export const WECOM_USER_VERIFY_STATUS = {
  UNVERIFIED: 0,
  VERIFIED: 1,
  FAILED_OR_OUT_OF_SCOPE: 2,
} as const

export function getWecomVerifyStatusMeta(status: number | undefined): WecomStatusMeta {
  switch (status) {
    case WECOM_USER_VERIFY_STATUS.UNVERIFIED:
      return { label: '未测试', tagType: 'info' }
    case WECOM_USER_VERIFY_STATUS.VERIFIED:
      return { label: '已验证', tagType: 'success' }
    case WECOM_USER_VERIFY_STATUS.FAILED_OR_OUT_OF_SCOPE:
      return { label: '异常/不在可见范围', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 外部推送日志状态：0=排队，1=发送成功，2=失效跳过，3=未映射停用，4=发送失败 */
export const DELIVERY_LOG_STATUS = {
  QUEUED: 0,
  SENT: 1,
  SKIPPED: 2,
  UNMAPPED: 3,
  FAILED: 4,
} as const

export type DeliveryLogStatus =
  (typeof DELIVERY_LOG_STATUS)[keyof typeof DELIVERY_LOG_STATUS]

export const DELIVERY_LOG_STATUS_OPTIONS: readonly {
  value: DeliveryLogStatus
  label: string
}[] = [
  { value: DELIVERY_LOG_STATUS.QUEUED, label: '排队中' },
  { value: DELIVERY_LOG_STATUS.SENT, label: '发送成功' },
  { value: DELIVERY_LOG_STATUS.SKIPPED, label: '失效跳过' },
  { value: DELIVERY_LOG_STATUS.UNMAPPED, label: '未映射/停用' },
  { value: DELIVERY_LOG_STATUS.FAILED, label: '发送失败' },
]

export function getDeliveryLogStatusMeta(status: number | undefined): WecomStatusMeta {
  switch (status) {
    case DELIVERY_LOG_STATUS.QUEUED:
      return { label: '排队中', tagType: 'primary' }
    case DELIVERY_LOG_STATUS.SENT:
      return { label: '发送成功', tagType: 'success' }
    case DELIVERY_LOG_STATUS.SKIPPED:
      return { label: '失效跳过', tagType: 'info' }
    case DELIVERY_LOG_STATUS.UNMAPPED:
      return { label: '未映射/停用', tagType: 'warning' }
    case DELIVERY_LOG_STATUS.FAILED:
      return { label: '发送失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 校验企微后台深链基地址是否为合法 http/https URL */
export function isValidAdminBaseUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) {
    return false
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  }
  catch {
    return false
  }
}

export interface WecomConfigVO {
  id: string | null
  name: string
  corpId: string
  agentId: string
  /** 脱敏提示（后端永不回显明文 Secret） */
  secretMasked: string | null
  hasSecret: boolean
  adminBaseUrl: string
  visibleScopeNote: string | null
  isEnabled: boolean
  healthStatus: number
  lastError: string | null
  updateTime?: number
}

export interface WecomConfigSaveData {
  name: string
  corpId: string
  agentId: string
  /** 留空表示沿用已有密文 */
  secret?: string
  adminBaseUrl: string
  visibleScopeNote?: string
  isEnabled: boolean
}

export interface WecomTestSendData {
  userId: string
  message?: string
}

export interface WecomTestSendResult {
  success: boolean
  errcode: number
  errmsg: string
  troubleshootingHint: string | null
}

export interface WecomUserMapVO {
  id: string | null
  userId: string
  username: string
  nickname: string
  wecomUserId: string | null
  verifyStatus: number
  lastVerifiedAt: number | null
}

export interface WecomUserMapPageParam extends Partial<PageParam> {
  keyword?: string
  mappedOnly?: boolean
}

export interface WecomUserMapSaveData {
  wecomUserId: string
}

export interface NotificationDeliveryLogVO {
  id: string
  inappMessageId: string | null
  recipientUserId: string
  recipientName?: string | null
  wecomUserId: string | null
  eventType: string
  bizType: string
  bizId: string
  idempotencyKey: string
  status: DeliveryLogStatus
  errorCode: string | null
  errorMessage: string | null
  sentAt: number | null
  createTime: number
}

export interface NotificationDeliveryLogPageParam extends Partial<PageParam> {
  status?: DeliveryLogStatus
  eventType?: string
  recipientUserId?: string
}

/** 查询企业微信自建应用配置（Secret 脱敏） */
export async function getWecomConfigApi(): Promise<WecomConfigVO> {
  const { data } = await http.get<WecomConfigVO>('/notification/wecom/config')
  return data!
}

/** 保存企业微信自建应用配置（Secret 加密存储） */
export async function saveWecomConfigApi(payload: WecomConfigSaveData): Promise<WecomConfigVO> {
  const { data } = await http.put<WecomConfigVO>('/notification/wecom/config', payload)
  return data!
}

/** 向指定已映射员工发送测试推送卡片 */
export async function testWecomSendApi(payload: WecomTestSendData): Promise<WecomTestSendResult> {
  const { data } = await http.post<WecomTestSendResult>('/notification/wecom/test-send', payload)
  return data!
}

/** 查询员工企微 UserID 映射列表 */
export async function getWecomUserMapsApi(
  params: WecomUserMapPageParam = {},
): Promise<PageResult<WecomUserMapVO>> {
  const { data } = await http.get<PageResult<WecomUserMapVO>>('/notification/wecom/user-maps', {
    params,
  })
  return data
}

/** 维护指定员工的企微 UserID 映射 */
export async function saveWecomUserMapApi(
  userId: string,
  payload: WecomUserMapSaveData,
): Promise<void> {
  await http.put<null>(`/notification/wecom/user-maps/${userId}`, payload)
}

/** 分页查询外部推送成功/跳过/失败诊断日志 */
export async function getDeliveryLogsApi(
  params: NotificationDeliveryLogPageParam,
): Promise<PageResult<NotificationDeliveryLogVO>> {
  const { data } = await http.get<PageResult<NotificationDeliveryLogVO>>(
    '/notification/delivery-logs',
    { params },
  )
  return data
}
