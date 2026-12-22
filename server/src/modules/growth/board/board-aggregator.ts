/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板内存单遍聚合器（纯函数）：金额清洗四档、币种分桶、品类前缀分组、占位过滤、Top 500 截尾与维度行构建
 */
import { normalizeCpv, type CodeCells } from './board-cpv'
import {
  BOARD_AWARDS_SOURCE_CODE,
  BOARD_CATEGORY_SAMPLE_LIMIT,
  BOARD_PLACEHOLDER_SUPPLIER_NAMES,
  BOARD_TOP_ENTITY_LIMIT,
} from './board.constants'
import type { GrowthBoardDimType } from './board.constants'
import type { DatahubAwardVo, DatahubProcessVo, DatahubResponseMeta } from '../../datahub-client/datahub-client.types'

/** 金额截尾阈值：≥ 100 亿视为脏值截尾不入总额（审计实测最大 4,418 亿 GBP） */
const AMOUNT_TRIM_THRESHOLD = 1e10

/** 微值阈值：0 < 金额 < 1000 计数不入总额 */
const AMOUNT_MICRO_THRESHOLD = 1000

/** ISO 4217 币种码形态（与实体 CHECK 约束一致） */
const CURRENCY_PATTERN = /^[A-Z]{3}$/

/** 含字母或数字（Unicode 感知）：纯符号名（如 '---'）视为占位 */
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u

/** 金额按币种分桶（绝不跨币种累加）；以「整数分」累加避免浮点误差，落库时 /100 转两位小数 */
export type CurrencyBuckets = Map<string, { cents: number, count: number }>

/** 单个维度格：计数 + 清洗审计 + 币种金额桶 */
export interface DimCell {
  processCount: number
  qualifyingCount: number
  amounts: CurrencyBuckets
  amountMissing: number
  amountTrimmed: number
  amountZeroNeg: number
  amountMicro: number
}

/** 授标月格：维度格 + 授标数 */
export interface AwardMonthCell extends DimCell {
  awardCount: number
}

/** 品类桶：scheme 前缀分组 + 完整原码样本 + 月格 */
export interface CategoryGroup {
  scheme: string
  samples: string[]
  months: Map<string, DimCell>
}

/** 买方 / 供应商窗口合计格 */
export interface PartyCell {
  name: string
  total: DimCell
  awardCount: number
  byMonth: Map<string, number>
}

/** 流程环聚合器窗口级元数据（sync_log 对账字段来源） */
export interface ProcessAggregatorMeta {
  fetchedRows: number
  pages: number
  lastMeta: DatahubResponseMeta | null
  dateMissingRows: number
  placeholderSuppliers: number
  buyerMissing: number
  amountMissingRows: number
  trimmedRows: number
  zeroNegRows: number
  microRows: number
}

/** 授标环聚合器窗口级元数据 */
export interface AwardAggregatorMeta {
  fetchedRows: number
  pages: number
  lastMeta: DatahubResponseMeta | null
  dateMissingRows: number
  placeholderSuppliers: number
  amountMissingRows: number
  trimmedRows: number
  zeroNegRows: number
  microRows: number
}

/** 流程环聚合器（单来源实例） */
export interface ProcessAggregator {
  sourceCode: string
  countryLabel: string
  countryName: string
  meta: ProcessAggregatorMeta
  month: Map<string, DimCell>
  country: Map<string, Map<string, DimCell>>
  cpv: CodeCells
  category: Map<string, CategoryGroup>
  buyer: Map<string, PartyCell>
}

/** 授标环聚合器（全源单实例） */
export interface AwardAggregator {
  sourceCode: string
  meta: AwardAggregatorMeta
  awardMonth: Map<string, AwardMonthCell>
  supplier: Map<string, PartyCell>
}

/** 金额清洗裁决：missing 含空值与无币种不可归属两态（绝不跨币种累加） */
export type AmountVerdict
  = | { kind: 'missing' }
    | { kind: 'trimmed' }
    | { kind: 'zeroNeg' }
    | { kind: 'micro' }
    | { kind: 'bucketed', currency: string, cents: number }

