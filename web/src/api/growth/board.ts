/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板（公共采购招投标趋势大屏）接口封装：快照聚合、明细钻取、同步状态与手动触发；
 * 出参 VO 逐字段镜像设计文档 §六契约，另附品类静态标签词典与来源→系列槽位固定映射
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

import { divisions } from './board-cpv'

/* ==================== 请求入参 ==================== */

/** 聚合主端点入参（BoardOverviewDto 镜像：months 白名单 3/6/12，sources 逗号分隔来源码） */
export interface BoardOverviewParam {
  cpv?: string
  match?: 'exact' | 'tree'
  cpvStats?: string
  division?: string
  fromMonth?: string
  toMonth?: string
  months?: 3 | 6 | 12
  sources?: string
}

/** 明细钻取入参（BoardDrillDto 镜像：游标原样透传，钻取限 ≤20 条） */
export interface BoardDrillParam {
  keyword?: string
  sourceCode?: string
  categoryCode?: string
  dateFrom?: string
  dateTo?: string
  cursor?: string
  pageSize?: number
}

/** 手动触发同步入参（BoardSyncTriggerDto 镜像：缺省 = 全部 enabled 来源 + 授标环） */
export interface BoardSyncTriggerParam {
  sourceCode?: string
  dateFrom?: string
  dateTo?: string
}

/** 同步批次日志查询入参（PageParamDto + 可选来源过滤） */
export interface BoardSyncLogParam extends PageParam {
  sourceCode?: string
}

/* ==================== 出参 VO（§六契约逐字段镜像） ==================== */

/** 许可条目（页脚与钻取抽屉的许可硬义务渲染） */
export interface BoardLicenseVO {
  name: string
  url: string | null
  publisher: string | null
}

/** 公共口径元数据（全部查询端点出参首键，防口径漂移；日期一律 epoch 毫秒 number） */
export interface BoardMetaVO {
  availableFrom?: string
  availableTo?: string
  divisionCounts?: Record<string, number>
  windowStart: string
  windowEnd: string
  dataStatus: 'ok' | 'partial' | 'never_synced' | 'not_configured'
  lastSyncedAt: number | null
  attribution: string | null
  license: BoardLicenseVO[]
  snapshotVersion: string | null
  /** 仅 overview 端点返回：快照同步过的来源清单（来源多选选项来源） */
  sources?: BoardMetaSourceVO[]
}

/** meta.sources 条目（来源多选选项清单） */
export interface BoardMetaSourceVO {
  sourceCode: string
  label: string
  countryLabel: string
  countryName: string
  license: string
  windowRows: number
  syncStatus: 'success' | 'partial' | 'failed' | 'none'
  lastSyncedAt: number | null
}

/** 计数型 KPI 卡（excludedNoDate 仅 processTotal 承载：缺日期占比防误读；pct 分母为 0 时为 null 不造 ∞） */
export interface BoardKpiCountVO {
  value: number
  note: string
  excludedNoDate: { count: number, pct: number | null }
}

/** 通用 KPI 卡（value + 固定口径 note） */
export interface BoardKpiPlainVO {
  value: number
  note: string
}

/** 披露金额池 KPI（主币种 + 币种数表达，绝不跨币种累加的正面形态；窗口无金额数据时 primary 为 null） */
export interface BoardAmountPoolVO {
  primary: { currency: string, total: number } | null
  currencyCount: number
  missingPct: number | null
  note: string
}

/** KPI 行 */
export interface BoardKpiVO {
  processTotal: BoardKpiCountVO
  qualifyingPool: BoardKpiPlainVO
  awardTotal: BoardKpiPlainVO
  amountPool: BoardAmountPoolVO
  activeBuyers: BoardKpiPlainVO
  filteredSuppliers: BoardKpiPlainVO
}

/** 月度发标趋势（服务端补零完整月份轴；授标序列不在此，全来源口径见 awardTrend；pct 分母 0 时 null） */
export interface BoardMonthlyTrendVO {
  months: string[]
  series: { sourceCode: string, label: string, values: number[] }[]
  total: number[]
  excludedNoDate: { count: number, pct: number | null }
}

/** 授标月度趋势（award_month 行，全来源口径） */
export interface BoardAwardTrendVO {
  months: string[]
  values: number[]
}

