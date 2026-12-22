/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板六端点 DTO 契约与 VO 镜像（获客看板设计 §六）：校验失败文案一律中文，时间戳一律 epoch 毫秒
 */
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

// ———————— 入参 DTO ————————

export class BoardOverviewDto {
  @IsOptional()
  @Matches(/^\d{8}(,\d{8}){0,19}$/, { message: '请选择最多 20 个八位 CPV 分类码' })
  cpv?: string

  @IsOptional()
  @IsIn(['exact', 'tree'])
  match?: 'exact' | 'tree'

  @IsOptional()
  @IsIn(['1'])
  cpvStats?: string

  @IsOptional()
  @Matches(/^\d{2}$/, { message: '请输入两位 CPV 大类码' })
  division?: string

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: '开始月份格式应为 YYYY-MM' })
  fromMonth?: string

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: '结束月份格式应为 YYYY-MM' })
  toMonth?: string

  @ApiPropertyOptional({ description: '趋势跨度（自然月数，快照窗口白名单切片）', default: 12, enum: [3, 6, 12] })
  @IsOptional()
  @Type(() => Number)
  @IsIn([3, 6, 12], { message: '趋势跨度仅支持 3 / 6 / 12 个月' })
  months = 12

  @ApiPropertyOptional({ description: '来源过滤（逗号分隔 dataset code，缺省全源）' })
  @IsOptional()
  @Matches(/^[a-z0-9][a-z0-9,-]{0,255}$/, { message: '来源编码格式不正确' })
  sources?: string
}