/** 维度行插入形态（不含 BaseEntity 主键与审计列，经 Repository.create 落库） */
export interface BoardStatRowInsert {
  statMonth: string
  dimType: GrowthBoardDimType
  sourceCode: string
  scheme: string
  dimKey: string
  dimName: string
  currency: string
  processCount: number
  qualifyingCount: number
  awardCount: number
  amountTotal: string
  amountMissingCount: number
  amountTrimmedCount: number
  amountZeroNegCount: number
  amountMicroCount: number
  lastActivityMonth: string
  recent3mCount: number
  sampleCodes: string[] | null
  snapshotWindowStart: string
  snapshotWindowEnd: string
  snapshotComputedAt: Date
  snapshotVersion: string | null
}

/** 构建维度行的窗口上下文 */
export interface BoardStatWindow {
  windowStart: string
  windowEnd: string
  computedAt: Date
  snapshotVersion: string | null
}

/** epoch 毫秒 → UTC 'YYYY-MM'（与拉取窗口 UTC 月片一致，不自造时区歧义） */
export function monthKeyFromEpoch(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7)
}

/**
 * 金额清洗四档（获客看板设计 §4.6）：
 * null → 缺失；≥1e10 → 截尾；≤0 → 零负剔除；0<v<1000 → 微值；其余按币种进桶。
 * 币种缺失时按源缺省币种标注（fallbackCurrency）；仍无法归属时按缺失处理。
 */
export function cleanAmount(
  amount: number | null,
  currency: string | null | undefined,
  fallbackCurrency?: string,
): AmountVerdict {
  if (amount === null || !Number.isFinite(amount)) return { kind: 'missing' }
  if (amount >= AMOUNT_TRIM_THRESHOLD) return { kind: 'trimmed' }
  if (amount <= 0) return { kind: 'zeroNeg' }
  if (amount < AMOUNT_MICRO_THRESHOLD) return { kind: 'micro' }
  const normalized = ((currency ?? '').trim() || (fallbackCurrency ?? '').trim()).toUpperCase()
  if (!CURRENCY_PATTERN.test(normalized)) return { kind: 'missing' }
  return { kind: 'bucketed', currency: normalized, cents: Math.round(amount * 100) }
}

/**
 * 品类分组（禁止跨 scheme 同数字合并——键恒携带 scheme 前缀）：
 * CPV → 前 2 位 division；NAICS → 前 2 位 sector；其他体系 → `${scheme}:RAW` 未分组桶；
 * 无体系 / CPV·NAICS 缺码或长度 <2 畸形码 → 整码归 NONE 桶（'NONE:RAW'）。
 */
export function deriveCategory(mainScheme: string | null, mainCode: string | null): {
  scheme: string
  dimKey: string
  sampleCode: string | null
} {
  const scheme = (mainScheme ?? '').trim()
  const code = (mainCode ?? '').trim()
  if (scheme === 'CPV' || scheme === 'NAICS') {
    if (code.length >= 2) {
      return { scheme, dimKey: `${scheme}:${code.slice(0, 2)}`, sampleCode: code }
    }
    // 长度 <2 的畸形值整码归 NONE 桶（设计 §4.6）
    return { scheme: 'NONE', dimKey: 'NONE:RAW', sampleCode: null }
  }
  if (scheme) return { scheme, dimKey: `${scheme}:RAW`, sampleCode: code || null }
  return { scheme: 'NONE', dimKey: 'NONE:RAW', sampleCode: null }
}

/**
 * 买方 / 供应商归一化键：trim → 多空白折叠单空格 → lowercase → 截 300。
 * 空名与纯符号（无任何字母数字）返回 null（调用方计缺失 / 占位，不入聚合）。
 */
export function normalizePartyKey(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return null
  if (!LETTER_OR_DIGIT_PATTERN.test(trimmed)) return null
  return trimmed.replace(/\s+/g, ' ').toLowerCase().slice(0, 300)
}

