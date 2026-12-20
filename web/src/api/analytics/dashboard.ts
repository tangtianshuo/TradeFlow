/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（Analytics）四大经营面板（站群邮箱健康、获客首复漏斗、履约资金毛利、售后复购三口径归因）、受控下钻与快照重算接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 看板统一查询参数（服务端必按 SiteScopeService 求授权交集） */
export interface AnalyticsQueryParam {
  reportCurrency?: string
  startDate?: string
  endDate?: string
  timezone?: string
  siteIds?: string[]
  ownerIds?: string[]
}

/** 面板 1：站群与邮箱健康（实时聚合查询） */
export interface AnalyticsOpsHealthVO {
  publishedSiteCount: number
  pendingSiteCount: number
  expiringOrAbnormalCertCount: number
  unhealthyMailboxCount: number
  ambiguousMailCount: number
  /** 最早一条未处理异常的时间戳（暴露积压长尾，无异常时为 null） */
  earliestUnresolvedIssueAt: number | null
  earliestUnresolvedIssueSummary?: string | null
  computedAt?: number
}

/** 获客漏斗：首复时长统计（仅计入有可核实 first_response_at 的有效询盘） */
export interface AnalyticsFirstResponseMetrics {
  medianSec: number | null
  p95Sec: number | null
  overdueCount: number
  unrepliedCount: number
  verifiedRepliedCount: number
}

/** 获客漏斗左栏：买家询盘/订单可核实主来源（含显式 unknown 分组） */
export interface AnalyticsBuyerSourceItem {
  channel: string
  label: string
  inquiryCount: number
  validInquiryCount: number
  wonOrderCount: number
  orderBaseAmount?: number | null
}

/** 获客漏斗右栏：GSC 自然搜索页面聚合（独立口径，严禁与询盘分母混算） */
export interface AnalyticsGscMetricItem {
  siteId?: string | null
  siteName?: string | null
  pagePath?: string | null
  impressions: number
  clicks: number
  ctr: number
  avgPosition?: number | null
}

/** 面板 2：获客与首复漏斗（强制返回时区、统计区间与观察截止时刻） */
export interface AnalyticsFunnelVO {
  timezone: string
  startAt: number | string
  endAt: number | string
  cutoffAt: number | string
  totalInquiries: number
  validInquiries: number
  validRate: number
  quotedOpportunities: number
  quoteRate: number
  wonOrders: number
  winRate: number
  firstResponse: AnalyticsFirstResponseMetrics
  buyerSources: AnalyticsBuyerSourceItem[]
  gscMetrics: AnalyticsGscMetricItem[]
}

/** 面板 3：履约与资金毛利（本位币统一口径；无成本权限时成本毛利字段返回 null/省略） */
export interface AnalyticsFinanceVO {
  baseCurrency: string
  orderCount: number
  totalOrderBaseAmount: number
  standardSkuBaseAmount: number
  customOemBaseAmount: number
  deliveredBaseAmount: number
  netReceivedBaseAmount: number
  receivableDueBaseAmount: number
  receivableOverdueBaseAmount: number
  refundBaseAmount: number
  /** 仅当持有 order:cost:query 或 analytics:profit:query 时返回数值 */
  estimatedProfitBaseAmount?: number | null
  estimatedMarginRate?: number | null
  confirmedCostBaseAmount?: number | null
  estimatedCostBaseAmount?: number | null
  totalCostBaseAmount?: number | null
  costCompleteOrderCount?: number | null
  costCompletenessRate?: number | null
  confirmedCostRatio?: number | null
}

/** 面板 4：售后与复购三口径归因对比 */
export interface AnalyticsAfterSalesSummary {
  pendingCallbackCount: number
  openIssueCount: number
  avgResolveHours: number | null
  closeRate: number
}

export interface AnalyticsRepurchaseSummary {
  dueTaskCount: number
  manualTouchCount: number
  buyerReplyCount: number
  buyerReplyRate: number
  /** 口径 1：推荐直接促成复购（attribution_kind = 1） */
  directRepurchaseCount: number
  directRepurchaseBaseAmount?: number | null
  /** 口径 2：有推荐历史同期自然复购（attribution_kind = 2） */
  historicalAssistedNaturalCount: number
  historicalAssistedNaturalBaseAmount?: number | null
  /** 口径 3：无推荐纯自然复购（attribution_kind = 3） */
  pureOrganicRepurchaseCount: number
  pureOrganicRepurchaseBaseAmount?: number | null
}

export interface AnalyticsLifecycleVO {
  afterSales: AnalyticsAfterSalesSummary
  repurchase: AnalyticsRepurchaseSummary
}

/** 看板受控下钻指标标识 */
export const ANALYTICS_DRILLDOWN_METRIC = {
  OPS_SITE_CERT_ABNORMAL: 'OPS_SITE_CERT_ABNORMAL',
  OPS_MAILBOX_UNHEALTHY: 'OPS_MAILBOX_UNHEALTHY',
  OPS_MAIL_AMBIGUOUS: 'OPS_MAIL_AMBIGUOUS',
  FUNNEL_INQUIRY_TOTAL: 'FUNNEL_INQUIRY_TOTAL',
  FUNNEL_INQUIRY_VALID: 'FUNNEL_INQUIRY_VALID',
  FUNNEL_UNREPLIED: 'FUNNEL_UNREPLIED',
  FUNNEL_QUOTED_OPP: 'FUNNEL_QUOTED_OPP',
  FUNNEL_WON_ORDER: 'FUNNEL_WON_ORDER',
  FINANCE_ORDER: 'FINANCE_ORDER',
  FINANCE_RECEIVABLE_OVERDUE: 'FINANCE_RECEIVABLE_OVERDUE',
  FINANCE_REFUND: 'FINANCE_REFUND',
  LIFECYCLE_AFTER_SALES_OPEN: 'LIFECYCLE_AFTER_SALES_OPEN',
  LIFECYCLE_REPURCHASE_DIRECT: 'LIFECYCLE_REPURCHASE_DIRECT',
  LIFECYCLE_REPURCHASE_ASSISTED_ORGANIC: 'LIFECYCLE_REPURCHASE_ASSISTED_ORGANIC',
  LIFECYCLE_REPURCHASE_PURE_ORGANIC: 'LIFECYCLE_REPURCHASE_PURE_ORGANIC',
} as const

