/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（analytics）模块权限点登记：覆盖面板查询、受控下钻、成本毛利开关与快照重算
 */
import type { PermissionPoint } from '../system/permissions'

export const ANALYTICS_MODULE_NAME = 'analytics'

export const ANALYTICS_PERMISSION_CODES = {
  // ===== 经营看板（4） =====
  DASHBOARD_QUERY: 'analytics:dashboard:query',
  DASHBOARD_DRILLDOWN: 'analytics:dashboard:drilldown',
  PROFIT_QUERY: 'analytics:profit:query',
  SNAPSHOT_REBUILD: 'analytics:snapshot:rebuild',
} as const

export const ANALYTICS_PERMISSIONS: readonly PermissionPoint[] = [
  { code: ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY, label: '经营看板指标查询' },
  { code: ANALYTICS_PERMISSION_CODES.DASHBOARD_DRILLDOWN, label: '看板明细下钻查看' },
  { code: ANALYTICS_PERMISSION_CODES.PROFIT_QUERY, label: '看板成本与毛利指标查看' },
  { code: ANALYTICS_PERMISSION_CODES.SNAPSHOT_REBUILD, label: '聚合快照重算' },
]
