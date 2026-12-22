/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板查询服务：overview 单端点全量聚合（补零轴 / 环比 / 行内占比 / 健康卡）、drill 实时钻取、同步状态与来源健康
 */
import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { lastCompleteMonths } from './board-aggregator'
import { cpvPatterns, type CpvStat } from './board-cpv'
import { resolveSyncWindow } from './board-sync.service'
import type { BoardSyncWindow } from './board-sync.service'
import { GrowthErrorCode } from '../error-codes'
import {
  BOARD_AWARDS_CONNECTION_KEY,
  BOARD_AWARDS_SOURCE_CODE,
  BOARD_HEALTH_STALE_MS,
  BOARD_SOURCES,
} from './board.constants'
import type { BoardSyncStatusSourceVo, BoardSyncStatusVo, BoardSyncLogVo } from './dto/board.dto'
import type {
  BoardCategoryRankItemVo,
  BoardDrillDto,
  BoardDrillVo,
  BoardHealthItemVo,
  BoardMetaVo,
  BoardOverviewVo,
  BoardSourcesVo,
  BoardSyncLogPageDto,
  BoardOverviewDto,
  BoardSourceSummaryVo,
} from './dto/board.dto'
import { GrowthBoardStatEntity } from './entities/growth-board-stat.entity'
import { GrowthBoardSyncLogEntity } from './entities/growth-board-sync-log.entity'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxTaskEntity, OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import {
  DatahubBusinessError,
  DatahubClientService,
  DatahubRateLimitedError,
  DatahubUnavailableError,
} from '../../datahub-client/datahub-client.service'
import type { DatahubDatasetVo, DatahubProcessQuery, DatahubProcessVo } from '../../datahub-client/datahub-client.types'
/** 品类排行出参条数（设计 §六①） */
const CATEGORY_RANK_LIMIT = 10

/** 品类热力矩阵行数（Top 8 品类） */
const HEATMAP_ROW_LIMIT = 8

/** 买方 / 供应商榜单出参条数 */
const PARTY_TOP_LIMIT = 8

/** 品类环比参照：近 3 完整月 vs 前 3 完整月（锚定数据截至日，不随时间窗参数切片） */
const MOM_REFERENCE_MONTHS = 6

/** 来源健康读取的最近日志条数上限（幂等键按日去重后单源单环每日 1 行，覆盖近期重试足够） */
const RECENT_LOG_LIMIT = 200

/** 固定口径声明（scopeNote，设计 §六① 原文） */
const SCOPE_NOTE = '授标与供应商维度为窗口内全来源聚合（检索契约不支持按来源过滤），买方为流程级名称聚合未归并，供应商已过滤占位实体'

/** 防误读固定标注（notices） */
const OVERVIEW_NOTICES = [
  '预算金额为披露口径，非成交金额',
  '品类仅统计代表分类码，覆盖率随来源数据质量浮动',
  '金额按币种分组展示，跨币种不可加总',
]

/** 四舍五入到 4 位小数（比率统一 0-1 口径，前端渲染为百分比） */
function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

/** 安全比率：分母为 0 返回 null（不造 ∞） */
function safeRatio(part: number, whole: number): number | null {
  return whole > 0 ? round4(part / whole) : null
}

@Injectable()
export class BoardService {
  constructor(
    @InjectRepository(GrowthBoardStatEntity)
    private readonly statRepository: Repository<GrowthBoardStatEntity>,
    @InjectRepository(GrowthBoardSyncLogEntity)
    private readonly syncLogRepository: Repository<GrowthBoardSyncLogEntity>,
    @InjectRepository(OutboxTaskEntity)
    private readonly outboxTaskRepository: Repository<OutboxTaskEntity>,
    private readonly datahubClient: DatahubClientService,
  ) {}

  getCategories(): Promise<{ code: string, parent: string | null, zh: string, en: string }[]> {
    return this.statRepository.query('SELECT code, parent, zh, en FROM growth_cpv_category ORDER BY code')
  }

  /** 每个公告仅有一个主码。LIKE ANY 是布尔条件，勾选父子时同一行也只参与一次。 */
  private async selectedCpv(codes: string[], months: string[], patterns: string[]) {
    const stats: {
      source: string
      month: string
      code: string
      n: number
      qualifying: number
      missing: number
      amounts: Record<string, number>
    }[] = await this.statRepository.query(`
      SELECT source_code AS source, stat_month AS month, code, process_count AS n,
        qualifying_count AS qualifying, missing, amounts
      FROM growth_board_category_stat
      WHERE source_code=ANY($1) AND stat_month=ANY($2) AND code LIKE ANY($3)
      ORDER BY process_count DESC, code`, [codes, months, patterns])
    const grouped = new Map<string, GrowthBoardStatEntity>()
    const items = new Map<string, { code: string, count: number }[]>()
    const rows: GrowthBoardStatEntity[] = []
    for (const stat of stats) {
      const key = stat.source + ':' + stat.month
      let row = grouped.get(key)
      if (!row) {
        row = Object.assign(new GrowthBoardStatEntity(), {
          sourceCode: stat.source, statMonth: stat.month, currency: '',
          processCount: 0, qualifyingCount: 0, amountMissingCount: 0,
        })
        grouped.set(key, row)
        items.set(key, [])
        rows.push(row)
      }
      row.processCount += stat.n
      row.qualifyingCount += stat.qualifying
      row.amountMissingCount += stat.missing
      items.get(key)!.push({ code: stat.code, count: stat.n })
      for (const [currency, cents] of Object.entries(stat.amounts)) {
        rows.push(Object.assign(new GrowthBoardStatEntity(), {
          statMonth: stat.month, sourceCode: stat.source, currency, amountTotal: (cents / 100).toFixed(2),
        }))
      }
    }
    return { rows, items }
  }