export type AnalyticsDrilldownMetricKey =
  (typeof ANALYTICS_DRILLDOWN_METRIC)[keyof typeof ANALYTICS_DRILLDOWN_METRIC]

export interface AnalyticsDrilldownParam extends AnalyticsQueryParam, Partial<PageParam> {
  metricKey: AnalyticsDrilldownMetricKey
  sourceChannel?: string
}

export interface AnalyticsDrilldownRowVO {
  recordId: string
  recordNo: string
  recordType: string
  siteId: string | null
  siteName?: string | null
  accountName?: string | null
  ownerName?: string | null
  statusLabel?: string | null
  currency?: string | null
  baseAmount?: number | null
  occurredAt: number | null
  extraSummary?: string | null
  routeName?: string | null
  routeQuery?: Record<string, string> | null
}

export interface AnalyticsSnapshotRebuildData {
  startDate: string
  endDate: string
  siteIds?: string[]
}

export interface AnalyticsSnapshotRebuildResult {
  taskId?: string
  idempotencyKey?: string
  rebuiltCount?: number
  message?: string
}

export const ANALYTICS_TIMEZONE_OPTIONS: readonly { value: string, label: string }[] = [
  { value: 'Asia/Shanghai', label: 'Asia/Shanghai (UTC+8)' },
  { value: 'UTC', label: 'UTC (标准协调时)' },
  { value: 'America/New_York', label: 'America/New_York (美东)' },
  { value: 'Europe/London', label: 'Europe/London (伦敦)' },
]

/** 判断权限集合是否具备成本与毛利查看权限 */
export function hasAnalyticsProfitAccess(permissions: readonly string[]): boolean {
  return (
    permissions.includes('order:cost:query')
    || permissions.includes('analytics:profit:query')
  )
}

/** 校验资金响应对象是否携带有效成本毛利指标（null/undefined 代表权限剥离或无权限） */
export function isFinanceProfitAvailable(
  finance: AnalyticsFinanceVO | null | undefined,
): boolean {
  if (!finance) {
    return false
  }
  return (
    finance.estimatedProfitBaseAmount != null
    || finance.totalCostBaseAmount != null
    || finance.costCompletenessRate != null
  )
}

/** 兼容 0~1 小数与 0~100 百分比的统一比率格式化 */
export function formatAnalyticsPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || Number.isNaN(Number(rate))) {
    return '-'
  }
  const num = Number(rate)
  const pct = Math.abs(num) <= 1 ? num * 100 : num
  return `${pct.toFixed(1)}%`
}

/** 首复时长（秒）友好格式化 */
export function formatResponseDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(Number(seconds))) {
    return '-'
  }
  const sec = Math.max(0, Math.round(Number(seconds)))
  if (sec < 60) {
    return `${sec} 秒`
  }
  if (sec < 3600) {
    return `${(sec / 60).toFixed(1)} 分钟`
  }
  return `${(sec / 3600).toFixed(1)} 小时`
}

/** 查询站群与邮箱健康总览 */
export async function getAnalyticsOpsHealthApi(
  params: AnalyticsQueryParam = {},
): Promise<AnalyticsOpsHealthVO> {
  const { data } = await http.get<AnalyticsOpsHealthVO>('/analytics/ops-health', { params })
  return data!
}

/** 查询获客漏斗、首复时长与双栏来源分布 */
export async function getAnalyticsFunnelApi(
  params: AnalyticsQueryParam = {},
): Promise<AnalyticsFunnelVO> {
  const { data } = await http.get<AnalyticsFunnelVO>('/analytics/funnel', { params })
  return data!
}

/** 查询履约成交、实收应收退款与权限受控毛利 */
export async function getAnalyticsFinanceApi(
  params: AnalyticsQueryParam = {},
): Promise<AnalyticsFinanceVO> {
  const { data } = await http.get<AnalyticsFinanceVO>('/analytics/finance', { params })
  return data!
}

/** 查询售后关闭率与复购三口径归因对比 */
export async function getAnalyticsLifecycleApi(
  params: AnalyticsQueryParam = {},
): Promise<AnalyticsLifecycleVO> {
  const { data } = await http.get<AnalyticsLifecycleVO>('/analytics/lifecycle', { params })
  return data!
}

/** 受控下钻分页查询源明细（严格受站点与成本权限过滤） */
export async function getAnalyticsDrilldownApi(
  params: AnalyticsDrilldownParam,
): Promise<PageResult<AnalyticsDrilldownRowVO>> {
  const { data } = await http.get<PageResult<AnalyticsDrilldownRowVO>>('/analytics/drilldown', {
    params,
  })
  return data
}

/** 手工触发日维度聚合快照重算 */
export async function rebuildAnalyticsSnapshotsApi(
  payload: AnalyticsSnapshotRebuildData,
): Promise<AnalyticsSnapshotRebuildResult> {
  const { data } = await http.post<AnalyticsSnapshotRebuildResult>(
    '/analytics/snapshots/rebuild',
    payload,
  )
  return data!
}
