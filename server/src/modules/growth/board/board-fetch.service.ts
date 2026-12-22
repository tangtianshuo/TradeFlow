/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板分页拉取服务（§4.5 单一封装纪律）：固化 sort=date + order=desc + 每页原样重复全部参数 + 游标推进 + 429 退避 + 月片并发
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import {
  BOARD_FETCH_PAGE_SIZE,
  MAX_PAGES_PER_SLICE,
  RATE_LIMIT_MAX_WAIT_MS,
  RATE_LIMIT_MAX_WAITS_PER_SLICE,
  SLICE_CONCURRENCY,
  SLICE_CONCURRENCY_MAX,
} from './board.constants'
import { DatahubClientService, DatahubRateLimitedError } from '../../datahub-client/datahub-client.service'
import type { DatahubAwardQuery, DatahubAwardVo, DatahubProcessQuery, DatahubProcessVo, DatahubResponseMeta } from '../../datahub-client/datahub-client.types'

/** 单月片拉取结局：complete 翻尽 / truncated 触及防御上限中止 / rate_limited 长时限流放弃本片 */
export type SliceOutcomeState = 'complete' | 'truncated' | 'rate_limited'

export interface SliceOutcome {
  outcome: SliceOutcomeState
  pages: number
  /** rate_limited 时携带平台复位时间原文 */
  resetAt: string | null
}

/** 月片：ISO 日期闭区间（dateFrom 月初 / dateTo 月末或窗口末日） */
export interface MonthSlice {
  monthStart: string
  monthEnd: string
}

/** 逐页回调：rows 进聚合器、meta 逐页捕获（许可硬义务，聚合器保留末页 meta） */
export type ProcessSliceCallback = (rows: DatahubProcessVo[], meta: DatahubResponseMeta) => void
export type AwardSliceCallback = (rows: DatahubAwardVo[], meta: DatahubResponseMeta) => void

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

@Injectable()
export class BoardFetchService {
  constructor(
    private readonly datahubClient: DatahubClientService,
    private readonly configService: ConfigService,
  ) {}

  /** 月片并发度（env BOARD_SYNC_SLICE_CONCURRENCY 可覆盖，上限 8 防误配击穿平台配额） */
  get sliceConcurrency(): number {
    const raw = Number(this.configService.get<string | number>('BOARD_SYNC_SLICE_CONCURRENCY') ?? SLICE_CONCURRENCY)
    if (!Number.isFinite(raw) || raw < 1) return SLICE_CONCURRENCY
    return Math.min(Math.floor(raw), SLICE_CONCURRENCY_MAX)
  }

  /**
   * 拉取单来源单月片：query 对象整体重建但字段恒定——平台游标不携带排序键，
   * 翻页漏 sort/order/sourceId 即 500（日期游标 ::real 强转）或静默错序，故全字段每页原样重复、仅 cursor 逐页推进。
   */
  async fetchProcessSlice(
    sourceId: string,
    monthStart: string,
    monthEnd: string,
    onRows: ProcessSliceCallback,
  ): Promise<SliceOutcome> {
    let cursor: string | undefined
    let pages = 0
    let rateLimitWaits = 0
    while (true) {
      const query: DatahubProcessQuery = {
        sourceId,
        dateFrom: monthStart,
        dateTo: monthEnd,
        sort: 'date',
        order: 'desc',
        pageSize: BOARD_FETCH_PAGE_SIZE,
        cursor,
      }
      let page
      try {
        page = await this.datahubClient.searchProcesses(query)
      }
      catch (err: unknown) {
        if (err instanceof DatahubRateLimitedError) {
          // 429 不计 client 熔断：短时等待复位重取同页；长时（或反复）限流放弃本片交 cron 次日自愈
          const waitMs = err.resetAt ? Date.parse(err.resetAt) - Date.now() : RATE_LIMIT_MAX_WAIT_MS
          const waitable = waitMs > 0 && waitMs <= RATE_LIMIT_MAX_WAIT_MS
          if (waitable && rateLimitWaits < RATE_LIMIT_MAX_WAITS_PER_SLICE) {
            rateLimitWaits += 1
            await sleep(waitMs + 1000)
            continue
          }
          return { outcome: 'rate_limited', pages, resetAt: err.resetAt }
        }
        throw err // Unavailable / 网络错误 / 熔断冷却：throw 交 Outbox 指数退避重试整任务
      }
      onRows(page.list, page.meta) // meta 逐页捕获（许可硬义务）
      pages += 1
      if (!page.pagination.cursor || !page.pagination.hasMore) return { outcome: 'complete', pages, resetAt: null }
      cursor = page.pagination.cursor
      if (pages >= MAX_PAGES_PER_SLICE) return { outcome: 'truncated', pages, resetAt: null } // 防御中止
    }
  }

  /** 授标环单片：与流程环同构（DatahubAwardQuery 契约无 sourceId，其余完全一致） */
  async fetchAwardSlice(
    monthStart: string,
    monthEnd: string,
    onRows: AwardSliceCallback,
  ): Promise<SliceOutcome> {
    let cursor: string | undefined
    let pages = 0
    let rateLimitWaits = 0
    while (true) {
      const query: DatahubAwardQuery = {
        dateFrom: monthStart,
        dateTo: monthEnd,
        sort: 'date',
        order: 'desc',
        pageSize: BOARD_FETCH_PAGE_SIZE,
        cursor,
      }
      let page
      try {
        page = await this.datahubClient.searchAwards(query)
      }
      catch (err: unknown) {
        if (err instanceof DatahubRateLimitedError) {
          const waitMs = err.resetAt ? Date.parse(err.resetAt) - Date.now() : RATE_LIMIT_MAX_WAIT_MS
          const waitable = waitMs > 0 && waitMs <= RATE_LIMIT_MAX_WAIT_MS
          if (waitable && rateLimitWaits < RATE_LIMIT_MAX_WAITS_PER_SLICE) {
            rateLimitWaits += 1
            await sleep(waitMs + 1000)
            continue
          }
          return { outcome: 'rate_limited', pages, resetAt: err.resetAt }
        }
        throw err
      }
      onRows(page.list, page.meta)
      pages += 1
      if (!page.pagination.cursor || !page.pagination.hasMore) return { outcome: 'complete', pages, resetAt: null }
      cursor = page.pagination.cursor
      if (pages >= MAX_PAGES_PER_SLICE) return { outcome: 'truncated', pages, resetAt: null }
    }
  }

  /**
   * 月片并发执行（信号量）：keyset 深翻页尾部 19-24s 时延随片深度重置；
   * 任一片抛出（Unavailable → Outbox 退避整任务）即向上传播，未完片自然放弃。
   */
  async fetchWindowSlices<R>(
    slices: MonthSlice[],
    runSlice: (slice: MonthSlice, index: number) => Promise<R>,
  ): Promise<R[]> {
    const results = new Array<R>(slices.length)
    let next = 0
    const workers = Array.from(
      { length: Math.min(this.sliceConcurrency, slices.length) },
      async () => {
        while (next < slices.length) {
          const index = next
          next += 1
          results[index] = await runSlice(slices[index], index)
        }
      },
    )
    await Promise.all(workers)
    return results
  }
}
