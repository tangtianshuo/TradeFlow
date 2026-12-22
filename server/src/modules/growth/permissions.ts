/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）权限点代码注册表（共 25 项，接入方式见 docs/指南/新模块接入指南.md）
 */
import type { PermissionPoint } from '../system/permissions'

/**
 * growth 模块权限点常量：Controller 与业务校验统一引用常量而非裸字符串。
 */
export const GROWTH_PERMISSION_CODES = {
  PROSPECT_SETTINGS: 'growth:prospect:settings',
  PROSPECT_FOLLOW: 'growth:prospect:follow',
  PROSPECT_QUOTE: 'growth:prospect:quote',
  PROSPECT_METRICS: 'growth:prospect:metrics',
  PROSPECT_LETTER: 'growth:prospect:letter',
  PROSPECT_HUNTER: 'growth:prospect:hunter',
  PROSPECT_ACCEPT: 'growth:prospect:accept',
  PROSPECT_QUERY: 'growth:prospect:query',
  PROSPECT_RUN: 'growth:prospect:run',
  PROSPECT_IMPORT: 'growth:prospect:import',
  PROSPECT_REVIEW: 'growth:prospect:review',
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
  BOARD_QUERY: 'growth:board:query',
  BOARD_SYNC: 'growth:board:sync',
} as const

/** growth 模块注册名（权限串首段须与之相等，注册表启动期校验） */
export const GROWTH_MODULE_NAME = 'growth'

/** growth 模块全量权限点清单（25 项） */
export const GROWTH_PERMISSIONS: readonly PermissionPoint[] = [
  { code: GROWTH_PERMISSION_CODES.PROSPECT_SETTINGS, label: '管理全站获客密钥及 AI 回复分析' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_FOLLOW, label: '智能跟单与回复研判' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_QUOTE, label: '智能报价与自动转询盘' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_METRICS, label: '本站获客转化与成本汇总' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_LETTER, label: '采购开发信起草与审核' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_HUNTER, label: '采购联系人查询与邮箱验证（Hunter 扣点）' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_ACCEPT, label: '潜客加入 CRM' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_QUERY, label: '获客中心与采购证据查询' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_RUN, label: '发起获客任务（含网页搜索扣点）' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_IMPORT, label: '允许美国进口数据扣点' },
  { code: GROWTH_PERMISSION_CODES.PROSPECT_REVIEW, label: '潜客审核与备注' },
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
  { code: GROWTH_PERMISSION_CODES.BOARD_QUERY, label: '获客看板（公共采购趋势）查询' },
  { code: GROWTH_PERMISSION_CODES.BOARD_SYNC, label: '获客看板数据手动同步' },
]