  /** overview 聚合主端点：单一聚合端点一次返回全部图表载荷（查询端永远只读快照表，平台故障不受影响） */
  async getOverview(dto: BoardOverviewDto): Promise<BoardOverviewVo> {
    if (!this.datahubClient.isConfigured()) {
      return this.emptyOverview('not_configured')
    }

    const codes = this.resolveSourceCodes(dto.sources)
    const fetched = await this.statRepository
      .createQueryBuilder('row')
      .where('row.sourceCode IN (:...codes)', { codes: [...codes, BOARD_AWARDS_SOURCE_CODE] })
      .getMany()

    const base = fetched.filter(row => codes.includes(row.sourceCode))
    const allMonths = base.filter(row => row.dimType === 'month')
    if (!allMonths.length) return this.emptyOverview('never_synced')

    const start = allMonths.map(row => row.snapshotWindowStart).sort()[0]
    const end = this.resolveWindowEnd(allMonths)
    const { slices } = resolveSyncWindow(start, end)
    const { fromMonth, toMonth, division } = dto
    if ((fromMonth || toMonth) && (!fromMonth || !toMonth || fromMonth > toMonth
      || fromMonth < start.slice(0, 7) || toMonth > end.slice(0, 7))) {
      throw new BadRequestException('请选择快照覆盖范围内的起止月份')
    }
    const visible = fromMonth && toMonth
      ? slices.filter(slice => slice.monthStart.slice(0, 7) >= fromMonth && slice.monthStart.slice(0, 7) <= toMonth)
      : slices.slice(-dto.months)
    const months = visible.map(slice => slice.monthStart.slice(0, 7))
    const byMonth = new Map(visible.map(slice => [slice.monthStart.slice(0, 7), slice]))
    const inVisible = (row: GrowthBoardStatEntity): boolean => byMonth.has(row.statMonth)
    const divisionCounts: Record<string, number> = {}
    for (const row of base) {
      if (row.dimType === 'category_month' && !row.currency && inVisible(row) && row.dimKey.startsWith('CPV:')) {
        const key = row.dimKey.slice(4)
        divisionCounts[key] = (divisionCounts[key] ?? 0) + row.processCount
      }
    }
    if (dto.cpv && division) throw new BadRequestException('请勿同时提交新旧品类条件')
    const cpvStats: CpvStat[] | undefined = dto.cpvStats
      ? await this.statRepository.query(`
          SELECT code, source_code AS source, SUM(process_count)::int AS n, MAX(latest)::text AS latest
          FROM growth_board_category_stat WHERE source_code=ANY($1) AND stat_month=ANY($2)
          GROUP BY code, source_code`, [codes, months])
      : undefined
    const cpvIncomplete = cpvStats && codes.some(source =>
      cpvStats.filter(item => item.source === source).reduce((sum, item) => sum + item.n, 0)
      !== base.filter(row => row.sourceCode === source && row.dimType === 'category_month'
        && row.scheme === 'CPV' && !row.currency && inVisible(row)).reduce((sum, row) => sum + row.processCount, 0))
    const selected = dto.cpv ? await this.selectedCpv(codes, months, cpvPatterns(dto.cpv, dto.match === 'exact')) : null
    const scoped = !!selected || dto.months !== 12 || [division, dto.sources, fromMonth].some(Boolean)
    // 授标仅有全源快照，买卖方榜单仅有整窗快照，不能混入筛选结果。
    const rows = scoped
      ? base.filter(row => row.dimType !== 'buyer' && (!division || row.dimType !== 'category_month' || row.dimKey === `CPV:${division}`))
      : fetched
    const monthRows = selected?.rows ?? (division ? rows.filter(row => row.dimType === 'category_month') : allMonths)

    const logsByPair = await this.loadLatestLogs()
    const runningKeys = await this.loadRunningConnectionKeys()
    const sourceByCode = new Map(BOARD_SOURCES.map(source => [source.sourceCode, source]))

    // —— 口径元数据 ——
    const latestSuccess = this.pickLatestSuccess(logsByPair)
    const meta: BoardOverviewVo['meta'] = {
      availableFrom: start,
      availableTo: end,
      divisionCounts,
      windowStart: visible[0].monthStart,
      windowEnd: visible[visible.length - 1].monthEnd,
      dataStatus: this.resolveDataStatus(codes, logsByPair),
      lastSyncedAt: latestSuccess ? latestSuccess.createTime.getTime() : null,
      attribution: latestSuccess?.attribution ?? null,
      license: latestSuccess?.licenseMeta ?? [],
      snapshotVersion: latestSuccess?.snapshotVersion ?? null,
      sources: this.buildSourceSummaries(codes, rows, logsByPair),
    }

    // —— KPI ——
    const visibleMonthCountRows = monthRows.filter(row => row.currency === '' && inVisible(row))
    const processTotal = visibleMonthCountRows.reduce((sum, row) => sum + row.processCount, 0)
    const qualifyingPool = visibleMonthCountRows.reduce((sum, row) => sum + row.qualifyingCount, 0)
    const amountMissing = visibleMonthCountRows.reduce((sum, row) => sum + row.amountMissingCount, 0)
    // 缺日期行不进任何维度聚合（§4.6），口径取 sync_log.date_missing_count：可见来源最新成功 / 部分批次（已落快照）窗口级求和，
    // 失败批次未落快照不计入；时间窗切片只裁流程总数，缺日期计数与占比恒按快照全窗口径自洽（防误读纪律 #5，勿与金额缺失率混用）
    const dateMissing = codes.reduce((sum, code) => {
      const log = logsByPair.get(`${code}::process`)
      return log && log.status !== 'failed' ? sum + log.dateMissingCount : sum
    }, 0)
    const windowProcessTotal = allMonths.filter(row => row.currency === '').reduce((sum, row) => sum + row.processCount, 0)
    const excludedNoDate = { count: dateMissing, pct: safeRatio(dateMissing, windowProcessTotal) }

    const awardCountRows = rows.filter(row => row.dimType === 'award_month' && row.currency === '' && inVisible(row))
    const awardTotal = awardCountRows.reduce((sum, row) => sum + row.awardCount, 0)
    const awardExcluded = awardCountRows.reduce(
      (sum, row) => sum + row.amountMissingCount + row.amountTrimmedCount + row.amountZeroNegCount + row.amountMicroCount,
      0,
    )

    const buyerRows = rows.filter(row => row.dimType === 'buyer' && row.currency === '')
    const supplierRows = rows.filter(row => row.dimType === 'supplier' && row.currency === '')

    const awardRatio = safeRatio(awardTotal, processTotal)
    const kpi: BoardOverviewVo['kpi'] = {
      processTotal: {
        value: processTotal,
        note: `缺日期 ${this.formatPct(excludedNoDate.pct)} 未入月度统计`,
        excludedNoDate,
      },
      qualifyingPool: {
        value: qualifyingPool,
        note: '核心获客池：有分类码且披露金额为正的流程',
      },
      awardTotal: {
        value: awardTotal,
        note: `全来源口径 · 授标 / 流程比 ${this.formatPct(awardRatio)}`,
      },
      amountPool: this.buildAmountPool(monthRows.filter(row => inVisible(row)), processTotal, amountMissing),
      activeBuyers: {
        value: new Set(buyerRows.map(row => row.dimKey)).size,
        note: '流程级名称聚合 · 未做实体归并',
      },
      filteredSuppliers: {
        value: new Set(supplierRows.map(row => row.dimKey)).size,
        note: '已滤 natural person / --- / 空名占位',
      },
    }

    // —— 趋势（补零轴：完整月份轴无数据月补零，X 轴不断档；授标序列独立全来源口径） ——
    const monthlyTrend = this.buildMonthlyTrend(monthRows.filter(row => row.currency === '' && inVisible(row)), months, excludedNoDate)
    const awardTrend = {
      months,
      values: months.map(month => awardCountRows
        .filter(row => row.statMonth === month)
        .reduce((sum, row) => sum + row.awardCount, 0)),
    }

    // —— 品类排行（排名按可见窗口合计；环比锚定数据截至日的近 3 vs 前 3 完整月） ——
    const categoryRank = selected ? [] : this.buildCategoryRank(rows, months, meta.windowEnd)

    // —— 品类 × 市场热力（行内占比归一，中和德国 61% 规模失衡） ——
    const heatmap = this.buildHeatmap(selected ? [] : rows, months, sourceByCode)

    // —— 买方 / 供应商榜单（跨源按归一化名 GROUP BY；供应商行本身已是全源聚合） ——
    const buyerTop = this.groupPartyRows(buyerRows, 'processCount').slice(0, PARTY_TOP_LIMIT)
    const supplierTop = this.groupPartyRows(supplierRows, 'awardCount').slice(0, PARTY_TOP_LIMIT)

    // —— 授标金额按币种（award_month 金额行 GROUP BY currency；每柱独立标值，绝不跨币种累加） ——
    const currencyAmount = this.buildCurrencyAmount(
      rows.filter(row => row.dimType === 'award_month' && inVisible(row)),
      awardTotal,
      awardExcluded,
    )

    // —— 数据健康卡（status 判定：running > failed > 48h 滞后分界） ——
    const now = Date.now()
    const health: BoardHealthItemVo[] = BOARD_SOURCES.filter(source => codes.includes(source.sourceCode)).map((source) => {
      const sourceRows = rows.filter(row => row.sourceCode === source.sourceCode)
      const sourceMonthCount = monthRows.filter(row => row.sourceCode === source.sourceCode && row.currency === '' && inVisible(row))
      const sourceProcess = sourceMonthCount.reduce((sum, row) => sum + row.processCount, 0)
      const sourceMissing = sourceMonthCount.reduce((sum, row) => sum + row.amountMissingCount, 0)
      const log = logsByPair.get(`${source.sourceCode}::process`)
      const lastSyncAt = log ? log.createTime.getTime() : null
      let status: BoardHealthItemVo['status'] = lastSyncAt !== null && now - lastSyncAt < BOARD_HEALTH_STALE_MS ? 'good' : 'stale'
      if (log?.status === 'failed') status = 'failed'
      if (runningKeys.has(`board-sync:${source.sourceCode}`)) status = 'running'
      return {
        sourceCode: source.sourceCode,
        label: source.countryName,
        countryLabel: source.countryLabel,
        status,
        lastSyncAt,
        windowRows: sourceRows.length,
        amountMissingPct: safeRatio(sourceMissing, sourceProcess),
        license: source.license,
        snapshotVersion: log?.snapshotVersion ?? null,
      }
    })

    return {
      meta,
      cpvStats,
      cpvIncomplete,
      breakdown: visibleMonthCountRows.map((row) => {
        const slice = byMonth.get(row.statMonth)!
        return {
          sourceCode: row.sourceCode,
          dateFrom: slice.monthStart,
          dateTo: slice.monthEnd,
          count: row.processCount,
          qualifying: row.qualifyingCount,
          items: selected?.items.get(row.sourceCode + ':' + row.statMonth),
          sampleCode: row.sampleCodes?.[0],
        }
      }).sort((a, b) => b.dateFrom.localeCompare(a.dateFrom) || b.count - a.count),
      kpi,
      monthlyTrend,
      awardTrend,
      categoryRank,
      heatmap,
      buyerTop,
      supplierTop,
      currencyAmount,
      health,
      scopeNote: SCOPE_NOTE,
      notices: OVERVIEW_NOTICES,
    }
  }