/** 占位供应商判定：'natural person'（不区分大小写）/ '---' / trim 后空串 / 纯符号 */
export function isPlaceholderSupplier(raw: string | null | undefined): boolean {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return true
  if (!LETTER_OR_DIGIT_PATTERN.test(trimmed)) return true
  return (BOARD_PLACEHOLDER_SUPPLIER_NAMES as readonly string[]).includes(trimmed.toLowerCase())
}

/**
 * 最近 count 个「完整自然月」键（升序返回）：windowEnd 所在月仅在月末当日才算完整。
 * 供买方 / 供应商 recent_3m_count 与品类环比（近 3 月 vs 前 3 月）共用。
 */
export function lastCompleteMonths(windowEnd: string, count: number): string[] {
  const year = Number(windowEnd.slice(0, 4))
  const month = Number(windowEnd.slice(5, 7))
  const day = Number(windowEnd.slice(8, 10))
  const monthEndDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  let anchorYear = year
  let anchorMonth = month
  if (day !== monthEndDay) {
    anchorMonth -= 1
    if (anchorMonth === 0) {
      anchorMonth = 12
      anchorYear -= 1
    }
  }
  const months: string[] = []
  for (let i = 0; i < count; i++) {
    months.push(`${anchorYear}-${String(anchorMonth).padStart(2, '0')}`)
    anchorMonth -= 1
    if (anchorMonth === 0) {
      anchorMonth = 12
      anchorYear -= 1
    }
  }
  return months.reverse()
}

function createCell(): DimCell {
  return {
    processCount: 0,
    qualifyingCount: 0,
    amounts: new Map(),
    amountMissing: 0,
    amountTrimmed: 0,
    amountZeroNeg: 0,
    amountMicro: 0,
  }
}

function ensureMonthCell(map: Map<string, DimCell>, month: string): DimCell {
  let cell = map.get(month)
  if (!cell) {
    cell = createCell()
    map.set(month, cell)
  }
  return cell
}

/** 核心获客池口径：有分类码且原始金额为正（含微值与截尾正额，与审计实测 44,196 的「正金额」原样对齐） */
function isQualifying(mainCode: string | null, verdict: AmountVerdict): boolean {
  if (!(mainCode ?? '').trim()) return false
  return verdict.kind === 'bucketed' || verdict.kind === 'micro' || verdict.kind === 'trimmed'
}

function applyVerdict(cell: DimCell, verdict: AmountVerdict, qualifying: boolean): void {
  cell.processCount += 1
  switch (verdict.kind) {
    case 'missing':
      cell.amountMissing += 1
      break
    case 'trimmed':
      cell.amountTrimmed += 1
      break
    case 'zeroNeg':
      cell.amountZeroNeg += 1
      break
    case 'micro':
      cell.amountMicro += 1
      break
    case 'bucketed': {
      const bucket = cell.amounts.get(verdict.currency) ?? { cents: 0, count: 0 }
      bucket.cents += verdict.cents
      bucket.count += 1
      cell.amounts.set(verdict.currency, bucket)
      break
    }
  }
  if (qualifying) cell.qualifyingCount += 1
}

/** 窗口级清洗计数只随月格累计一次（每行恰好进一个月格，不随买方 / 品类维度重复累加） */
function trackCleaningTotals(
  meta: { amountMissingRows: number, trimmedRows: number, zeroNegRows: number, microRows: number },
  verdict: AmountVerdict,
): void {
  if (verdict.kind === 'missing') meta.amountMissingRows += 1
  else if (verdict.kind === 'trimmed') meta.trimmedRows += 1
  else if (verdict.kind === 'zeroNeg') meta.zeroNegRows += 1
  else if (verdict.kind === 'micro') meta.microRows += 1
}

