/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（notification）权限点代码注册表（共 2 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * notification 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const NOTIFICATION_PERMISSION_CODES = {
  CHANNEL_QUERY: 'notification:channel:query',
  CHANNEL_MANAGE: 'notification:channel:manage',
} as const

/** notification 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const NOTIFICATION_MODULE_NAME = 'notification'

/** notification 模块全量权限点清单（2 项） */
export const NOTIFICATION_PERMISSIONS: readonly PermissionPoint[] = [
  { code: NOTIFICATION_PERMISSION_CODES.CHANNEL_QUERY, label: '通知渠道与日志查询' },
  { code: NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE, label: '企微配置、映射与测试推送' },
]