/** 环比徽标（prev=0 时 pct=null、dir='none'，不造 ∞） */
export interface BoardMomVO {
  pct: number | null
  dir: 'up' | 'down' | 'none'
  basis: string
}

/** 品类排行条目 */
export interface BoardCategoryRankItemVO {
  dimKey: string
  scheme: string
  division: string
  processCount: number
  awardCount: number
  mom: BoardMomVO
  /** 聚合期保留的完整原码清单（§六②钻取代表码来源；后端未返回时回退品类标签关键词检索） */
  sampleCodes?: string[]
}

/** 品类 × 市场热力（rowShare = 品类行内占比归一，中和德国 61% 规模失衡） */
export interface BoardHeatmapVO {
  rows: { key: string, label?: string | null }[]
  cols: { code: string, label: string, countryLabel: string }[]
  cells: { rowKey: string, colCode: string, count: number, rowShare: number }[]
  mode: 'rowShare'
}

/** 买方 Top 条目（流程级名称聚合未归并） */
export interface BoardBuyerTopItemVO {
  name: string
  processCount: number
  recent3mCount: number
  lastActivityMonth: string
}

/** 供应商 Top 条目（授标环全源聚合） */
export interface BoardSupplierTopItemVO {
  name: string
  awardCount: number
  recent3mCount: number
  lastActivityMonth: string
}

/** 授标金额按币种（每柱独立标值，绝不跨币种累加；缺失率分母 0 时 null） */
export interface BoardCurrencyAmountItemVO {
  currency: string
  amount: number
  awardCount: number
  missingPct: number | null
}

