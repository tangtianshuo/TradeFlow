/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板同步编排服务：手动触发入队（§4.4）、月片并发拉取 → 内存单遍聚合 → 事务先删后插落快照 → sync_log 批次日志
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import {
  accumulateAwardRows,
  accumulateProcessRows,
  buildAwardStatRows,
  buildProcessStatRows,
  createAwardAggregator,
  createProcessAggregator,
} from './board-aggregator'
import type { BoardStatRowInsert } from './board-aggregator'
import { replaceCategories, type CodeCells } from './board-cpv'
import { BoardFetchService } from './board-fetch.service'
import type { MonthSlice, SliceOutcome } from './board-fetch.service'
import {
  BOARD_AWARDS_CONNECTION_KEY,
  BOARD_AWARDS_SOURCE_CODE,
  BOARD_SOURCES,
  BOARD_SOURCE_DEFAULT_CURRENCY,
  BOARD_SYNC_WINDOW_MONTHS,
} from './board.constants'
import type { BoardSyncTaskPayload } from './board.constants'
import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import type { BoardSyncTriggerDto, BoardSyncTriggerVo } from './dto/board.dto'
import { GrowthBoardStatEntity } from './entities/growth-board-stat.entity'
import { businessError } from '../../../common/exceptions/business-error'
import { OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import { OutboxService } from '../../../worker/outbox.service'
import type { OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { DatahubClientService } from '../../datahub-client/datahub-client.service'
import type { DatahubResponseMeta } from '../../datahub-client/datahub-client.types'
import { GrowthErrorCode } from '../error-codes'
import { formatUtcDate } from '../gsc/gsc-sync.handler'
import { GrowthBoardSyncLogEntity } from './entities/growth-board-sync-log.entity'
import type { GrowthBoardSyncStatus } from './entities/growth-board-sync-log.entity'

/** 同步窗口：闭区间 ISO 日期 + 逐月切片（keyset 深翻页尾部时延随片深度重置） */
export interface BoardSyncWindow {
  windowStart: string
  windowEnd: string
  slices: MonthSlice[]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function monthLastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function addMonths(year: number, month: number, delta: number): { year: number, month: number } {
  const total = year * 12 + (month - 1) + delta
  return { year: Math.floor(total / 12), month: (total % 12) + 1 }
}

/**
 * 解析同步窗口（缺省滚动 12 自然月）：起点 = windowEnd 当月往前推 11 个月的月初；
 * 返回逐月切片（dateFrom = max(月初, windowStart)，dateTo = min(月末, windowEnd)）。
 */
export function resolveSyncWindow(windowStart?: string, windowEnd?: string): BoardSyncWindow {
  const end = (windowEnd ?? formatUtcDate(new Date())).slice(0, 10)
  let start: string
  if (windowStart) {
    start = windowStart.slice(0, 10)
  }
  else {
    const { year, month } = addMonths(Number(end.slice(0, 4)), Number(end.slice(5, 7)), -(BOARD_SYNC_WINDOW_MONTHS - 1))
    start = `${year}-${pad2(month)}-01`
  }
  if (start > end) {
    throw businessError(GrowthErrorCode.BOARD_WINDOW_INVALID.message, {
      code: GrowthErrorCode.BOARD_WINDOW_INVALID,
    })
  }

  const slices: MonthSlice[] = []
  let { year, month } = { year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) }
  while (true) {
    const monthFirst = `${year}-${pad2(month)}-01`
    const monthLast = `${year}-${pad2(month)}-${pad2(monthLastDay(year, month))}`
    slices.push({
      monthStart: monthFirst < start ? start : monthFirst,
      monthEnd: monthLast > end ? end : monthLast,
    })
    if (monthLast >= end) break
    const next = addMonths(year, month, 1)
    year = next.year
    month = next.month
  }
  return { windowStart: start, windowEnd: end, slices }
}

/** 生成幂等键（与周期任务源共用同格式——同日手动 + 自动互相去重的前提） */
export function boardSyncIdempotencyKey(sourceCode: string, day: string): string {
  return `growth:board:sync:${sourceCode}:${day}`
}

/** partial 批次的 error_message（机器可读前缀 + 人类可读详情） */
function buildPartialMessage(rateLimited: SliceOutcome[], truncated: SliceOutcome[], sliceCount: number): string {
  const parts: string[] = []
  if (rateLimited.length > 0) {
    parts.push(`rate_limited: ${rateLimited.length}/${sliceCount} 个月片因平台限流中止`)
  }
  if (truncated.length > 0) {
    parts.push(`truncated: ${truncated.length}/${sliceCount} 个月片触及单片页数上限截尾`)
  }
  return parts.join('；')
}

@Injectable()
export class BoardSyncService {
  private readonly logger = new Logger(BoardSyncService.name)

  constructor(
    @InjectRepository(GrowthBoardSyncLogEntity)
    private readonly syncLogRepository: Repository<GrowthBoardSyncLogEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly datahubClient: DatahubClientService,
    private readonly fetchService: BoardFetchService,
    private readonly outboxService: OutboxService,
  ) {}

  /** datahub 凭据是否齐备（菜单隐藏与未配置态的唯一判断源） */
  isConfigured(): boolean {
    return this.datahubClient.isConfigured()
  }

  /** 手动触发同步（§4.4）：缺省入队全部 enabled 来源 + 授标环共 N+1 条；同日与周期任务共用幂等键互斥 */
  async triggerSync(dto: BoardSyncTriggerDto): Promise<BoardSyncTriggerVo> {
    if (!this.datahubClient.isConfigured()) {
      throw businessError(GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED.message, {
        code: GrowthErrorCode.BOARD_DATAHUB_NOT_CONFIGURED,
      })
    }

    const windowStart = dto.dateFrom?.slice(0, 10)
    const windowEnd = dto.dateTo?.slice(0, 10)
    if (windowStart && windowEnd && windowStart > windowEnd) {
      throw businessError(GrowthErrorCode.BOARD_WINDOW_INVALID.message, {
        code: GrowthErrorCode.BOARD_WINDOW_INVALID,
      })
    }
    // 窗口合法性复用解析器兜底（单边缺省时与滚动窗口起点比较）；
    // 快照恒为单一完整窗口（§4.7 按来源全删全插）：补数窗口过窄会按短窗删插截短快照（其余月份维度行被删且不回填），直接拒绝
    if (windowStart || windowEnd) {
      const resolved = resolveSyncWindow(windowStart, windowEnd)
      if (resolved.slices.length < BOARD_SYNC_WINDOW_MONTHS) {
        throw businessError(
          `同步窗口过窄（${resolved.slices.length} 个月）：补数窗口须覆盖完整滚动 ${BOARD_SYNC_WINDOW_MONTHS} 个月窗口，否则会截短快照`,
          { code: GrowthErrorCode.BOARD_WINDOW_INVALID },
        )
      }
    }

    const day = formatUtcDate(new Date())
    const tasks: BoardSyncTriggerVo['tasks'] = []
    /** sourceCode 入参：流程环为实际来源码；授标环传键段 'awards'（幂等键与周期任务源同格式） */
    const enqueueOne = async (syncKind: 'process' | 'awards', sourceCode: string): Promise<void> => {
      const idempotencyKey = boardSyncIdempotencyKey(sourceCode, day)
      const input = {
        taskType: GROWTH_OUTBOX_TASKS.BOARD_SYNC,
        idempotencyKey,
        connectionKey: syncKind === 'awards' ? BOARD_AWARDS_CONNECTION_KEY : `board-sync:${sourceCode}`,
        isOutbound: false,
        payload: {
          syncKind,
          sourceCode: syncKind === 'process' ? sourceCode : undefined,
          windowStart,
          windowEnd,
          triggerKind: 'manual',
        },
      }
      const { task, deduplicated } = await this.outboxService.enqueue(input)
      let state: BoardSyncTriggerVo['tasks'][number]['state'] = 'queued'
      if (deduplicated) {
        switch (task.status) {
          case OutboxTaskStatus.DEAD:
            state = await this.outboxService.retryDead(task.id, input) ? 'retried' : 'changed'
            break
          case OutboxTaskStatus.PENDING:
          case OutboxTaskStatus.PROCESSING:
            state = 'active'
            break
          case OutboxTaskStatus.SUCCEEDED:
            state = task.result?.skipped ? 'blocked' : task.result?.status === 'partial' ? 'partial' : 'completed'
            break
          default:
            state = 'blocked'
        }
      }
      tasks.push({
        taskId: task.id,
        state,
        sourceCode: syncKind === 'awards' ? BOARD_AWARDS_SOURCE_CODE : sourceCode,
        syncKind,
        idempotencyKey,
        deduplicated: deduplicated && state !== 'retried',
      })
    }

    if (dto.sourceCode) {
      const source = BOARD_SOURCES.find(item => item.sourceCode === dto.sourceCode)
      if (!source?.enabled) {
        throw businessError(GrowthErrorCode.BOARD_SOURCE_UNKNOWN.message, {
          code: GrowthErrorCode.BOARD_SOURCE_UNKNOWN,
        })
      }
      await enqueueOne('process', source.sourceCode)
    }
    else {
      for (const source of BOARD_SOURCES.filter(item => item.enabled)) {
        await enqueueOne('process', source.sourceCode)
      }
      await enqueueOne('awards', 'awards')
    }

    return { tasks }
  }

  /** 流程环：单来源 12 月片并发拉取 → 聚合 → 事务删插（WHERE source_code = 来源码）→ sync_log */
  async syncSource(payload: BoardSyncTaskPayload): Promise<OutboxTaskOutcome> {
    const startedAt = Date.now()
    const window = resolveSyncWindow(payload.windowStart, payload.windowEnd)
    const source = BOARD_SOURCES.find(item => item.sourceCode === payload.sourceCode)
    if (!source?.enabled) {
      // 来源缺失（准入清单变更窗口期）：写 failed 日志行，返回 succeeded 防无效重试烧配额
      await this.writeSyncLog({
        sourceCode: payload.sourceCode ?? '',
        syncKind: 'process',
        triggerKind: payload.triggerKind ?? 'cron',
        window,
        status: 'failed',
        errorMessage: `source_missing: 来源 ${payload.sourceCode ?? '(空)'} 不在准入清单或已停用`,
        fetchedPages: 0,
        fetchedRows: 0,
        aggregatedRows: 0,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
      })
      return { outcome: 'succeeded', result: { skipped: true, reason: '来源不在准入清单或已停用' } }
    }

    const agg = createProcessAggregator(source.sourceCode, source.countryLabel, source.countryName)
    const fallbackCurrency = BOARD_SOURCE_DEFAULT_CURRENCY[source.countryLabel]
    try {
      const sourceId = await this.datahubClient.resolveSourceId(source.sourceCode)
      const outcomes = await this.fetchService.fetchWindowSlices(window.slices, slice =>
        this.fetchService.fetchProcessSlice(sourceId, slice.monthStart, slice.monthEnd, (rows, meta) => {
          agg.meta.pages += 1 // 失败路径对账「失败行也记部分成果」（§4.8）：逐页回调即计页，成功路径由 finalize 按结局汇总覆盖
          accumulateProcessRows(agg, rows, { fallbackCurrency, meta })
        }),
      )
      return await this.finalizeProcessRun(agg, outcomes, window, payload, startedAt)
    }
    catch (err: unknown) {
      // Unavailable / 网络错误 / 熔断冷却：写 failed 日志行后原样上抛，交 Outbox 指数退避重拉整任务
      const message = err instanceof Error ? err.message : String(err)
      await this.writeSyncLog({
        sourceCode: source.sourceCode,
        syncKind: 'process',
        triggerKind: payload.triggerKind ?? 'cron',
        window,
        status: 'failed',
        errorMessage: `unavailable: ${message}`,
        fetchedPages: agg.meta.pages,
        fetchedRows: agg.meta.fetchedRows,
        aggregatedRows: 0,
        counters: agg.meta,
        licenseMeta: agg.meta.lastMeta?.license ?? null,
        attribution: agg.meta.lastMeta?.attribution ?? null,
        snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
      })
      throw err
    }
  }

  /** 授标环：全源 12 月片并发拉取（契约无 sourceId）→ 聚合 → 事务删插（WHERE source_code = 'ALL'）→ sync_log */
  async syncAwards(payload: BoardSyncTaskPayload): Promise<OutboxTaskOutcome> {
    const startedAt = Date.now()
    const window = resolveSyncWindow(payload.windowStart, payload.windowEnd)
    const agg = createAwardAggregator()
    try {
      const outcomes = await this.fetchService.fetchWindowSlices(window.slices, slice =>
        this.fetchService.fetchAwardSlice(slice.monthStart, slice.monthEnd, (rows, meta) => {
          agg.meta.pages += 1 // 失败路径对账「失败行也记部分成果」（§4.8）：逐页回调即计页，成功路径由结局汇总覆盖
          accumulateAwardRows(agg, rows, { meta })
        }),
      )
      const pages = outcomes.reduce((sum, item) => sum + item.pages, 0)
      agg.meta.pages = pages
      const rateLimited = outcomes.filter(item => item.outcome === 'rate_limited')
      const truncated = outcomes.filter(item => item.outcome === 'truncated')
      const status: GrowthBoardSyncStatus = rateLimited.length + truncated.length > 0 ? 'partial' : 'success'
      const firstResetAt = rateLimited.find(item => item.resetAt)?.resetAt ?? null

      const rows = buildAwardStatRows(agg, {
        windowStart: window.windowStart,
        windowEnd: window.windowEnd,
        computedAt: new Date(),
        snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
      })
      const aggregatedRows = await this.persistSourceRows(BOARD_AWARDS_SOURCE_CODE, rows)

      await this.writeSyncLog({
        sourceCode: BOARD_AWARDS_SOURCE_CODE,
        syncKind: 'awards',
        triggerKind: payload.triggerKind ?? 'cron',
        window,
        status,
        errorMessage: buildPartialMessage(rateLimited, truncated, outcomes.length),
        rateLimitedResetAt: firstResetAt,
        fetchedPages: pages,
        fetchedRows: agg.meta.fetchedRows,
        aggregatedRows,
        counters: agg.meta,
        licenseMeta: agg.meta.lastMeta?.license ?? null,
        attribution: agg.meta.lastMeta?.attribution ?? null,
        snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
      })

      this.logger.log(
        `获客看板授标环同步完成：状态 ${status}，实拉 ${pages} 页 / ${agg.meta.fetchedRows} 行，落表 ${aggregatedRows} 行`,
      )
      return {
        outcome: 'succeeded',
        result: {
          sourceCode: BOARD_AWARDS_SOURCE_CODE,
          syncKind: 'awards',
          status,
          fetchedPages: pages,
          fetchedRows: agg.meta.fetchedRows,
          aggregatedRows,
        },
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      await this.writeSyncLog({
        sourceCode: BOARD_AWARDS_SOURCE_CODE,
        syncKind: 'awards',
        triggerKind: payload.triggerKind ?? 'cron',
        window,
        status: 'failed',
        errorMessage: `unavailable: ${message}`,
        fetchedPages: agg.meta.pages,
        fetchedRows: agg.meta.fetchedRows,
        aggregatedRows: 0,
        counters: agg.meta,
        licenseMeta: agg.meta.lastMeta?.license ?? null,
        attribution: agg.meta.lastMeta?.attribution ?? null,
        snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
      })
      throw err
    }
  }

  private async finalizeProcessRun(
    agg: ReturnType<typeof createProcessAggregator>,
    outcomes: SliceOutcome[],
    window: BoardSyncWindow,
    payload: BoardSyncTaskPayload,
    startedAt: number,
  ): Promise<OutboxTaskOutcome> {
    const pages = outcomes.reduce((sum, item) => sum + item.pages, 0)
    agg.meta.pages = pages
    const rateLimited = outcomes.filter(item => item.outcome === 'rate_limited')
    const truncated = outcomes.filter(item => item.outcome === 'truncated')
    // 429 / 截尾均为部分成功：handler 返回 succeeded 不触发 Outbox 退避（退避重试会重拉整任务烧配额），次日 cron 自然覆盖
    const status: GrowthBoardSyncStatus = rateLimited.length + truncated.length > 0 ? 'partial' : 'success'
    const firstResetAt = rateLimited.find(item => item.resetAt)?.resetAt ?? null

    const rows = buildProcessStatRows(agg, {
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      computedAt: new Date(),
      snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
    })
    const aggregatedRows = await this.persistSourceRows(agg.sourceCode, rows, agg.cpv)

    await this.writeSyncLog({
      sourceCode: agg.sourceCode,
      syncKind: 'process',
      triggerKind: payload.triggerKind ?? 'cron',
      window,
      status,
      errorMessage: buildPartialMessage(rateLimited, truncated, outcomes.length),
      rateLimitedResetAt: firstResetAt,
      fetchedPages: pages,
      fetchedRows: agg.meta.fetchedRows,
      aggregatedRows,
      counters: agg.meta,
      licenseMeta: agg.meta.lastMeta?.license ?? null,
      attribution: agg.meta.lastMeta?.attribution ?? null,
      snapshotVersion: agg.meta.lastMeta?.snapshotVersion ?? null,
      finishedAt: new Date(),
      durationMs: Date.now() - startedAt,
    })

    this.logger.log(
      `获客看板流程环同步完成 [sourceCode=${agg.sourceCode}]：状态 ${status}，实拉 ${pages} 页 / ${agg.meta.fetchedRows} 行，落表 ${aggregatedRows} 行`,
    )
    return {
      outcome: 'succeeded',
      result: {
        sourceCode: agg.sourceCode,
        syncKind: 'process',
        status,
        fetchedPages: pages,
        fetchedRows: agg.meta.fetchedRows,
        aggregatedRows,
      },
    }
  }

  /** 事务化先删后插（照 analytics-snapshot 先删后插范式）：按来源全删全插，两环行集不相交互不误删 */
  private async persistSourceRows(sourceCode: string, rows: BoardStatRowInsert[], cpv?: CodeCells): Promise<number> {
    return this.dataSource.transaction(async (manager: EntityManager) => {
      const repo = manager.getRepository(GrowthBoardStatEntity)
      await repo
        .createQueryBuilder()
        .delete()
        .where('sourceCode = :sourceCode', { sourceCode })
        .execute()
      if (rows.length > 0) {
        await repo.save(rows.map(row => repo.create(row)))
      }
      if (cpv) await replaceCategories(manager, sourceCode, cpv)
      return rows.length
    })
  }

  private async writeSyncLog(input: {
    sourceCode: string
    syncKind: 'process' | 'awards'
    triggerKind: 'cron' | 'manual'
    window: BoardSyncWindow
    status: GrowthBoardSyncStatus
    errorMessage: string
    rateLimitedResetAt?: string | null
    fetchedPages: number
    fetchedRows: number
    aggregatedRows: number
    counters?: { dateMissingRows: number, placeholderSuppliers: number, amountMissingRows: number, trimmedRows: number, zeroNegRows: number, microRows: number }
    licenseMeta?: DatahubResponseMeta['license'] | null
    attribution?: string | null
    snapshotVersion?: string | null
    finishedAt: Date
    durationMs: number
  }): Promise<void> {
    const entity = this.syncLogRepository.create({
      sourceCode: input.sourceCode,
      syncKind: input.syncKind,
      triggerKind: input.triggerKind,
      windowStart: input.window.windowStart,
      windowEnd: input.window.windowEnd,
      status: input.status,
      fetchedPages: input.fetchedPages,
      fetchedRows: input.fetchedRows,
      aggregatedRows: input.aggregatedRows,
      dateMissingCount: input.counters?.dateMissingRows ?? 0,
      placeholderSupplierCount: input.counters?.placeholderSuppliers ?? 0,
      trimmedAmountCount: input.counters?.trimmedRows ?? 0,
      zeroNegAmountCount: input.counters?.zeroNegRows ?? 0,
      microAmountCount: input.counters?.microRows ?? 0,
      errorMessage: input.errorMessage,
      rateLimitedResetAt: input.rateLimitedResetAt ? new Date(input.rateLimitedResetAt) : null,
      licenseMeta: input.licenseMeta ?? null,
      attribution: input.attribution ?? null,
      snapshotVersion: input.snapshotVersion ?? null,
      durationMs: input.durationMs,
      finishedAt: input.finishedAt,
    })
    await this.syncLogRepository.save(entity)
  }
}