  /** 明细钻取（唯一实时触平台的查询端点）：检索姿势封装固化 sort=date + 翻页原样重复全部参数 */
  async getDrill(dto: BoardDrillDto): Promise<BoardDrillVo> {
    if (!this.datahubClient.isConfigured()) {
      throw businessError(GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED.message, {
        code: GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED,
      })
    }

    // 来源准入守门（§4.1 准入清单是许可合规的唯一权威，与 triggerSync 同型校验）：
    // drill 是唯一实时触平台的查询通道，不在清单或未启用的来源码（如美源）不得透传平台检索
    if (dto.sourceCode) {
      const source = BOARD_SOURCES.find(item => item.sourceCode === dto.sourceCode)
      if (!source?.enabled) {
        throw businessError(GrowthErrorCode.BOARD_SOURCE_UNKNOWN.message, {
          code: GrowthErrorCode.BOARD_SOURCE_UNKNOWN,
        })
      }
    }

    const query: DatahubProcessQuery = {
      keyword: dto.keyword?.trim() ? dto.keyword.trim() : undefined,
      categoryCode: dto.categoryCode,
      dateFrom: dto.dateFrom?.slice(0, 10),
      dateTo: dto.dateTo?.slice(0, 10),
      sort: 'date',
      order: 'desc',
      pageSize: dto.pageSize,
      cursor: dto.cursor,
    }

    let page
    try {
      if (dto.sourceCode) query.sourceId = await this.datahubClient.resolveSourceId(dto.sourceCode)
      page = await this.datahubClient.searchProcesses(query)
    }
    catch (err: unknown) {
      // 限流 / 故障 / 熔断统一降级为 BOARD_DRILL_UNAVAILABLE（快照图表不受影响），message 携带 resetAt 可读文案
      let message = GrowthErrorCode.BOARD_DRILL_UNAVAILABLE.message
      if (err instanceof DatahubRateLimitedError) {
        message = `平台限流中${err.resetAt ? `，${err.resetAt} 复位` : ''}，请稍后重试`
      }
      else if (err instanceof DatahubUnavailableError || err instanceof DatahubBusinessError) {
        message = `明细实时检索暂不可用（${err.message}），请稍后重试`
      }
      throw businessError(message, { code: GrowthErrorCode.BOARD_DRILL_UNAVAILABLE })
    }

    const sourceByCode = new Map(BOARD_SOURCES.map(source => [source.sourceCode, source]))
    const notices: string[] = ['预算非成交口径']
    if (dto.categoryCode && !dto.dateFrom) notices.push('按代表分类码检索，非该品类组全量')
    if (dto.keyword) notices.push('关键词检索不区分字段')

    return {
      meta: {
        attribution: page.meta.attribution,
        license: page.meta.license,
        snapshotVersion: page.meta.snapshotVersion,
      },
      pagination: {
        cursor: page.pagination.cursor,
        hasMore: page.pagination.hasMore,
        pageSize: page.pagination.pageSize,
      },
      snapshotTotal: dto.dateFrom || dto.dateTo ? null : await this.resolveSnapshotTotal(dto),
      list: page.list.map((item: DatahubProcessVo) => ({
        id: item.id,
        ocid: item.ocid,
        title: item.title,
        buyerName: item.buyerName,
        stage: item.stage,
        processDate: item.processDate,
        amount: item.budgetAmount,
        currency: item.budgetCurrency,
        mainScheme: item.mainScheme,
        mainCode: item.mainCode,
        // 平台列表契约无来源字段：仅在按来源过滤时可填，未过滤为 null（前端显示「—」不虚构）
        sourceCode: dto.sourceCode ?? null,
        sourceLabel: dto.sourceCode ? sourceByCode.get(dto.sourceCode)?.countryName ?? null : null,
        sourceUrl: item.sourceUrl,
      })),
      notices,
    }
  }

