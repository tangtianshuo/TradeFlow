/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板域 DTO 集：四面板出参契约（与 web/src/api/analytics/dashboard.ts 镜像同步维护）、查询与下钻入参
 */
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import type { TransformFnParams } from 'class-transformer'
import { IsArray, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Matches } from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * 查询串 ID 数组归一：兼容单值、逗号串与 axios 默认的 siteIds[]=a 重复键形态。
 * 注意 axios 1.x 默认把数组序列化为 siteIds[]=a&siteIds[]=b，Express simple 解析器下
 * 键名为字面量 'siteIds[]'，因此 DTO 同时声明两种属性并在服务层合并。
 */
function normalizeUuidArray({ value }: TransformFnParams): string[] | undefined {
  if (value === undefined || value === null || value === '')
    return undefined
  const rawItems = Array.isArray(value) ? value : [value]
  const cleaned = rawItems
    .flatMap(item => String(item).split(','))
    .map(item => item.trim())
    .filter(item => item !== '')
  return cleaned.length > 0 ? cleaned : undefined
}

// ===== 出参契约（与前端 api/analytics/dashboard.ts 逐字段对齐） =====

/** 面板 1：站群与邮箱健康（实时聚合查询） */
export interface AnalyticsOpsHealthVo {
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
export interface AnalyticsFirstResponseMetricsVo {
  medianSec: number | null
  p95Sec: number | null
  overdueCount: number
  unrepliedCount: number
  verifiedRepliedCount: number
}

/** 获客漏斗左栏：买家询盘/订单可核实主来源（含显式 unknown 分组） */
export interface AnalyticsBuyerSourceItemVo {
  channel: string
  label: string
  inquiryCount: number
  validInquiryCount: number
  wonOrderCount: number
  orderBaseAmount?: number | null
}

/** 获客漏斗右栏：GSC 自然搜索页面聚合（独立口径，严禁与询盘分母混算） */
export interface AnalyticsGscMetricItemVo {
  siteId?: string | null
  siteName?: string | null
  pagePath?: string | null
  impressions: number
  clicks: number
  ctr: number
  avgPosition?: number | null
}

/** 面板 2：获客与首复漏斗（强制返回时区、统计区间与观察截止时刻） */
export interface AnalyticsFunnelVo {
  timezone: string
  startAt: number
  endAt: number
  cutoffAt: number
  totalInquiries: number
  validInquiries: number
  validRate: number
  quotedOpportunities: number
  quoteRate: number
  wonOrders: number
  winRate: number
  firstResponse: AnalyticsFirstResponseMetricsVo
  buyerSources: AnalyticsBuyerSourceItemVo[]
  gscMetrics: AnalyticsGscMetricItemVo[]
}

/** 面板 3：履约与资金毛利（本位币统一口径；无成本权限时成本毛利字段返回 null/省略） */
export interface AnalyticsFinanceVo {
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
export interface AnalyticsAfterSalesSummaryVo {
  pendingCallbackCount: number
  openIssueCount: number
  avgResolveHours: number | null
  closeRate: number
}

export interface AnalyticsRepurchaseSummaryVo {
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

export interface AnalyticsLifecycleVo {
  afterSales: AnalyticsAfterSalesSummaryVo
  repurchase: AnalyticsRepurchaseSummaryVo
}

/** 看板受控下钻明细行 */
export interface AnalyticsDrilldownRowVo {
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

/** 手工触发日聚合快照重算结果 */
export interface AnalyticsSnapshotRebuildResultVo {
  /** 预留：切异步 Outbox 模式时返回任务 ID */
  taskId?: string
  /** 预留：切异步 Outbox 模式时返回幂等键 */
  idempotencyKey?: string
  rebuiltCount?: number
  message?: string
}

// ===== 入参 DTO =====

export class AnalyticsQueryDto {
  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  reportCurrency?: string

  @ApiPropertyOptional({ description: '开始日期（含，YYYY-MM-DD，按统计时区切日）', example: '2026-12-01' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '开始日期必须为 YYYY-MM-DD 格式' })
  startDate?: string

  @ApiPropertyOptional({ description: '结束日期（含，YYYY-MM-DD，按统计时区切日）', example: '2026-12-11' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '结束日期必须为 YYYY-MM-DD 格式' })
  endDate?: string

  @ApiPropertyOptional({ description: '统计时区（IANA 名称，默认 Asia/Shanghai）', example: 'Asia/Shanghai' })
  @IsOptional()
  @IsString()
  @MaxLength(64, { message: '统计时区标识不能超过 64 字' })
  timezone?: string