/** 创建流程环聚合器（单来源实例；国别由来源映射推导，不信任平台 country 字段） */
export function createProcessAggregator(sourceCode: string, countryLabel: string, countryName: string): ProcessAggregator {
  return {
    sourceCode,
    countryLabel,
    countryName,
    meta: {
      fetchedRows: 0,
      pages: 0,
      lastMeta: null,
      dateMissingRows: 0,
      placeholderSuppliers: 0,
      buyerMissing: 0,
      amountMissingRows: 0,
      trimmedRows: 0,
      zeroNegRows: 0,
      microRows: 0,
    },
    month: new Map(),
    country: new Map(),
    cpv: new Map(),
    category: new Map(),
    buyer: new Map(),
  }
}

/** 创建授标环聚合器（全源单实例，落库行 source_code 恒 'ALL'） */
export function createAwardAggregator(): AwardAggregator {
  return {
    sourceCode: BOARD_AWARDS_SOURCE_CODE,
    meta: {
      fetchedRows: 0,
      pages: 0,
      lastMeta: null,
      dateMissingRows: 0,
      placeholderSuppliers: 0,
      amountMissingRows: 0,
      trimmedRows: 0,
      zeroNegRows: 0,
      microRows: 0,
    },
    awardMonth: new Map(),
    supplier: new Map(),
  }
}

/** 累加一页流程行（rows 与逐页 meta 同批进入；日期缺失行只计 dateMissingRows 不进任何维度） */
export function accumulateProcessRows(
  agg: ProcessAggregator,
  rows: DatahubProcessVo[],
  options: { fallbackCurrency?: string, meta?: DatahubResponseMeta } = {},
): void {
  if (options.meta) agg.meta.lastMeta = options.meta
  for (const row of rows) {
    agg.meta.fetchedRows += 1
    const month = row.processDate ? monthKeyFromEpoch(row.processDate) : null
    if (!month) {
      agg.meta.dateMissingRows += 1
      continue
    }
    const verdict = cleanAmount(row.budgetAmount, row.budgetCurrency, options.fallbackCurrency)
    const qualifying = isQualifying(row.mainCode, verdict)

    applyVerdict(ensureMonthCell(agg.month, month), verdict, qualifying)
    trackCleaningTotals(agg.meta, verdict)

    const countryMonths = agg.country.get(agg.countryLabel) ?? new Map<string, DimCell>()
    agg.country.set(agg.countryLabel, countryMonths)
    applyVerdict(ensureMonthCell(countryMonths, month), verdict, qualifying)

    const category = deriveCategory(row.mainScheme, row.mainCode)
    const cpv = category.scheme === 'CPV' ? normalizeCpv(row.mainCode) : null
    if (cpv && row.processDate) {
      const cells = agg.cpv.get(cpv) ?? new Map<string, DimCell & { latest?: string }>()
      agg.cpv.set(cpv, cells)
      const cell: DimCell & { latest?: string } = ensureMonthCell(cells, month)
      const date = new Date(row.processDate).toISOString().slice(0, 10)
      if (!cell.latest || date > cell.latest) cell.latest = date
      applyVerdict(cell, verdict, qualifying)
    }
    let group = agg.category.get(category.dimKey)
    if (!group) {
      group = { scheme: category.scheme, samples: [], months: new Map() }
      agg.category.set(category.dimKey, group)
    }
    if (
      category.sampleCode
      && group.samples.length < BOARD_CATEGORY_SAMPLE_LIMIT
      && !group.samples.includes(category.sampleCode)
    ) {
      group.samples.push(category.sampleCode)
    }
    applyVerdict(ensureMonthCell(group.months, month), verdict, qualifying)

    const buyerKey = normalizePartyKey(row.buyerName)
    if (!buyerKey) {
      agg.meta.buyerMissing += 1
    }
    else {
      let buyer = agg.buyer.get(buyerKey)
      if (!buyer) {
        buyer = { name: (row.buyerName ?? '').trim().slice(0, 300), total: createCell(), awardCount: 0, byMonth: new Map() }
        agg.buyer.set(buyerKey, buyer)
      }
      applyVerdict(buyer.total, verdict, qualifying)
      buyer.byMonth.set(month, (buyer.byMonth.get(month) ?? 0) + 1)
    }
  }
}