  /** 同步状态（纯本地零平台调用）：sync_log 最新行 + outbox_task 只读查询 */
  async getSyncStatus(): Promise<BoardSyncStatusVo> {
    const window: BoardSyncWindow = resolveSyncWindow()
    const logsByPair = await this.loadLatestLogs()
    const runningKeys = await this.loadRunningConnectionKeys()

    const sources: BoardSyncStatusSourceVo[] = []
    const buildEntry = (sourceCode: string, syncKind: 'process' | 'awards', connectionKey: string): void => {
      const log = logsByPair.get(`${sourceCode}::${syncKind}`)
      sources.push({
        sourceCode,
        syncKind,
        lastStatus: log?.status ?? null,
        lastSyncedAt: log ? log.createTime.getTime() : null,
        lastDurationMs: log?.durationMs ?? null,
        fetchedRows: log ? log.fetchedRows : null,
        aggregatedRows: log ? log.aggregatedRows : null,
        errorMessage: log?.errorMessage ?? null,
        rateLimitedResetAt: log?.rateLimitedResetAt ? log.rateLimitedResetAt.getTime() : null,
        running: runningKeys.has(connectionKey),
      })
    }
    for (const source of BOARD_SOURCES.filter(item => item.enabled)) {
      buildEntry(source.sourceCode, 'process', `board-sync:${source.sourceCode}`)
    }
    buildEntry(BOARD_AWARDS_SOURCE_CODE, 'awards', BOARD_AWARDS_CONNECTION_KEY)

    const latestSuccess = this.pickLatestSuccess(logsByPair)
    return {
      configured: this.datahubClient.isConfigured(),
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      sources,
      attribution: latestSuccess?.attribution ?? null,
      license: latestSuccess?.licenseMeta ?? [],
      snapshotVersion: latestSuccess?.snapshotVersion ?? null,
    }
  }