/** 数据健康卡条目（amountMissingPct 分母 0 时 null） */
export interface BoardHealthItemVO {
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

/** 聚合主端点出参（单一端点一次返回全部图表载荷） */
export interface BoardOverviewVO {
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
  meta: BoardMetaVO
  kpi: BoardKpiVO
  monthlyTrend: BoardMonthlyTrendVO
  awardTrend: BoardAwardTrendVO
  categoryRank: BoardCategoryRankItemVO[]
  heatmap: BoardHeatmapVO
  buyerTop: BoardBuyerTopItemVO[]
  supplierTop: BoardSupplierTopItemVO[]
  currencyAmount: BoardCurrencyAmountItemVO[]
  health: BoardHealthItemVO[]
  scopeNote: string
  notices: string[]
}

/**
 * 明细钻取行（processDate 为 epoch ms；sourceUrl 缺失时不虚构链接）。
 * title / buyerName / stage / processDate / sourceCode / sourceLabel 均随平台契约可空——
 * 来源字段仅在按来源过滤钻取时可填，未过滤为 null（前端显示「—」不虚构）
 */
export interface BoardDrillItemVO {
  id: string
  ocid: string
  title: string | null
  buyerName: string | null
  stage: string | null
  processDate: number | null
  amount: number | null
  currency: string | null
  mainScheme: string | null
  mainCode: string | null
  sourceCode: string | null
  sourceLabel: string | null
  sourceUrl: string | null
}

/** 明细钻取出参（唯一实时触平台的查询端点） */
export interface BoardDrillVO {
  meta: { attribution: string | null, license: BoardLicenseVO[], snapshotVersion: string | null }
  pagination: { cursor: string | null, hasMore: boolean, pageSize: number }
  snapshotTotal: number | null
  list: BoardDrillItemVO[]
  notices: string[]
}

/** 同步状态出参（纯本地，零平台调用；configured 为未配置态的唯一判断源） */
export interface BoardSyncStatusSourceVO {
  sourceCode: string
  syncKind: 'process' | 'awards'
  lastStatus: 'success' | 'partial' | 'failed' | null
  lastSyncedAt: number | null
  lastDurationMs: number | null
  fetchedRows: number | null
  aggregatedRows: number | null
  errorMessage: string | null
  rateLimitedResetAt: number | null
  running: boolean
}

export interface BoardSyncStatusVO {
  configured: boolean
  windowStart: string
  windowEnd: string
  sources: BoardSyncStatusSourceVO[]
  attribution: string | null
  license: BoardLicenseVO[]
  snapshotVersion: string | null
}

/** 数据源健康出参（getDatasets 实时 + 准入元数据合并） */
export interface BoardSourcesVO {
  meta: BoardMetaVO
  sources: {
    code: string
    name: string
    country: string
    status: string
    coverageEnd: number | null
    latestSnapshotRows: number | null
    latestSnapshotPublishedAt: number | null
    enabled: boolean
    pilot: boolean
    license: string
  }[]
}

/** 同步批次日志行（§5.2 表字段 camelCase 镜像） */
export interface BoardSyncLogVO {
  id: string
  sourceCode: string
  syncKind: 'process' | 'awards'
  triggerKind: 'cron' | 'manual'
  windowStart: string
  windowEnd: string
  status: 'success' | 'partial' | 'failed'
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
  licenseMeta: BoardLicenseVO[] | null
  attribution: string | null
  snapshotVersion: string | null
  durationMs: number | null
  finishedAt: number | null
  createTime?: number
}

/** 手动触发同步出参（deduplicated=true = 同日已有任务被去重） */
export interface BoardSyncTriggerVO {
  tasks: {
    taskId: string
    sourceCode: string
    syncKind: 'process' | 'awards'
    idempotencyKey: string
    state?: 'queued' | 'retried' | 'active' | 'completed' | 'partial' | 'blocked' | 'changed'
    deduplicated: boolean
  }[]
}

/* ==================== 静态词典与固定映射 ==================== */

/**
 * 看板数据源中文标签（对齐后端 BOARD_SOURCES 准入常量的平台实测 code：ocp-gb-fts / ocp-gb-cf /
 * ocp-de-bmi，2026-12-20 getDatasets() 冒烟回填；运行时展示名优先取接口 meta.sources[].label /
 * health[].label，本词典仅作兜底；希腊与荷兰源平台暂未入库，code 待平台回填后同步此处）
 */
export const BOARD_SOURCE_LABELS: Record<string, { label: string, countryLabel: string, countryName: string, license: string }> = {
  'ocp-gb-fts': { label: '英国 Find a Tender', countryLabel: 'GB', countryName: '英国', license: 'OGL 3.0' },
  'ocp-gb-cf': { label: '英国 Contracts Finder', countryLabel: 'GB', countryName: '英国', license: 'OGL' },
  'ocp-de-bmi': { label: '德国 BMI', countryLabel: 'DE', countryName: '德国', license: 'CC0 1.0' },
  'gr-diavgis': { label: '希腊 Diavgis', countryLabel: 'GR', countryName: '希腊', license: 'CC BY 4.0' },
  'nl-tender': { label: '荷兰 Tender', countryLabel: 'NL', countryName: '荷兰', license: 'CC0' },
  'us-usaspending': { label: '美国 USAspending', countryLabel: 'US', countryName: '美国', license: '公有领域' },
}

/**
 * 来源 → 图表系列槽位序号（1-8）固定映射（§7.2：色随实体不随排名——筛选后幸存系列不变色）。
 * 槽位序号经图表组装函数对 --n1-board-chart-1..8 token 解析后取色（canvas 不解析 CSS var() 字符串）；
 * 键为后端 BOARD_SOURCES 实测 dataset code，未命中映射的来源回落品牌槽位 1
 */
export const BOARD_SOURCE_COLORS: Record<string, number> = {
  'ocp-gb-fts': 1,
  'ocp-gb-cf': 2,
  'ocp-de-bmi': 3,
  'gr-diavgis': 4,
  'nl-tender': 5,
  'us-usaspending': 6,
}

/** 取来源系列槽位（未登记来源稳定回落 1，保证配色确定性） */
export function boardSourceSlot(sourceCode: string): number {
  return BOARD_SOURCE_COLORS[sourceCode] ?? 1
}

/** 品类静态标签词典（键为 division / sector 前 2 位；未命中由 categoryLabel 回退原码展示） */
export const CATEGORY_LABELS: Record<string, Record<string, string>> = {
  /* CPV division（前 2 位）常用中文标签——静态速查非契约，未命中回退「CPV {division}」原码 */
  CPV: Object.fromEntries(divisions.map(item => [item.code, item.zh])),
  /* NAICS sector（前 2 位）中文标签——20 个 sector 展开为全部 2 位码，未命中回退「NAICS {sector}」 */
  NAICS: {
    '11': '农林牧渔',
    '21': '采矿与油气',
    '22': '公用事业',
    '23': '建筑工程',
    '31': '食品制造',
    '32': '轻工制造',
    '33': '装备制造',
    '42': '批发贸易',
    '44': '零售贸易',
    '45': '零售贸易',
    '48': '陆路运输',
    '49': '运输与仓储',
    '51': '信息产业',
    '52': '金融保险',
    '53': '房地产租赁',
    '54': '专业科技服务',
    '55': '企业管理',
    '56': '行政与支持服务',
    '61': '教育服务',
    '62': '医疗与社会援助',
    '71': '文娱康体',
    '72': '住宿餐饮',
    '81': '其他服务',
    '92': '公共管理',
  },
}

/** 品类标签渲染：词典命中返回中文，未命中回退「{scheme} {division}」原码展示 */
export function categoryLabel(scheme: string, division: string): string {
  const hit = CATEGORY_LABELS[scheme]?.[division]
  return hit ?? `${scheme} ${division}`
}

/* ==================== 展示格式化 ==================== */

/** 金额紧凑格式化（币种码 + K/M/B，如 `EUR 12.3M`；金额缺失返回 —） */
export function formatBoardMoney(currency: string | null | undefined, amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return '—'
  }
  const prefix = currency ? `${currency} ` : ''
  const value = Math.abs(Number(amount))
  const sign = Number(amount) < 0 ? '-' : ''
  if (value >= 1e9) {
    return `${prefix}${sign}${(value / 1e9).toFixed(1)}B`
  }
  if (value >= 1e6) {
    return `${prefix}${sign}${(value / 1e6).toFixed(1)}M`
  }
  if (value >= 1e3) {
    return `${prefix}${sign}${(value / 1e3).toFixed(1)}K`
  }
  return `${prefix}${sign}${value}`
}