  @ApiPropertyOptional({ description: '站点 ID 过滤（服务端必与授权范围求交集）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '站点过滤必须为数组' })
  @IsUUID('4', { each: true, message: '站点 ID 必须为合法 UUID' })
  siteIds?: string[]

  /** 兼容 axios 默认 siteIds[]=a 序列化的镜像属性（Express simple 解析器下的字面量键，服务层合并） */
  @ApiPropertyOptional({ description: '站点 ID 过滤（axios siteIds[] 形态兼容位）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '站点过滤必须为数组' })
  @IsUUID('4', { each: true, message: '站点 ID 必须为合法 UUID' })
  'siteIds[]'?: string[]

  @ApiPropertyOptional({ description: '负责人 ID 过滤（服务端必与数据范围求交集）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '负责人过滤必须为数组' })
  @IsUUID('4', { each: true, message: '负责人 ID 必须为合法 UUID' })
  ownerIds?: string[]

  /** 兼容 axios 默认 ownerIds[]=a 序列化的镜像属性（服务层合并） */
  @ApiPropertyOptional({ description: '负责人 ID 过滤（axios ownerIds[] 形态兼容位）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '负责人过滤必须为数组' })
  @IsUUID('4', { each: true, message: '负责人 ID 必须为合法 UUID' })
  'ownerIds[]'?: string[]
}

export class AnalyticsDrilldownDto extends PageParamDto {
  @IsOptional()
  @Matches(/^[A-Z]{3}$/)
  reportCurrency?: string

  @ApiPropertyOptional({ description: '下钻指标标识（ANALYTICS_DRILLDOWN_METRIC 取值）' })
  @IsString({ message: '下钻指标标识必须为字符串' })
  @IsNotEmpty({ message: '下钻指标标识不能为空' })
  @MaxLength(64, { message: '下钻指标标识不能超过 64 字' })
  metricKey!: string

  @ApiPropertyOptional({ description: '来源渠道过滤（仅询盘类指标生效）' })
  @IsOptional()
  @IsString()
  @MaxLength(64, { message: '来源渠道不能超过 64 字' })
  sourceChannel?: string

  @ApiPropertyOptional({ description: '开始日期（含，YYYY-MM-DD）' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '开始日期必须为 YYYY-MM-DD 格式' })
  startDate?: string

  @ApiPropertyOptional({ description: '结束日期（含，YYYY-MM-DD）' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '结束日期必须为 YYYY-MM-DD 格式' })
  endDate?: string

  @ApiPropertyOptional({ description: '统计时区（IANA 名称，默认 Asia/Shanghai）' })
  @IsOptional()
  @IsString()
  @MaxLength(64, { message: '统计时区标识不能超过 64 字' })
  timezone?: string

  @ApiPropertyOptional({ description: '站点 ID 过滤（服务端必与授权范围求交集）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '站点过滤必须为数组' })
  @IsUUID('4', { each: true, message: '站点 ID 必须为合法 UUID' })
  siteIds?: string[]

  /** 兼容 axios 默认 siteIds[]=a 序列化的镜像属性（服务层合并） */
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '站点过滤必须为数组' })
  @IsUUID('4', { each: true, message: '站点 ID 必须为合法 UUID' })
  'siteIds[]'?: string[]

  @ApiPropertyOptional({ description: '负责人 ID 过滤（服务端必与数据范围求交集）', type: [String] })
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '负责人过滤必须为数组' })
  @IsUUID('4', { each: true, message: '负责人 ID 必须为合法 UUID' })
  ownerIds?: string[]

  /** 兼容 axios 默认 ownerIds[]=a 序列化的镜像属性（服务层合并） */
  @IsOptional()
  @Transform(normalizeUuidArray)
  @IsArray({ message: '负责人过滤必须为数组' })
  @IsUUID('4', { each: true, message: '负责人 ID 必须为合法 UUID' })
  'ownerIds[]'?: string[]
}

export class AnalyticsSnapshotRebuildDto {
  @ApiPropertyOptional({ description: '重算开始日期（含，YYYY-MM-DD）', example: '2026-12-01' })
  @Matches(DATE_PATTERN, { message: '开始日期必须为 YYYY-MM-DD 格式' })
  startDate!: string

  @ApiPropertyOptional({ description: '重算结束日期（含，YYYY-MM-DD）' })
  @Matches(DATE_PATTERN, { message: '结束日期必须为 YYYY-MM-DD 格式' })
  endDate!: string

  @ApiPropertyOptional({ description: '站点 ID 过滤（缺省为授权范围内全部站点）', type: [String] })
  @IsOptional()
  @IsArray({ message: '站点过滤必须为数组' })
  @IsUUID('4', { each: true, message: '站点 ID 必须为合法 UUID' })
  siteIds?: string[]
}