  /** 数据源健康：getDatasets 实时与 BOARD_SOURCES 常量按 code 合并；datasets 失败回退常量并在 meta.dataStatus 标注 */
  async getSources(): Promise<BoardSourcesVo> {
    if (!this.datahubClient.isConfigured()) {
      throw businessError(GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED.message, {
        code: GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED,
      })
    }

    let datasets: DatahubDatasetVo[] | null = null
    try {
      datasets = await this.datahubClient.getDatasets()
    }
    catch {
      datasets = null // datasets 通道降级：回退准入常量，meta.dataStatus 标注 partial
    }
    const byCode = new Map((datasets ?? []).map(item => [item.code, item]))

    const window: BoardSyncWindow = resolveSyncWindow()
    const logsByPair = await this.loadLatestLogs()
    const latestSuccess = this.pickLatestSuccess(logsByPair)
    const meta: BoardMetaVo = {
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      dataStatus: datasets ? 'ok' : 'partial',
      lastSyncedAt: latestSuccess ? latestSuccess.createTime.getTime() : null,
      attribution: latestSuccess?.attribution ?? null,
      license: latestSuccess?.licenseMeta ?? [],
      snapshotVersion: latestSuccess?.snapshotVersion ?? null,
    }

    return {
      meta,
      sources: BOARD_SOURCES.map((config) => {
        const dataset = byCode.get(config.sourceCode)
        return {
          code: config.sourceCode,
          name: dataset?.name ?? config.countryName,
          country: config.countryLabel,
          status: dataset?.status ?? 'missing',
          coverageEnd: dataset?.coverageEnd ?? null,
          latestSnapshotRows: dataset?.latestSnapshot?.rows ?? null,
          latestSnapshotPublishedAt: dataset?.latestSnapshot?.publishedAt ?? null,
          enabled: config.enabled,
          pilot: config.pilot ?? false,
          license: config.license,
        }
      }),
    }
  }