/** 累加一页授标行：supplierNames 逐名展开（占位过滤、单 award 内归一化键去重、一名多 award 累加） */
export function accumulateAwardRows(
  agg: AwardAggregator,
  rows: DatahubAwardVo[],
  options: { meta?: DatahubResponseMeta } = {},
): void {
  if (options.meta) agg.meta.lastMeta = options.meta
  for (const row of rows) {
    agg.meta.fetchedRows += 1
    const month = row.awardDate ? monthKeyFromEpoch(row.awardDate) : null
    if (!month) {
      agg.meta.dateMissingRows += 1
      continue
    }
    // 授标环全源聚合无单一缺省币种：有金额但币种缺失时按缺失计数（绝不跨币种累加）
    const verdict = cleanAmount(row.amount, row.currency)
    let cell = agg.awardMonth.get(month)
    if (!cell) {
      cell = { ...createCell(), awardCount: 0 }
      agg.awardMonth.set(month, cell)
    }
    cell.awardCount += 1
    applyVerdict(cell, verdict, false)
    trackCleaningTotals(agg.meta, verdict)

    const seen = new Set<string>()
    for (const raw of row.supplierNames ?? []) {
      const name = (raw ?? '').trim()
      if (isPlaceholderSupplier(name)) {
        agg.meta.placeholderSuppliers += 1
        continue
      }
      const key = normalizePartyKey(name)
      if (!key || seen.has(key)) continue
      seen.add(key)
      let supplier = agg.supplier.get(key)
      if (!supplier) {
        supplier = { name: name.slice(0, 300), total: createCell(), awardCount: 0, byMonth: new Map() }
        agg.supplier.set(key, supplier)
      }
      supplier.awardCount += 1
      supplier.byMonth.set(month, (supplier.byMonth.get(month) ?? 0) + 1)
    }
  }
}

function formatCents(cents: number): string {
  return (cents / 100).toFixed(2)
}

function maxActivityMonth(byMonth: Map<string, number>): string {
  let max = ''
  for (const month of byMonth.keys()) {
    if (month > max) max = month
  }
  return max
}

function sumActivityMonths(byMonth: Map<string, number>, months: string[]): number {
  let sum = 0
  for (const month of months) sum += byMonth.get(month) ?? 0
  return sum
}

function countCellFields(cell: DimCell): Pick<
  BoardStatRowInsert,
  'processCount' | 'qualifyingCount' | 'amountMissingCount' | 'amountTrimmedCount' | 'amountZeroNegCount' | 'amountMicroCount'
> {
  return {
    processCount: cell.processCount,
    qualifyingCount: cell.qualifyingCount,
    amountMissingCount: cell.amountMissing,
    amountTrimmedCount: cell.amountTrimmed,
    amountZeroNegCount: cell.amountZeroNeg,
    amountMicroCount: cell.amountMicro,
  }
}

function buildRowFactory(
  aggSourceCode: string,
  window: BoardStatWindow,
): { push: (partial: Partial<BoardStatRowInsert> & Pick<BoardStatRowInsert, 'dimType' | 'statMonth' | 'dimKey'>) => void, rows: BoardStatRowInsert[] } {
  const rows: BoardStatRowInsert[] = []
  const base = {
    sourceCode: aggSourceCode,
    scheme: '',
    currency: '',
    processCount: 0,
    qualifyingCount: 0,
    awardCount: 0,
    amountTotal: '0.00',
    amountMissingCount: 0,
    amountTrimmedCount: 0,
    amountZeroNegCount: 0,
    amountMicroCount: 0,
    lastActivityMonth: '',
    recent3mCount: 0,
    sampleCodes: null,
    snapshotWindowStart: window.windowStart,
    snapshotWindowEnd: window.windowEnd,
    snapshotComputedAt: window.computedAt,
    snapshotVersion: window.snapshotVersion,
  }
  return {
    rows,
    push: (partial) => {
      rows.push({ ...base, dimName: '', ...partial })
    },
  }
}

