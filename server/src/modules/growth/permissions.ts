/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）权限点代码注册表（共 12 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * growth 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const GROWTH_PERMISSION_CODES = {
  CAMPAIGN_QUERY: 'growth:campaign:query',
  CAMPAIGN_CREATE: 'growth:campaign:create',
  CAMPAIGN_UPDATE: 'growth:campaign:update',
  AI_QUERY: 'growth:ai:query',
  AI_GENERATE: 'growth:ai:generate',
  AI_EDIT: 'growth:ai:edit',
  AI_APPLY: 'growth:ai:apply',
  AI_MANAGE: 'growth:ai:manage',
  GSC_QUERY: 'growth:gsc:query',
  GSC_MANAGE: 'growth:gsc:manage',
  GSC_SYNC: 'growth:gsc:sync',
  GSC_TODO_UPDATE: 'growth:gsc:todo-update',
} as const

/** growth 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const GROWTH_MODULE_NAME = 'growth'

/** growth 模块全量权限点清单（12 项） */
export const GROWTH_PERMISSIONS: readonly PermissionPoint[] = [
  { code: GROWTH_PERMISSION_CODES.CAMPAIGN_QUERY, label: '推广活动与归因查询' },
  { code: GROWTH_PERMISSION_CODES.CAMPAIGN_CREATE, label: '推广活动与链接新增' },
  { code: GROWTH_PERMISSION_CODES.CAMPAIGN_UPDATE, label: '推广活动修改' },
  { code: GROWTH_PERMISSION_CODES.AI_QUERY, label: 'AI 草稿查询' },
  { code: GROWTH_PERMISSION_CODES.AI_GENERATE, label: 'AI 草稿生成' },
  { code: GROWTH_PERMISSION_CODES.AI_EDIT, label: 'AI 草稿人工编辑' },
  { code: GROWTH_PERMISSION_CODES.AI_APPLY, label: 'AI 草稿采纳发布' },
  { code: GROWTH_PERMISSION_CODES.AI_MANAGE, label: 'AI 模型配置管理' },
  { code: GROWTH_PERMISSION_CODES.GSC_QUERY, label: 'GSC 数据与待办查询' },
  { code: GROWTH_PERMISSION_CODES.GSC_MANAGE, label: 'GSC 站点授权管理' },
  { code: GROWTH_PERMISSION_CODES.GSC_SYNC, label: 'GSC 手动触发同步' },
  { code: GROWTH_PERMISSION_CODES.GSC_TODO_UPDATE, label: 'SEO 优化待办处理' },
]
