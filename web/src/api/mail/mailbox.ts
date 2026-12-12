/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（Mail）物理邮箱配置、连通性探测、站点别名路由与品牌发信身份接口封装
 */
import { http } from '@/api/http'

export interface MailStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

/** 物理邮箱健康状态：0=待检，1=正常，2=凭据错，3=限额或超时 */
export const MAIL_HEALTH_STATUS = {
  PENDING: 0,
  HEALTHY: 1,
  CREDENTIAL_ERROR: 2,
  RATE_OR_TIMEOUT: 3,
} as const

export type MailHealthStatus = (typeof MAIL_HEALTH_STATUS)[keyof typeof MAIL_HEALTH_STATUS]

export function getMailboxHealthMeta(status: number | undefined): MailStatusMeta {
  switch (status) {
    case MAIL_HEALTH_STATUS.PENDING:
      return { label: '待检测', tagType: 'info' }
    case MAIL_HEALTH_STATUS.HEALTHY:
      return { label: '连接正常', tagType: 'success' }
    case MAIL_HEALTH_STATUS.CREDENTIAL_ERROR:
      return { label: '凭据异常', tagType: 'danger' }
    case MAIL_HEALTH_STATUS.RATE_OR_TIMEOUT:
      return { label: '限额/超时', tagType: 'warning' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 收件路由类型：1=独立主箱，2=共箱别名 */
export const MAIL_ROUTE_TYPE = {
  DEDICATED: 1,
  SHARED_ALIAS: 2,
} as const

export type MailRouteType = (typeof MAIL_ROUTE_TYPE)[keyof typeof MAIL_ROUTE_TYPE]

export const MAIL_ROUTE_TYPE_OPTIONS: readonly { value: MailRouteType, label: string }[] = [
  { value: MAIL_ROUTE_TYPE.DEDICATED, label: '独立主箱' },
  { value: MAIL_ROUTE_TYPE.SHARED_ALIAS, label: '共箱别名' },
]

export function getRouteTypeLabel(routeType: number | undefined): string {
  const matched = MAIL_ROUTE_TYPE_OPTIONS.find(item => item.value === routeType)
  return matched ? matched.label : '-'
}

export interface MailMailboxVO {
  id: string
  name: string
  emailAddress: string
  imapHost: string
  imapPort: number
  imapTls: boolean
  smtpHost: string
  smtpPort: number
  smtpTls: boolean
  username: string
  hasCredentials?: boolean
  syncSentEnabled: boolean
  initialLookbackDays: number
  healthStatus: MailHealthStatus
  consecutiveErrors: number
  lastSyncedAt: number | null
  lastError: string | null
  isEnabled: boolean
  createTime: number
}

export interface MailMailboxSaveData {
  name: string
  emailAddress: string
  imapHost: string
  imapPort: number
  imapTls: boolean
  smtpHost: string
  smtpPort: number
  smtpTls: boolean
  username: string
  /** 仅写入/修改凭据时传递，接口永不回显明文 */
  passwordOrToken?: string
  syncSentEnabled: boolean
  initialLookbackDays: number
  isEnabled: boolean
}

export interface MailMailboxTestResult {
  imapOk: boolean
  smtpOk: boolean
  imapMessage: string
  smtpMessage: string
}

export interface MailRouteRuleVO {
  id: string
  mailboxId: string
  mailboxEmail?: string
  siteId: string
  siteName?: string
  recipientAddress: string
  routeType: MailRouteType
  defaultOwnerId: string | null
  defaultOwnerName?: string | null
  isEnabled: boolean
  createTime: number
}

export interface MailRouteBatchBindItem {
  mailboxId: string
  siteId: string
  recipientAddress: string
  routeType: MailRouteType
  defaultOwnerId?: string
  isEnabled?: boolean
}

export interface MailRouteBatchBindResult {
  boundCount: number
  conflicts: { recipientAddress: string, conflictSiteName: string, reason: string }[]
}

export interface MailSenderIdentityVO {
  id: string
  siteId: string
  siteName?: string
  mailboxId: string
  mailboxEmail?: string
  displayName: string
  fromEmail: string
  replyToEmail: string
  isDefault: boolean
  isVerified: boolean
  createTime: number
}

export interface MailSenderIdentityCreateData {
  siteId: string
  mailboxId: string
  displayName: string
  fromEmail: string
  replyToEmail: string
  isDefault?: boolean
}

/** 获取物理邮箱列表与健康概览 */
export async function getMailboxesApi(
  params: { keyword?: string, healthStatus?: MailHealthStatus } = {},
): Promise<MailMailboxVO[]> {
  const { data } = await http.get<MailMailboxVO[]>('/mail/mailboxes', { params })
  return data!
}

/** 创建物理邮箱 */
export async function createMailboxApi(payload: MailMailboxSaveData): Promise<MailMailboxVO> {
  const { data } = await http.post<MailMailboxVO>('/mail/mailboxes', payload)
  return data!
}

/** 更新物理邮箱配置 */
export async function updateMailboxApi(
  id: string,
  payload: Partial<MailMailboxSaveData>,
): Promise<void> {
  await http.put<null>(`/mail/mailboxes/${id}`, payload)
}

/** 测试 IMAP 与 SMTP 连通性 */
export async function testMailboxConnectionApi(id: string): Promise<MailMailboxTestResult> {
  const { data } = await http.post<MailMailboxTestResult>(`/mail/mailboxes/${id}/test-connection`)
  return data!
}

/** 手动触发增量 IMAP 同步 */
export async function syncMailboxNowApi(id: string): Promise<void> {
  await http.post<null>(`/mail/mailboxes/${id}/sync-now`)
}

/** 查询站点收件路由规则 */
export async function getMailRoutesApi(
  params: { mailboxId?: string, siteId?: string } = {},
): Promise<MailRouteRuleVO[]> {
  const { data } = await http.get<MailRouteRuleVO[]>('/mail/routes', { params })
  return data!
}

/** 批量绑定物理邮箱与站点别名路由（含冲突检测） */
export async function batchBindMailRoutesApi(
  items: MailRouteBatchBindItem[],
): Promise<MailRouteBatchBindResult> {
  const { data } = await http.post<MailRouteBatchBindResult>('/mail/routes/batch-bind', { items })
  return data!
}

/** 删除站点收件路由 */
export async function deleteMailRouteApi(id: string): Promise<void> {
  await http.delete<null>(`/mail/routes/${id}`)
}

/** 查询站点品牌发信身份 */
export async function getSenderIdentitiesApi(
  params: { siteId?: string, mailboxId?: string } = {},
): Promise<MailSenderIdentityVO[]> {
  const { data } = await http.get<MailSenderIdentityVO[]>('/mail/sender-identities', { params })
  return data!
}

/** 新增站点品牌发信身份 */
export async function createSenderIdentityApi(
  payload: MailSenderIdentityCreateData,
): Promise<MailSenderIdentityVO> {
  const { data } = await http.post<MailSenderIdentityVO>('/mail/sender-identities', payload)
  return data!
}
