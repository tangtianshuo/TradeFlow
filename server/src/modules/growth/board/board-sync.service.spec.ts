import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { ConfigService } from '@nestjs/config'
import type { DataSource, Repository } from 'typeorm'

import { BoardFetchService } from './board-fetch.service'
import { GrowthBoardSyncHandler } from './board-sync.handler'
import { BoardSyncService } from './board-sync.service'
import { MAX_PAGES_PER_SLICE } from './board.constants'
import type { BoardSyncTaskPayload } from './board.constants'
import { GrowthBoardStatEntity } from './entities/growth-board-stat.entity'
import { GrowthBoardSyncLogEntity } from './entities/growth-board-sync-log.entity'
import { type OutboxTaskEntity, OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import {
  DatahubClientService,
  DatahubRateLimitedError,
  DatahubUnavailableError,
} from '../../datahub-client/datahub-client.service'
import type {
  DatahubAwardVo,
  DatahubCursorPageVo,
  DatahubProcessQuery,
  DatahubProcessVo,
  DatahubResponseMeta,
} from '../../datahub-client/datahub-client.types'
import { formatUtcDate } from '../gsc/gsc-sync.handler'

const TEST_META: DatahubResponseMeta = {
  snapshotVersion: 'sv-test-1',
  license: [{ name: 'OGL 3.0', url: null, publisher: 'Crown' }],
  attribution: '测试署名：数据来源于实测许可原文',
}

function makeRow(overrides: Partial<DatahubProcessVo> = {}): DatahubProcessVo {
  return {
    id: 'p1',
    ocid: 'ocds-0001',
    title: '测试公告',
    buyerName: 'Buyer A',
    stage: 'tender',
    processDate: Date.UTC(2026, 5, 15),
    budgetAmount: 12345.67,
    budgetCurrency: 'GBP',
    mainScheme: 'CPV',
    mainCode: '33190000',
    sourceUrl: null,
    lineNo: 1,
    ...overrides,
  }
}

function makeAward(overrides: Partial<DatahubAwardVo> = {}): DatahubAwardVo {
  return {
    id: 'a1',
    awardId: 'aw-1',
    title: '测试授标',
    status: 'complete',
    awardDate: Date.UTC(2026, 5, 15),
    amount: 20000,
    currency: 'EUR',
    supplierNames: ['Acme GmbH'],
    processId: 'p1',
    ocid: 'ocds-0001',
    ...overrides,
  }
}

function pageOf<T>(list: T[], options: { cursor?: string | null, hasMore?: boolean } = {}): DatahubCursorPageVo<T> {
  return {
    list,
    pagination: { cursor: options.cursor ?? null, hasMore: options.hasMore ?? false, pageSize: 100 },
    meta: TEST_META,
  }
}

/** 单月片窗口：避免依赖「今天」的滚动窗口，切片数确定 */
const singleMonth = (sourceCode: string): BoardSyncTaskPayload => ({
  syncKind: 'process',
  sourceCode,
  windowStart: '2026-06-01',
  windowEnd: '2026-06-30',
})

describe('获客看板同步服务（§4.5 拉取纪律 / §4.4 触发守卫）', () => {
  let searchProcesses: jest.Mock<(query: DatahubProcessQuery) => Promise<DatahubCursorPageVo<DatahubProcessVo>>>
  let searchAwards: jest.Mock<(query: Record<string, unknown>) => Promise<DatahubCursorPageVo<DatahubAwardVo>>>
  let isConfigured: jest.Mock<() => boolean>
  let deleteWhere: jest.Mock
  let statSave: jest.Mock
  let statCreate: jest.Mock
  let syncLogSave: jest.Mock
  let enqueue: jest.Mock<(input: { idempotencyKey: string, payload?: BoardSyncTaskPayload }) => Promise<{ task: { id: string, status?: OutboxTaskStatus }, deduplicated: boolean }>>
  let service: BoardSyncService
  let retryDead: jest.Mock<() => Promise<boolean>>
  let handler: GrowthBoardSyncHandler

  beforeEach(() => {
    searchProcesses = jest.fn()
    searchAwards = jest.fn()
    isConfigured = jest.fn(() => true)
    const datahubClient = { isConfigured, searchProcesses, searchAwards, resolveSourceId: () => Promise.resolve('11111111-1111-4111-8111-111111111111') } as unknown as DatahubClientService
    const fetchService = new BoardFetchService(datahubClient, { get: () => undefined } as unknown as ConfigService)

    // 事务内 stat repo：delete QueryBuilder + create/save 链
    deleteWhere = jest.fn(() => ({ execute: jest.fn(() => Promise.resolve(undefined)) }))
    const deleteFn = jest.fn(() => ({ where: deleteWhere }))
    const txQueryBuilder = jest.fn(() => ({ delete: deleteFn }))
    statSave = jest.fn(() => Promise.resolve(undefined))
    statCreate = jest.fn((row: GrowthBoardStatEntity) => row)
    const manager = {
      query: jest.fn(),
      getRepository: jest.fn(() => ({ createQueryBuilder: txQueryBuilder, create: statCreate, save: statSave })),
    }
    const dataSource = { transaction: jest.fn((cb: (m: unknown) => Promise<unknown>) => cb(manager)) }

    syncLogSave = jest.fn(() => Promise.resolve(undefined))
    const syncLogRepo = {
      create: jest.fn((row: GrowthBoardSyncLogEntity) => row),
      save: syncLogSave,
    }

    // 幂等入队 mock：按键集合模拟 orIgnore 去重语义
    const seenKeys = new Set<string>()
    enqueue = jest.fn((input) => {
      const deduplicated = seenKeys.has(input.idempotencyKey)
      seenKeys.add(input.idempotencyKey)
      return Promise.resolve({ task: { id: `task-${seenKeys.size}` }, deduplicated })
    })

    retryDead = jest.fn<() => Promise<boolean>>().mockResolvedValue(true)
    service = new BoardSyncService(
      syncLogRepo as unknown as Repository<GrowthBoardSyncLogEntity>,
      dataSource as unknown as DataSource,
      datahubClient,
      fetchService,
      { enqueue, retryDead } as unknown as OutboxService,
    )
    handler = new GrowthBoardSyncHandler(service)
  })

  const savedLogs = (): GrowthBoardSyncLogEntity[] =>
    syncLogSave.mock.calls.map(([entity]) => entity as GrowthBoardSyncLogEntity)
  const savedStatRows = (): GrowthBoardStatEntity[] =>
    statSave.mock.calls.flatMap(([rows]) => rows as GrowthBoardStatEntity[])
  const processCalls = (): DatahubProcessQuery[] =>
    searchProcesses.mock.calls.map(([query]) => query)

  it('游标参数纪律（价值最高契约）：翻页每次原样重复全部检索参数、仅 cursor 逐页推进', async () => {
    searchProcesses
      .mockResolvedValueOnce(pageOf([makeRow()], { cursor: 'cursor-1', hasMore: true }))
      .mockResolvedValueOnce(pageOf([makeRow({ id: 'p2' })]))

    const result = await service.syncSource(singleMonth('ocp-gb-fts'))

    expect(searchProcesses).toHaveBeenCalledTimes(2)
    for (const query of processCalls()) {
      expect(query.sourceId).toBe('11111111-1111-4111-8111-111111111111')
      expect(query.dateFrom).toBe('2026-06-01')
      expect(query.dateTo).toBe('2026-06-30')
      expect(query.sort).toBe('date')
      expect(query.order).toBe('desc')
      expect(query.pageSize).toBe(100)
    }
    expect(processCalls()[0].cursor).toBeUndefined()
    expect(processCalls()[1].cursor).toBe('cursor-1')
    expect(result).toMatchObject({ outcome: 'succeeded' })
  })

  it('游标终止：cursor=null 或 hasMore=false 停止翻页', async () => {
    searchProcesses
      .mockResolvedValueOnce(pageOf([makeRow()], { cursor: 'cursor-1', hasMore: true }))
      .mockResolvedValueOnce(pageOf([]))

    const result = await service.syncSource(singleMonth('ocp-gb-fts'))

    expect(searchProcesses).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({
      outcome: 'succeeded',
      result: { status: 'success', fetchedPages: 2, fetchedRows: 1 },
    })
  })

  it('防御中止：单片触及页数上限返回 truncated 且 sync_log 记 partial', async () => {
    let calls = 0
    searchProcesses.mockImplementation(() => {
      calls += 1
      return Promise.resolve(pageOf([], { cursor: `cursor-${calls}`, hasMore: true }))
    })

    const result = await service.syncSource(singleMonth('ocp-gb-fts'))

    expect(searchProcesses).toHaveBeenCalledTimes(MAX_PAGES_PER_SLICE)
    expect(resultOf(result)).toMatchObject({ status: 'partial' })
    const log = savedLogs().at(-1)!
    expect(log.status).toBe('partial')
    expect(log.errorMessage).toContain('truncated')
  })

  it('429 短时限流：等待复位后重取同页', async () => {
    jest.useFakeTimers()
    try {
      searchProcesses
        .mockRejectedValueOnce(new DatahubRateLimitedError('daily', new Date(Date.now() + 3 * 60_000).toISOString()))
        .mockResolvedValueOnce(pageOf([makeRow()]))

      const promise = service.syncSource(singleMonth('ocp-gb-fts'))
      await jest.advanceTimersByTimeAsync(6 * 60_000)
      const result = await promise

      expect(resultOf(result)).toMatchObject({ status: 'success' })
      // 同页重试：第二次调用 cursor 仍为空
      expect(processCalls()[1].cursor).toBeUndefined()
    }
    finally {
      jest.useRealTimers()
    }
  })

  it('429 长时限流：本片立即 rate_limited、任务返回 succeeded 不 throw、其余月片继续', async () => {
    const resetAt = new Date(Date.now() + 15 * 60_000).toISOString()
    searchProcesses.mockRejectedValue(new DatahubRateLimitedError('daily', resetAt))

    // 三个月片窗口：每片各自立即放弃，任务整体不失败
    const result = await service.syncSource({
      syncKind: 'process',
      sourceCode: 'ocp-gb-fts',
      windowStart: '2026-04-01',
      windowEnd: '2026-06-30',
    })

    expect(result.outcome).toBe('succeeded')
    expect(resultOf(result)).toMatchObject({ status: 'partial' })
    expect(searchProcesses).toHaveBeenCalledTimes(3) // 每片一次即放弃（无短等待重试）
    const log = savedLogs().at(-1)!
    expect(log.status).toBe('partial')
    expect(log.errorMessage).toContain('rate_limited')
    expect(log.rateLimitedResetAt).toEqual(new Date(resetAt))
  })

  it('来源失败隔离：单源不可用整任务上抛且记 failed，其他来源照常成功', async () => {
    searchProcesses.mockRejectedValue(new DatahubUnavailableError('DataHub 网络不可达：连接超时'))
    await expect(service.syncSource(singleMonth('ocp-de-bmi'))).rejects.toThrow('网络不可达')
    const failedLog = savedLogs().find(log => log.sourceCode === 'ocp-de-bmi')!
    expect(failedLog.status).toBe('failed')
    expect(failedLog.errorMessage).toContain('unavailable')

    searchProcesses.mockResolvedValueOnce(pageOf([makeRow()]))
    const ok = await service.syncSource(singleMonth('ocp-gb-fts'))
    expect(resultOf(ok)).toMatchObject({ sourceCode: 'ocp-gb-fts', status: 'success' })
  })

  it('失败行也记部分成果（§4.8）：失败路径 fetched_pages 随逐页回调累计而非恒 0', async () => {
    searchProcesses
      .mockResolvedValueOnce(pageOf([makeRow()], { cursor: 'cursor-1', hasMore: true }))
      .mockRejectedValue(new DatahubUnavailableError('DataHub 网络不可达：连接超时'))

    await expect(service.syncSource(singleMonth('ocp-gb-fts'))).rejects.toThrow('网络不可达')

    const log = savedLogs().at(-1)!
    expect(log.status).toBe('failed')
    expect(log.fetchedPages).toBe(1) // 首页已成功回调（1 页 1 行），翻页失败前的页数不丢
    expect(log.fetchedRows).toBe(1)
  })

  it('月片全部 complete 但 0 行：返回 success 防零数据源无限重试', async () => {
    searchProcesses.mockResolvedValue(pageOf([]))

    const result = await service.syncSource(singleMonth('ocp-gb-fts'))

    expect(resultOf(result)).toMatchObject({ status: 'success', aggregatedRows: 0 })
    expect(savedLogs().at(-1)!.status).toBe('success')
  })

  it('来源缺失：写 source_missing 失败日志并返回 succeeded 防无效重试', async () => {
    const result = await service.syncSource({
      syncKind: 'process',
      sourceCode: 'zz-gone',
      windowStart: '2026-06-01',
      windowEnd: '2026-06-30',
    })

    expect(result).toMatchObject({ outcome: 'succeeded', result: { skipped: true } })
    const log = savedLogs().at(-1)!
    expect(log.status).toBe('failed')
    expect(log.errorMessage).toContain('source_missing')
    expect(searchProcesses).not.toHaveBeenCalled()
  })

  it('先删后插幂等与删参范围：同来源二次同步 delete 精确、落行数一致，不误删授标环行集', async () => {
    searchProcesses.mockResolvedValue(pageOf([makeRow(), makeRow({ id: 'p2', buyerName: 'Buyer B' })]))

    await service.syncSource(singleMonth('ocp-gb-fts'))
    const firstCount = savedStatRows().length
    await service.syncSource(singleMonth('ocp-gb-fts'))

    expect(deleteWhere).toHaveBeenCalledTimes(2)
    expect(deleteWhere).toHaveBeenCalledWith('sourceCode = :sourceCode', { sourceCode: 'ocp-gb-fts' })
    expect(deleteWhere).not.toHaveBeenCalledWith('sourceCode = :sourceCode', { sourceCode: 'ALL' })
    expect(savedStatRows().length).toBe(firstCount * 2)
  })

  it('哨兵行制：buyer 行 statMonth=ALL，授标环行 sourceCode=ALL 且 delete 范围互不相交', async () => {
    searchProcesses.mockResolvedValue(pageOf([makeRow()]))
    await service.syncSource(singleMonth('ocp-gb-fts'))
    const processRows = savedStatRows()
    expect(processRows.filter(row => row.dimType === 'buyer').every(row => row.statMonth === 'ALL')).toBe(true)

    searchAwards.mockResolvedValue(pageOf([makeAward()]))
    await service.syncAwards({ syncKind: 'awards', windowStart: '2026-06-01', windowEnd: '2026-06-30' })
    const awardRows = savedStatRows().slice(processRows.length)
    expect(awardRows.length).toBeGreaterThan(0)
    expect(awardRows.every(row => row.sourceCode === 'ALL')).toBe(true)
    expect(awardRows.some(row => row.dimType === 'award_month')).toBe(true)
    expect(awardRows.some(row => row.dimType === 'supplier')).toBe(true)
    // 授标环删除范围恒 'ALL'（与流程环行集不相交）
    expect(deleteWhere).toHaveBeenCalledWith('sourceCode = :sourceCode', { sourceCode: 'ALL' })
  })

  it('meta 落库（许可硬义务）：sync_log license/attribution/snapshotVersion 与末页 meta 逐字段相等', async () => {
    searchProcesses.mockResolvedValue(pageOf([makeRow()]))

    await service.syncSource(singleMonth('ocp-gb-fts'))

    const log = savedLogs().at(-1)!
    expect(log.licenseMeta).toEqual(TEST_META.license)
    expect(log.attribution).toBe(TEST_META.attribution)
    expect(log.snapshotVersion).toBe(TEST_META.snapshotVersion)
  })

  /** OutboxTaskOutcome 成功态收窄：取 result 摘要 */
  const resultOf = (outcome: Awaited<ReturnType<BoardSyncService['syncSource']>>): Record<string, unknown> =>
    (outcome as { outcome: string, result: Record<string, unknown> }).result

  it('手动触发守门：未配置 500400000 / 未知与停用来源 500400001 / 窗口非法与过窄 500400002', async () => {
    isConfigured.mockReturnValue(false)
    await expect(service.triggerSync({})).rejects.toMatchObject({ code: 500400000 })
    isConfigured.mockReturnValue(true)
    await expect(service.triggerSync({ sourceCode: 'xx-unknown' })).rejects.toMatchObject({ code: 500400001 })
    await expect(service.triggerSync({ sourceCode: 'gr-diavgis' })).rejects.toMatchObject({ code: 500400001 })
    await expect(service.triggerSync({ dateFrom: '2026-12-02', dateTo: '2026-12-01' })).rejects.toMatchObject({ code: 500400002 })
    // 短窗补数会按来源全删全插把快照截短至窗口内月份（§4.7 恒为单一完整窗口），同样拒绝
    await expect(service.triggerSync({ dateFrom: '2026-11-01', dateTo: '2026-11-30' })).rejects.toMatchObject({ code: 500400002 })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('手动补数整窗放行：payload 原样携带窗口且逐来源入队', async () => {
    await service.triggerSync({ sourceCode: 'ocp-gb-fts', dateFrom: '2026-01-01', dateTo: '2026-12-20' })
    expect(enqueue).toHaveBeenCalledTimes(1)
    const payload = enqueue.mock.calls[0][0].payload
    expect(payload?.windowStart).toBe('2026-01-01')
    expect(payload?.windowEnd).toBe('2026-12-20')
    expect(payload?.triggerKind).toBe('manual')
  })

  it('手动触发幂等：同日二次入队幂等键相同且 deduplicated=true，条数 = enabled 来源 + 授标环', async () => {
    const first = await service.triggerSync({})
    const second = await service.triggerSync({})

    expect(second.tasks.map(task => task.idempotencyKey)).toEqual(first.tasks.map(task => task.idempotencyKey))
    expect(second.tasks.every(task => task.deduplicated)).toBe(true)
    expect(first.tasks).toHaveLength(4) // 3 个 enabled 来源 + 授标环
    const awards = first.tasks.find(task => task.syncKind === 'awards')!
    expect(awards.sourceCode).toBe('ALL')
    expect(awards.idempotencyKey).toBe(`growth:board:sync:awards:${formatUtcDate(new Date())}`)
    // 手动触发 payload 携带 manual 标记（sync_log.trigger_kind 落库依据）
    expect(enqueue.mock.calls[0][0].payload?.triggerKind).toBe('manual')
  })

  it('同日失败任务原位重试，竞争者不会重复入队', async () => {
    const dead = { task: { id: 'old', status: OutboxTaskStatus.DEAD }, deduplicated: true }
    enqueue.mockResolvedValue(dead)
    const dto = { sourceCode: 'ocp-gb-fts' }
    expect((await service.triggerSync(dto)).tasks[0]).toMatchObject({ taskId: 'old', state: 'retried', deduplicated: false })
    retryDead.mockResolvedValueOnce(false)
    expect((await service.triggerSync(dto)).tasks[0]).toMatchObject({ state: 'changed', deduplicated: true })
  })

  it('不重放运行中、成功、未知和取消的任务', async () => {
    for (const status of [OutboxTaskStatus.PROCESSING, OutboxTaskStatus.SUCCEEDED, OutboxTaskStatus.UNKNOWN, OutboxTaskStatus.CANCELLED]) {
      enqueue.mockResolvedValueOnce({ task: { id: 'old', status }, deduplicated: true })
      expect((await service.triggerSync({ sourceCode: 'ocp-gb-fts' })).tasks[0].deduplicated).toBe(true)
    }
    expect(retryDead).not.toHaveBeenCalled()
  })

  it('isConfigured=false 短路：handler 返回 succeeded + skipped 且零平台调用', async () => {
    isConfigured.mockReturnValue(false)
    const outcome = await handler.handle({ payload: { syncKind: 'process', sourceCode: 'ocp-gb-fts' } } as unknown as OutboxTaskEntity)
    expect(outcome).toEqual({ outcome: 'succeeded', result: { skipped: true, reason: 'datahub 未配置' } })
    expect(searchProcesses).not.toHaveBeenCalled()

    isConfigured.mockReturnValue(true)
    await expect(handler.handle({ payload: { syncKind: 'process' } } as unknown as OutboxTaskEntity)).rejects.toThrow('sourceCode')
    await expect(handler.handle({ payload: {} } as unknown as OutboxTaskEntity)).rejects.toThrow('syncKind')
  })
})