  /** 同步批次日志分页（数据质量视图的批次明细对账） */
  async getSyncLogs(dto: BoardSyncLogPageDto): Promise<PageResult<BoardSyncLogVo>> {
    const qb = this.syncLogRepository
      .createQueryBuilder('log')
      .orderBy('log.createTime', 'DESC')
    if (dto.sourceCode) {
      qb.andWhere('log.sourceCode = :sourceCode', { sourceCode: dto.sourceCode })
    }
    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(record => this.toSyncLogVo(record)),
      total,
    }
  }

  // ———————— 内部：私有装配 ————————

  /** 来源过滤参数解析：交集准入清单；拒绝不在准入清单的来源 */
  private resolveSourceCodes(sources?: string): string[] {
    const allCodes = BOARD_SOURCES.filter(source => source.enabled).map(source => source.sourceCode)
    if (!sources) return allCodes
    const requested = sources.split(',').map(item => item.trim()).filter(Boolean)
    const filtered = allCodes.filter(code => requested.includes(code))
    if (!filtered.length || requested.some(code => !allCodes.includes(code))) throw new BadRequestException('来源不可用')
    return filtered
  }

  /** 空结构 VO（not_configured / never_synced 共用）：结构完整、kpis 全 0、补零轴全零，不抛错 */
  private emptyOverview(dataStatus: BoardMetaVo['dataStatus']): BoardOverviewVo {
    const window: BoardSyncWindow = resolveSyncWindow()
    const months = window.slices.map(slice => slice.monthStart.slice(0, 7))
    return {
      meta: {
        windowStart: window.windowStart,
        windowEnd: window.windowEnd,
        dataStatus,
        lastSyncedAt: null,
        attribution: null,
        license: [],
        snapshotVersion: null,
        sources: [],
      },
      kpi: {
        processTotal: { value: 0, note: '暂无快照数据', excludedNoDate: { count: 0, pct: null } },
        qualifyingPool: { value: 0, note: '核心获客池：有分类码且披露金额为正的流程' },
        awardTotal: { value: 0, note: '全来源口径 · 授标 / 流程比 —' },
        amountPool: { primary: null, currencyCount: 0, missingPct: null, note: '披露金额按币种分组展示，绝不跨币种累加' },
        activeBuyers: { value: 0, note: '流程级名称聚合 · 未做实体归并' },
        filteredSuppliers: { value: 0, note: '已滤 natural person / --- / 空名占位' },
      },
      monthlyTrend: { months, series: [], total: months.map(() => 0), excludedNoDate: { count: 0, pct: null } },
      awardTrend: { months, values: months.map(() => 0) },
      categoryRank: [],
      heatmap: { rows: [], cols: [], cells: [], mode: 'rowShare' },
      buyerTop: [],
      supplierTop: [],
      currencyAmount: [],
      health: BOARD_SOURCES.filter(source => source.enabled).map(source => ({
        sourceCode: source.sourceCode,
        label: source.countryName,
        countryLabel: source.countryLabel,
        status: 'stale',
        lastSyncAt: null,
        windowRows: 0,
        amountMissingPct: null,
        license: source.license,
        snapshotVersion: null,
      })),
      scopeNote: SCOPE_NOTE,
      notices: OVERVIEW_NOTICES,
    }
  }

  /** 最近批次日志：按 (sourceCode, syncKind) 取最新一行（createTime 倒序首见） */
  private async loadLatestLogs(): Promise<Map<string, GrowthBoardSyncLogEntity>> {
    const rows = await this.syncLogRepository
      .createQueryBuilder('log')
      .orderBy('log.createTime', 'DESC')
      .limit(RECENT_LOG_LIMIT)
      .getMany()
    const map = new Map<string, GrowthBoardSyncLogEntity>()
    for (const row of rows) {
      const key = `${row.sourceCode}::${row.syncKind}`
      if (!map.has(key)) map.set(key, row)
    }
    return map
  }

  /** 同步中判定：同 connectionKey 的 outbox_task 存在待执行或执行中的任务 */
  private async loadRunningConnectionKeys(): Promise<Set<string>> {
    const rows = await this.outboxTaskRepository
      .createQueryBuilder('task')
      .select('task.connectionKey', 'connectionKey')
      .where('task.status IN (:...statuses)', { statuses: [OutboxTaskStatus.PENDING, OutboxTaskStatus.PROCESSING] })
      .andWhere('task.connectionKey LIKE :prefix', { prefix: 'board-sync:%' })
      .getRawMany<{ connectionKey: string | null }>()
    return new Set(rows.map(row => row.connectionKey ?? ''))
  }

  private pickLatestSuccess(logsByPair: Map<string, GrowthBoardSyncLogEntity>): GrowthBoardSyncLogEntity | null {
    let latest: GrowthBoardSyncLogEntity | null = null
    for (const log of logsByPair.values()) {
      if (log.status !== 'success') continue
      if (!latest || log.createTime > latest.createTime) latest = log
    }
    return latest
  }

  private resolveDataStatus(codes: string[], logsByPair: Map<string, GrowthBoardSyncLogEntity>): BoardMetaVo['dataStatus'] {
    for (const code of codes) {
      const log = logsByPair.get(`${code}::process`)
      if (log && log.status !== 'success') return 'partial'
    }
    return 'ok'
  }

  private resolveWindowEnd(rows: GrowthBoardStatEntity[]): string {
    let end = ''
    for (const row of rows) {
      if (row.snapshotWindowEnd > end) end = row.snapshotWindowEnd
    }
    return end
  }

  private buildSourceSummaries(
    codes: string[],
    rows: GrowthBoardStatEntity[],
    logsByPair: Map<string, GrowthBoardSyncLogEntity>,
  ): BoardSourceSummaryVo[] {
    const summaries: BoardSourceSummaryVo[] = []
    for (const code of codes) {
      const sourceRows = rows.filter(row => row.sourceCode === code)
      if (sourceRows.length === 0) continue // 快照同步过的来源才出现
      const source = BOARD_SOURCES.find(item => item.sourceCode === code)
      const log = logsByPair.get(`${code}::process`)
      summaries.push({
        sourceCode: code,
        label: source ? `${source.countryName}（${code}）` : code,
        countryLabel: source?.countryLabel ?? '',
        countryName: source?.countryName ?? '',
        license: source?.license ?? '',
        windowRows: sourceRows.length,
        syncStatus: log?.status ?? 'none',
        lastSyncedAt: log ? log.createTime.getTime() : null,
      })
    }
    return summaries
  }

  /** 披露金额池（主币种 + 币种数 + 缺失率）：绝不跨币种累加的正面表达 */
  private buildAmountPool(
    monthRows: GrowthBoardStatEntity[],
    processTotal: number,
    amountMissing: number,
  ): BoardOverviewVo['kpi']['amountPool'] {
    const byCurrency = new Map<string, number>()
    for (const row of monthRows) {
      if (row.currency === '') continue
      byCurrency.set(row.currency, (byCurrency.get(row.currency) ?? 0) + Number(row.amountTotal))
    }
    let primary: { currency: string, total: number } | null = null
    for (const [currency, total] of byCurrency) {
      if (!primary || total > primary.total) primary = { currency, total }
    }
    return {
      primary,
      currencyCount: byCurrency.size,
      missingPct: safeRatio(amountMissing, processTotal),
      note: '披露金额按币种分组展示，绝不跨币种累加',
    }
  }

  private buildMonthlyTrend(
    monthCountRows: GrowthBoardStatEntity[],
    months: string[],
    excludedNoDate: BoardOverviewVo['monthlyTrend']['excludedNoDate'],
  ): BoardOverviewVo['monthlyTrend'] {
    const series = new Map<string, { label: string, values: number[] }>()
    for (const row of monthCountRows) {
      let entry = series.get(row.sourceCode)
      if (!entry) {
        const source = BOARD_SOURCES.find(item => item.sourceCode === row.sourceCode)
        entry = { label: source ? `${source.countryName}（${row.sourceCode}）` : row.sourceCode, values: months.map(() => 0) }
        series.set(row.sourceCode, entry)
      }
      const index = months.indexOf(row.statMonth)
      if (index >= 0) entry.values[index] += row.processCount
    }
    return {
      months,
      series: [...series.entries()].map(([sourceCode, entry]) => ({ sourceCode, label: entry.label, values: entry.values })),
      total: months.map(month => monthCountRows
        .filter(row => row.statMonth === month)
        .reduce((sum, row) => sum + row.processCount, 0)),
      excludedNoDate,
    }
  }

  private buildCategoryRank(
    rows: GrowthBoardStatEntity[],
    months: string[],
    windowEnd: string,
  ): BoardCategoryRankItemVo[] {
    const visibleSet = new Set(months)
    const categoryCountRows = rows.filter(row => row.dimType === 'category_month' && row.currency === '')
    const referenceMonths = lastCompleteMonths(windowEnd, MOM_REFERENCE_MONTHS)
    const recent3 = new Set(referenceMonths.slice(-3))
    const prev3 = new Set(referenceMonths.slice(0, 3))

    const grouped = new Map<string, GrowthBoardStatEntity[]>()
    for (const row of categoryCountRows) {
      const list = grouped.get(row.dimKey) ?? []
      list.push(row)
      grouped.set(row.dimKey, list)
    }

    const items: BoardCategoryRankItemVo[] = []
    for (const [dimKey, list] of grouped) {
      const processCount = list
        .filter(row => visibleSet.has(row.statMonth))
        .reduce((sum, row) => sum + row.processCount, 0)
      if (!processCount) continue
      const recentSum = list.filter(row => recent3.has(row.statMonth)).reduce((sum, row) => sum + row.processCount, 0)
      const prevSum = list.filter(row => prev3.has(row.statMonth)).reduce((sum, row) => sum + row.processCount, 0)
      const pct = prevSum > 0 ? round4((recentSum - prevSum) / prevSum) : null
      items.push({
        dimKey,
        scheme: list[0]?.scheme ?? '',
        division: dimKey.split(':')[1] ?? '',
        processCount,
        awardCount: list.reduce((sum, row) => sum + row.awardCount, 0),
        mom: {
          pct,
          dir: pct === null || pct === 0 ? 'none' : pct > 0 ? 'up' : 'down',
          basis: '近 3 月 vs 前 3 月',
        },
        sampleCodes: list.find(row => row.sampleCodes && row.sampleCodes.length > 0)?.sampleCodes ?? [],
      })
    }

    return items.sort((a, b) => b.processCount - a.processCount).slice(0, CATEGORY_RANK_LIMIT)
  }

  /**
   * 品类 × 市场热力：行 = Top 8 品类（可见窗口合计），列 = 市场国别；
   * 单元格 = 该国别下各来源（来源→国别映射推导）品类行合计；rowShare = 品类行内占比归一。
   */
  private buildHeatmap(
    rows: GrowthBoardStatEntity[],
    months: string[],
    sourceByCode: Map<string, { countryLabel: string, countryName: string }>,
  ): BoardOverviewVo['heatmap'] {
    const visibleSet = new Set(months)
    const categoryCountRows = rows.filter(row => row.dimType === 'category_month' && row.currency === '')

    const categoryTotals = new Map<string, number>()
    const cellCounts = new Map<string, number>()
    for (const row of categoryCountRows) {
      if (!visibleSet.has(row.statMonth)) continue
      categoryTotals.set(row.dimKey, (categoryTotals.get(row.dimKey) ?? 0) + row.processCount)
      const countryLabel = sourceByCode.get(row.sourceCode)?.countryLabel ?? row.sourceCode
      const cellKey = `${row.dimKey}::${countryLabel}`
      cellCounts.set(cellKey, (cellCounts.get(cellKey) ?? 0) + row.processCount)
    }

    const rowKeys = [...categoryTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, HEATMAP_ROW_LIMIT)
      .map(([key]) => key)

    const colLabels = new Map<string, string>()
    for (const row of rows) {
      if (row.dimType !== 'country_month') continue
      if (!colLabels.has(row.dimKey)) colLabels.set(row.dimKey, row.dimName !== '' ? row.dimName : row.dimKey)
    }

    const cells: BoardOverviewVo['heatmap']['cells'] = []
    for (const rowKey of rowKeys) {
      const rowTotal = categoryTotals.get(rowKey) ?? 0
      for (const [colCode] of colLabels) {
        const count = cellCounts.get(`${rowKey}::${colCode}`) ?? 0
        cells.push({ rowKey, colCode, count, rowShare: safeRatio(count, rowTotal) ?? 0 })
      }
    }

    return {
      rows: rowKeys.map(key => ({ key })),
      cols: [...colLabels.entries()].map(([code, label]) => ({ code, label, countryLabel: code })),
      cells,
      mode: 'rowShare',
    }
  }

  /** 买方 / 供应商跨源合并：dimKey 归一化名 GROUP BY（同名多写未合并——未归并口径的显式保留） */
  private groupPartyRows(
    rows: GrowthBoardStatEntity[],
    metric: 'processCount' | 'awardCount',
  ): BoardOverviewVo['buyerTop'] {
    const grouped = new Map<string, BoardOverviewVo['buyerTop'][number]>()
    for (const row of rows) {
      const existing = grouped.get(row.dimKey)
      if (existing) {
        existing.processCount += row.processCount
        existing.awardCount += row.awardCount
        existing.recent3mCount += row.recent3mCount
        if (row.lastActivityMonth > existing.lastActivityMonth) existing.lastActivityMonth = row.lastActivityMonth
      }
      else {
        grouped.set(row.dimKey, {
          name: row.dimName !== '' ? row.dimName : row.dimKey,
          processCount: row.processCount,
          awardCount: row.awardCount,
          recent3mCount: row.recent3mCount,
          lastActivityMonth: row.lastActivityMonth,
        })
      }
    }
    return [...grouped.values()].sort((a, b) => b[metric] - a[metric])
  }

  private buildCurrencyAmount(
    awardRows: GrowthBoardStatEntity[],
    awardTotal: number,
    awardExcluded: number,
  ): BoardOverviewVo['currencyAmount'] {
    const missingPct = safeRatio(awardExcluded, awardTotal)
    const byCurrency = new Map<string, { amount: number, awardCount: number }>()
    for (const row of awardRows) {
      if (row.currency === '') continue
      const bucket = byCurrency.get(row.currency) ?? { amount: 0, awardCount: 0 }
      bucket.amount += Number(row.amountTotal)
      bucket.awardCount += row.processCount
      byCurrency.set(row.currency, bucket)
    }
    return [...byCurrency.entries()]
      .map(([currency, bucket]) => ({ currency, amount: bucket.amount, awardCount: bucket.awardCount, missingPct }))
      .sort((a, b) => b.amount - a.amount)
  }

  /** 快照窗口计数（明细区头「近 12 月共 N 条 · 显示最新 20 条」的 N）：规避深翻页时延，非平台搜索 total */
  private async resolveSnapshotTotal(dto: BoardDrillDto): Promise<number | null> {
    try {
      if (dto.keyword) return null // 关键词命中的行集快照无法对齐，不给误导性计数
      if (dto.categoryCode) {
        const prefix = dto.categoryCode.slice(0, 2)
        // 分母按 scheme 唯一归属（平台现实：CPV 恒 8 位 / NAICS 恒 6 位）；同前缀数字跨 scheme 不合并（§4.6），
        // 仅 7 位歧义码保留双查兜底——否则 CPV:33 与 NAICS:33 会被同格钻取双计
        const scheme = dto.categoryCode.length === 8 ? 'CPV' : dto.categoryCode.length === 6 ? 'NAICS' : null
        const dimKeys = scheme ? [`${scheme}:${prefix}`] : [`CPV:${prefix}`, `NAICS:${prefix}`]
        const rows = await this.statRepository
          .createQueryBuilder('row')
          .where('row.dimType = :dimType', { dimType: 'category_month' })
          .andWhere('row.currency = :currency', { currency: '' })
          .andWhere('row.dimKey IN (:...dimKeys)', { dimKeys })
          .getMany()
        return rows
          .filter(row => row.dimType === 'category_month' && row.currency === '')
          .reduce((sum, row) => sum + row.processCount, 0)
      }
      const qb = this.statRepository
        .createQueryBuilder('row')
        .where('row.dimType = :dimType', { dimType: 'month' })
        .andWhere('row.currency = :currency', { currency: '' })
      if (dto.sourceCode) qb.andWhere('row.sourceCode = :sourceCode', { sourceCode: dto.sourceCode })
      const rows = await qb.getMany()
      return rows
        .filter(row => row.dimType === 'month' && row.currency === '')
        .reduce((sum, row) => sum + row.processCount, 0)
    }
    catch {
      return null // 快照计数是辅助信息，查询失败不阻塞钻取
    }
  }

  private formatPct(ratio: number | null): string {
    return ratio === null ? '—' : `${round4(ratio * 100)}%`
  }

  private toSyncLogVo(record: GrowthBoardSyncLogEntity): BoardSyncLogVo {
    return {
      id: record.id,
      sourceCode: record.sourceCode,
      syncKind: record.syncKind,
      triggerKind: record.triggerKind,
      windowStart: record.windowStart,
      windowEnd: record.windowEnd,
      status: record.status,
      fetchedPages: record.fetchedPages,
      fetchedRows: record.fetchedRows,
      aggregatedRows: record.aggregatedRows,
      dateMissingCount: record.dateMissingCount,
      placeholderSupplierCount: record.placeholderSupplierCount,
      trimmedAmountCount: record.trimmedAmountCount,
      zeroNegAmountCount: record.zeroNegAmountCount,
      microAmountCount: record.microAmountCount,
      errorMessage: record.errorMessage,
      rateLimitedResetAt: record.rateLimitedResetAt ? record.rateLimitedResetAt.getTime() : null,
      licenseMeta: record.licenseMeta,
      attribution: record.attribution,
      snapshotVersion: record.snapshotVersion,
      durationMs: record.durationMs,
      finishedAt: record.finishedAt ? record.finishedAt.getTime() : null,
      createTime: record.createTime.getTime(),
    }
  }
}