/** 流程环维度行构建：month / country_month / category_month（计数 + 金额行）与 buyer（窗口合计 Top 500 计数行） */
export function buildProcessStatRows(agg: ProcessAggregator, window: BoardStatWindow): BoardStatRowInsert[] {
  const { push, rows } = buildRowFactory(agg.sourceCode, window)
  const recent3 = lastCompleteMonths(window.windowEnd, 3)

  for (const [month, cell] of agg.month) {
    push({ dimType: 'month', statMonth: month, dimKey: '', ...countCellFields(cell) })
    for (const [currency, bucket] of cell.amounts) {
      push({
        dimType: 'month', statMonth: month, dimKey: '',
        currency, processCount: bucket.count, amountTotal: formatCents(bucket.cents),
      })
    }
  }

  for (const [countryLabel, months] of agg.country) {
    for (const [month, cell] of months) {
      push({ dimType: 'country_month', statMonth: month, dimKey: countryLabel, dimName: agg.countryName, ...countCellFields(cell) })
      for (const [currency, bucket] of cell.amounts) {
        push({
          dimType: 'country_month', statMonth: month, dimKey: countryLabel,
          currency, processCount: bucket.count, amountTotal: formatCents(bucket.cents),
        })
      }
    }
  }

  for (const [dimKey, group] of agg.category) {
    for (const [month, cell] of group.months) {
      push({
        dimType: 'category_month', statMonth: month, scheme: group.scheme,
        dimKey, sampleCodes: [...group.samples], ...countCellFields(cell),
      })
      for (const [currency, bucket] of cell.amounts) {
        push({
          dimType: 'category_month', statMonth: month, scheme: group.scheme, dimKey,
          currency, processCount: bucket.count, amountTotal: formatCents(bucket.cents),
        })
      }
    }
  }

  const buyers = [...agg.buyer.entries()]
    .sort((a, b) => b[1].total.processCount - a[1].total.processCount || a[0].localeCompare(b[0]))
    .slice(0, BOARD_TOP_ENTITY_LIMIT)
  for (const [key, buyer] of buyers) {
    push({
      dimType: 'buyer',
      statMonth: 'ALL',
      dimKey: key,
      dimName: buyer.name,
      ...countCellFields(buyer.total),
      lastActivityMonth: maxActivityMonth(buyer.byMonth),
      recent3mCount: sumActivityMonths(buyer.byMonth, recent3),
    })
  }

  return rows
}

/** 授标环维度行构建：award_month（计数 + 金额行，source_code 恒 'ALL'）与 supplier（窗口合计 Top 500 计数行） */
export function buildAwardStatRows(agg: AwardAggregator, window: BoardStatWindow): BoardStatRowInsert[] {
  const { push, rows } = buildRowFactory(agg.sourceCode, window)
  const recent3 = lastCompleteMonths(window.windowEnd, 3)

  for (const [month, cell] of agg.awardMonth) {
    push({
      dimType: 'award_month', statMonth: month, dimKey: '',
      processCount: cell.awardCount, awardCount: cell.awardCount,
      amountMissingCount: cell.amountMissing,
      amountTrimmedCount: cell.amountTrimmed,
      amountZeroNegCount: cell.amountZeroNeg,
      amountMicroCount: cell.amountMicro,
    })
    for (const [currency, bucket] of cell.amounts) {
      push({
        dimType: 'award_month', statMonth: month, dimKey: '',
        currency, processCount: bucket.count, awardCount: bucket.count, amountTotal: formatCents(bucket.cents),
      })
    }
  }

  const suppliers = [...agg.supplier.entries()]
    .sort((a, b) => b[1].awardCount - a[1].awardCount || a[0].localeCompare(b[0]))
    .slice(0, BOARD_TOP_ENTITY_LIMIT)
  for (const [key, supplier] of suppliers) {
    push({
      dimType: 'supplier',
      statMonth: 'ALL',
      dimKey: key,
      dimName: supplier.name,
      awardCount: supplier.awardCount,
      lastActivityMonth: maxActivityMonth(supplier.byMonth),
      recent3mCount: sumActivityMonths(supplier.byMonth, recent3),
    })
  }

  return rows
}