export class BoardDrillDto {
  @ApiPropertyOptional({ description: '买方名 / 标题词检索' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(120, { message: '关键词长度不能超过 120' })
  keyword?: string

  @ApiPropertyOptional({ description: '来源 dataset code' })
  @IsOptional()
  @Matches(/^[a-z0-9][a-z0-9-]{1,63}$/, { message: '来源编码格式不正确' })
  sourceCode?: string

  @ApiPropertyOptional({ description: '分类码（平台 8 位精确等值检索；品类组钻取传代表原码）' })
  @IsOptional()
  @Matches(/^\d{6,8}$/, { message: '分类码为 6-8 位数字（平台 8 位精确等值检索）' })
  categoryCode?: string

  @ApiPropertyOptional({ description: '开始日期（ISO 8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '开始日期格式不正确' })
  dateFrom?: string

  @ApiPropertyOptional({ description: '结束日期（ISO 8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '结束日期格式不正确' })
  dateTo?: string

  @ApiPropertyOptional({ description: '平台游标原样透传' })
  @IsOptional()
  @IsString({ message: '游标必须为字符串' })
  @MaxLength(512, { message: '游标长度不能超过 512' })
  cursor?: string

  @ApiPropertyOptional({ description: '每页条数（5-20，控深翻页暴露面）', default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'pageSize 必须为整数' })
  @Min(5, { message: 'pageSize 不能小于 5' })
  @Max(20, { message: 'pageSize 不能大于 20（钻取限 ≤20，控深翻页暴露面）' })
  pageSize = 20
}

export class BoardSyncTriggerDto {
  @ApiPropertyOptional({ description: '来源 dataset code（缺省 = 全部启用来源 + 授标环）' })
  @IsOptional()
  @Matches(/^[a-z0-9][a-z0-9-]{1,63}$/, { message: '来源编码格式不正确' })
  sourceCode?: string

  @ApiPropertyOptional({ description: '同步窗口开始日期（补数场景，ISO 8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '窗口开始日期格式不正确' })
  dateFrom?: string

  @ApiPropertyOptional({ description: '同步窗口结束日期（补数场景，ISO 8601）' })
  @IsOptional()
  @IsISO8601({}, { message: '窗口结束日期格式不正确' })
  dateTo?: string
}

export class BoardSyncLogPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '来源码过滤（授标环传 ALL）' })
  @IsOptional()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/, { message: '来源码格式不正确' })
  sourceCode?: string
}

// ———————— 出参 VO 镜像 ————————

export interface BoardLicenseItem {
  name: string
  url: string | null
  publisher: string | null
}

/** 公共口径元数据（全部查询端点出参首键，防口径漂移） */
export interface BoardMetaVo {
  windowStart: string
  windowEnd: string
  dataStatus: 'ok' | 'partial' | 'never_synced' | 'not_configured'
  /** 最新 success sync_log（epoch 毫秒） */
  lastSyncedAt: number | null
  /** 许可署名（页脚硬义务渲染） */
  attribution: string | null
  license: BoardLicenseItem[]
  snapshotVersion: string | null
}

/** 来源多选选项清单（快照同步过的来源才出现） */
export interface BoardSourceSummaryVo {
  sourceCode: string
  label: string
  countryLabel: string
  countryName: string
  license: string
  windowRows: number
  syncStatus: 'success' | 'partial' | 'failed' | 'none'
  lastSyncedAt: number | null
}

export interface BoardOverviewMetaVo extends BoardMetaVo {
  availableFrom?: string
  availableTo?: string
  divisionCounts?: Record<string, number>
  sources: BoardSourceSummaryVo[]
}

export interface BoardKpiNumberVo {
  value: number
  note: string
}

export interface BoardProcessTotalVo {
  value: number
  note: string
  excludedNoDate: { count: number, pct: number | null }
}

export interface BoardAmountPoolVo {
  /** 主币种（金额合计最大的币种；绝不跨币种累加的正面表达） */
  primary: { currency: string, total: number } | null
  currencyCount: number
  missingPct: number | null
  note: string
}

export interface BoardCategoryRankItemVo {
  dimKey: string
  scheme: string
  division: string
  processCount: number
  awardCount: number
  mom: { pct: number | null, dir: 'up' | 'down' | 'none', basis: string }
  /** 品类桶聚合期保留的完整原码样本（钻取代表码唯一归源依据，见设计 §六②） */
  sampleCodes: string[]
}

export interface BoardHeatmapVo {
  rows: { key: string, label?: string }[]
  cols: { code: string, label: string, countryLabel: string }[]
  cells: { rowKey: string, colCode: string, count: number, rowShare: number }[]
  mode: 'rowShare'
}

export interface BoardPartyTopItemVo {
  name: string
  processCount: number
  awardCount: number
  recent3mCount: number
  lastActivityMonth: string
}

export interface BoardHealthItemVo {
  sourceCode: string
  label: string
  countryLabel: string
  status: 'good' | 'stale' | 'failed' | 'running'
  lastSyncAt: number | null
  windowRows: number
  amountMissingPct: number | null
  license: string
  snapshotVersion: string | null
}

export interface BoardOverviewVo {
  cpvIncomplete?: boolean
  cpvStats?: { code: string, source: string, n: number, latest: string }[]
  breakdown?: {
    sourceCode: string
    dateFrom: string
    dateTo: string
    count: number
    qualifying: number
    items?: { code: string, count: number }[]
    sampleCode?: string
  }[]
  meta: BoardOverviewMetaVo
  kpi: {
    processTotal: BoardProcessTotalVo
    qualifyingPool: BoardKpiNumberVo
    awardTotal: BoardKpiNumberVo
    amountPool: BoardAmountPoolVo
    activeBuyers: BoardKpiNumberVo
    filteredSuppliers: BoardKpiNumberVo
  }
  monthlyTrend: {
    months: string[]
    series: { sourceCode: string, label: string, values: number[] }[]
    total: number[]
    excludedNoDate: { count: number, pct: number | null }
  }
  awardTrend: { months: string[], values: number[] }
  categoryRank: BoardCategoryRankItemVo[]
  heatmap: BoardHeatmapVo
  buyerTop: BoardPartyTopItemVo[]
  supplierTop: BoardPartyTopItemVo[]
  currencyAmount: { currency: string, amount: number, awardCount: number, missingPct: number | null }[]
  health: BoardHealthItemVo[]
  scopeNote: string
  notices: string[]
}

export interface BoardDrillItemVo {
  id: string
  ocid: string
  title: string | null
  buyerName: string | null
  stage: string | null
  /** epoch 毫秒 */
  processDate: number | null
  amount: number | null
  currency: string | null
  mainScheme: string | null
  mainCode: string | null
  /** 平台列表契约无来源字段：仅在按来源过滤时可填，未过滤为 null（前端显示「—」不虚构） */
  sourceCode: string | null
  sourceLabel: string | null
  sourceUrl: string | null
}

export interface BoardDrillVo {
  meta: { attribution: string, license: BoardLicenseItem[], snapshotVersion: string | null }
  pagination: { cursor: string | null, hasMore: boolean, pageSize: number }
  /** 快照窗口计数（非平台搜索 total，规避深翻页时延） */
  snapshotTotal: number | null
  list: BoardDrillItemVo[]
  notices: string[]
}

export interface BoardSyncStatusSourceVo {
  sourceCode: string
  syncKind: 'process' | 'awards'
  lastStatus: 'success' | 'partial' | 'failed' | null
  lastSyncedAt: number | null
  lastDurationMs: number | null
  fetchedRows: number | null
  aggregatedRows: number | null
  errorMessage: string | null
  rateLimitedResetAt: number | null
  /** 同 connectionKey 的 outbox_task 存在 PROCESSING 行 */
  running: boolean
}

export interface BoardSyncStatusVo {
  configured: boolean
  windowStart: string
  windowEnd: string
  sources: BoardSyncStatusSourceVo[]
  attribution: string | null
  license: BoardLicenseItem[]
  snapshotVersion: string | null
}

export interface BoardSourcesVo {
  meta: BoardMetaVo
  sources: {
    code: string
    name: string
    country: string
    status: string
    /** epoch 毫秒 */
    coverageEnd: number | null
    latestSnapshotRows: number | null
    /** epoch 毫秒 */
    latestSnapshotPublishedAt: number | null
    enabled: boolean
    pilot: boolean
    license: string
  }[]
}

export interface BoardSyncLogVo {
  id: string
  sourceCode: string
  syncKind: string
  triggerKind: string
  windowStart: string
  windowEnd: string
  status: string
  fetchedPages: number
  fetchedRows: number
  aggregatedRows: number
  dateMissingCount: number
  placeholderSupplierCount: number
  trimmedAmountCount: number
  zeroNegAmountCount: number
  microAmountCount: number
  errorMessage: string
  rateLimitedResetAt: number | null
  licenseMeta: BoardLicenseItem[] | null
  attribution: string | null
  snapshotVersion: string | null
  durationMs: number | null
  finishedAt: number | null
  createTime: number
}

export interface BoardSyncTriggerTaskVo {
  taskId: string
  /** 授标环行 sourceCode='ALL'（syncKind='awards'） */
  sourceCode: string
  syncKind: 'process' | 'awards'
  idempotencyKey: string
  state: 'queued' | 'retried' | 'active' | 'completed' | 'partial' | 'blocked' | 'changed'
  /** true = 本次未新增或重新排队 */
  deduplicated: boolean
}

export interface BoardSyncTriggerVo {
  tasks: BoardSyncTriggerTaskVo[]
}
