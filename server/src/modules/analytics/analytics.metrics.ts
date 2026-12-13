/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板指标口径常量：下钻指标标识、状态中文标签、路由映射与跨模块成本权限串
 */

/** order 模块成本查询权限串（order 模块接入后由其注册表登记；看板毛利开关与其 OR 语义） */
export const ANALYTICS_ORDER_COST_PERMISSION = 'order:cost:query'

/** 获客漏斗「已报价商机」阶段集合（QUOTED / NEGOTIATING / WON，不含丢单） */
export const ANALYTICS_QUOTED_STAGES: readonly number[] = [
  2, // CRM_OPPORTUNITY_STAGE.QUOTED
  3, // CRM_OPPORTUNITY_STAGE.NEGOTIATING
  4, // CRM_OPPORTUNITY_STAGE.WON
]

/** 下钻指标标识全集（与 web 端 ANALYTICS_DRILLDOWN_METRIC 镜像同步维护） */
export const ANALYTICS_DRILLDOWN_METRIC_KEYS: readonly string[] = [
  'OPS_SITE_CERT_ABNORMAL',
  'OPS_MAILBOX_UNHEALTHY',
  'OPS_MAIL_AMBIGUOUS',
  'FUNNEL_INQUIRY_TOTAL',
  'FUNNEL_INQUIRY_VALID',
  'FUNNEL_UNREPLIED',
  'FUNNEL_QUOTED_OPP',
  'FUNNEL_WON_ORDER',
  'FINANCE_ORDER',
  'FINANCE_RECEIVABLE_OVERDUE',
  'FINANCE_REFUND',
  'LIFECYCLE_AFTER_SALES_OPEN',
  'LIFECYCLE_REPURCHASE_DIRECT',
  'LIFECYCLE_REPURCHASE_ASSISTED_ORGANIC',
  'LIFECYCLE_REPURCHASE_PURE_ORGANIC',
]

/** 下钻行前端路由名（页面找不到时前端下钻抽屉自行按指标兜底跳转） */
export const ANALYTICS_DRILLDOWN_ROUTE_NAMES = {
  SITE_DOMAIN: 'CmsSite',
  MATCH_REVIEW: 'CrmInquiry',
  INQUIRY: 'CrmInquiry',
  OPPORTUNITY: 'CrmAccount',
  AFTER_SALES: 'CrmLifecycle',
  REPURCHASE: 'CrmLifecycle',
  FINANCE_ORDER: 'OrderSales',
  FINANCE_RECEIVABLE_OVERDUE: 'OrderSales',
  FINANCE_REFUND: 'OrderSales',
} as const

/** TLS 证书状态下中文标签（2=即将到期，3=异常） */
export const ANALYTICS_TLS_STATUS_LABELS: Record<number, string> = {
  2: '证书即将到期',
  3: '证书异常',
}

/** 询盘有效性状态中文标签 */
export const ANALYTICS_VALIDITY_STATUS_LABELS: Record<number, string> = {
  0: '待判定',
  1: '有效',
  2: '无效',
  3: '重复',
}

/** 商机阶段中文标签 */
export const ANALYTICS_OPPORTUNITY_STAGE_LABELS: Record<number, string> = {
  0: '待确认',
  1: '需求确认',
  2: '已报价',
  3: '谈判中',
  4: '成交',
  5: '丢单',
}

/** 售后问题状态中文标签 */
export const ANALYTICS_AFTER_SALES_ISSUE_STATUS_LABELS: Record<number, string> = {
  0: '待处理',
  1: '处理中',
  2: '已解决',
  3: '已关闭',
}

/** 复购归因口径中文标签 */
export const ANALYTICS_REPURCHASE_KIND_LABELS: Record<number, string> = {
  1: '推荐直接促成复购',
  2: '有推荐历史同期自然复购',
  3: '无推荐纯自然复购',
}