/** 条数中文紧凑格式化（万位起转「N.N 万」，千位内千分位） */
export function formatBoardCount(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '—'
  }
  const n = Number(value)
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1)} 万`
  }
  return n.toLocaleString('en-US')
}

/** epoch 毫秒 → 明细行时间列（MM-DD HH:mm） */
export function formatBoardTime(ms: number | null | undefined): string {
  if (!ms) {
    return '—'
  }
  const d = new Date(ms)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/* ==================== 请求函数（照 getAnalyticsXxxApi 形态） ==================== */

/** 查询聚合主端点（一次返回全部图表载荷；config 可携 AbortSignal 供筛选联动作废旧请求） */
export async function getBoardOverviewApi(
  params: BoardOverviewParam = {},
  config: { signal?: AbortSignal } = {},
): Promise<BoardOverviewVO> {
  const { data } = await http.get<BoardOverviewVO>('/growth/board/overview', { params, ...config })
  return data!
}

/** 查询明细钻取（最新采购动态 = 本端点无维度过滤特例） */
export async function getBoardDrillApi(
  params: BoardDrillParam = {},
  config: { signal?: AbortSignal } = {},
): Promise<BoardDrillVO> {
  const { data } = await http.get<BoardDrillVO>('/growth/board/drill', { params, ...config })
  return data!
}

/** 查询同步状态（纯本地零平台调用；configured 判未配置态） */
export async function getBoardSyncStatusApi(): Promise<BoardSyncStatusVO> {
  const { data } = await http.get<BoardSyncStatusVO>('/growth/board/sync-status')
  return data!
}

/** 查询数据源健康（getDatasets 实时） */
export async function getBoardSourcesApi(): Promise<BoardSourcesVO> {
  const { data } = await http.get<BoardSourcesVO>('/growth/board/sources')
  return data!
}

/** 分页查询同步批次日志 */
export async function getBoardSyncLogsApi(params: BoardSyncLogParam): Promise<PageResult<BoardSyncLogVO>> {
  const { data } = await http.get<PageResult<BoardSyncLogVO>>('/growth/board/sync-logs', { params })
  return data!
}

/** 手动触发同步（同日重复触发按幂等键去重，deduplicated=true 时提示） */
export async function triggerBoardSyncApi(payload: BoardSyncTriggerParam = {}): Promise<BoardSyncTriggerVO> {
  const { data } = await http.post<BoardSyncTriggerVO>('/growth/board/sync', payload)
  return data!
}

export interface CpvEntry {
  code: string
  parent: string | null
  zh: string
  en: string
}

export async function getBoardCategoriesApi(): Promise<CpvEntry[]> {
  const { data } = await http.get<CpvEntry[]>('/growth/board/categories')
  return data!
}
