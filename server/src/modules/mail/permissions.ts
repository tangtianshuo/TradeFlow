/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件中心（mail）模块权限点登记：覆盖物理邮箱、收件路由与品牌发信身份、业务邮件、授权群发与抑制名单
 */
import type { PermissionPoint } from '../system/permissions'

export const MAIL_MODULE_NAME = 'mail'

export const MAIL_PERMISSION_CODES = {
  // ===== 物理邮箱（2） =====
  MAILBOX_QUERY: 'mail:mailbox:query',
  MAILBOX_MANAGE: 'mail:mailbox:manage',

  // ===== 路由身份（2） =====
  ROUTE_QUERY: 'mail:route:query',
  ROUTE_MANAGE: 'mail:route:manage',

  // ===== 业务邮件（4） =====
  MESSAGE_QUERY: 'mail:message:query',
  MESSAGE_SEND: 'mail:message:send',
  MESSAGE_TRIAGE: 'mail:message:triage',
  MESSAGE_RESOLVE_UNKNOWN: 'mail:message:resolve-unknown',

  // ===== 授权群发（2） =====
  CAMPAIGN_QUERY: 'mail:campaign:query',
  CAMPAIGN_SEND: 'mail:campaign:send',

  // ===== 抑制名单（2） =====
  SUPPRESSION_QUERY: 'mail:suppression:query',
  SUPPRESSION_MANAGE: 'mail:suppression:manage',
} as const

export const MAIL_PERMISSIONS: readonly PermissionPoint[] = [
  { code: MAIL_PERMISSION_CODES.MAILBOX_QUERY, label: '邮箱健康与配置查询' },
  { code: MAIL_PERMISSION_CODES.MAILBOX_MANAGE, label: '物理邮箱与凭据管理' },

  { code: MAIL_PERMISSION_CODES.ROUTE_QUERY, label: '收件路由查询' },
  { code: MAIL_PERMISSION_CODES.ROUTE_MANAGE, label: '收件路由与品牌发信管理' },

  { code: MAIL_PERMISSION_CODES.MESSAGE_QUERY, label: '业务邮件查询' },
  { code: MAIL_PERMISSION_CODES.MESSAGE_SEND, label: '品牌邮件发送与撤回' },
  { code: MAIL_PERMISSION_CODES.MESSAGE_TRIAGE, label: '待归站歧义认领' },
  { code: MAIL_PERMISSION_CODES.MESSAGE_RESOLVE_UNKNOWN, label: '未知投递结果核查' },

  { code: MAIL_PERMISSION_CODES.CAMPAIGN_QUERY, label: '群发批次查询' },
  { code: MAIL_PERMISSION_CODES.CAMPAIGN_SEND, label: '群发创建与取消' },

  { code: MAIL_PERMISSION_CODES.SUPPRESSION_QUERY, label: '抑制名单查询' },
  { code: MAIL_PERMISSION_CODES.SUPPRESSION_MANAGE, label: '抑制名单维护' },
]
