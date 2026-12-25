import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { BoardService } from './board.service'
import { GrowthBoardStatEntity } from './entities/growth-board-stat.entity'
import { GrowthBoardSyncLogEntity } from './entities/growth-board-sync-log.entity'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { DatahubClientService, DatahubRateLimitedError } from '../../datahub-client/datahub-client.service'

const ATTRIBUTION_LATEST_SUCCESS = '最新成功批次署名（许可硬义务原文）'
const ATTRIBUTION_FAILED = '失败批次不应透出的署名'

/** 可链式 mock 的 QueryBuilder（含可编程取值终端，范式照 analytics.service.spec.ts） */
type MockQb = Record<string, jest.Mock> & {
  getMany: jest.Mock<() => Promise<unknown[]>>
  getManyAndCount: jest.Mock<() => Promise<[unknown[], number]>>
  getRawMany: jest.Mock<() => Promise<Record<string, unknown>[]>>
}

function createQb(script: { many?: unknown[], rawMany?: Record<string, unknown>[] } = {}): MockQb {
  const qb = {} as MockQb
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'limit',
    'offset',
    'skip',
    'take',
    'setParameters',
  ]) {
    qb[method] = jest.fn().mockReturnValue(qb)
  }
  qb.getMany = jest.fn<() => Promise<unknown[]>>().mockResolvedValue((script.many ?? []))
  qb.getManyAndCount = jest.fn<() => Promise<[unknown[], number]>>().mockResolvedValue([[], 0])
  qb.getRawMany = jest.fn<() => Promise<Record<string, unknown>[]>>().mockResolvedValue(script.rawMany ?? [])
  return qb
}

interface RepoMock { createQueryBuilder: jest.Mock<() => MockQb> }

function createRepoMock(qb: MockQb): RepoMock {
  return { createQueryBuilder: jest.fn(() => qb) }
}

function makeStatRow(overrides: Partial<GrowthBoardStatEntity> = {}): GrowthBoardStatEntity {
  return {
    id: `row-${Math.random()}`,
    creator: null,
    createTime: new Date('2026-12-20T08:00:00Z'),
    updater: null,
    updateTime: new Date('2026-12-20T08:00:00Z'),
    deletedAt: null,
    statMonth: '2026-06',
    dimType: 'month',
    sourceCode: 'ocp-gb-fts',
    scheme: '',
    dimKey: '',
    dimName: '',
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
    snapshotWindowStart: '2026-01-01',
    snapshotWindowEnd: '2026-12-20',
    snapshotComputedAt: new Date('2026-12-20T08:00:00Z'),
    snapshotVersion: 'sv-1',
    sampleCodes: null,
    ...overrides,
  }
}

function makeLog(overrides: Partial<GrowthBoardSyncLogEntity> = {}): GrowthBoardSyncLogEntity {
  return {
    id: `log-${Math.random()}`,
    creator: null,
    createTime: new Date('2026-12-20T07:00:00Z'),
    updater: null,
    updateTime: new Date('2026-12-20T07:00:00Z'),
    deletedAt: null,
    sourceCode: 'ocp-gb-fts',
    syncKind: 'process',
    triggerKind: 'cron',
    windowStart: '2026-01-01',
    windowEnd: '2026-12-20',
    status: 'success',
    fetchedPages: 100,
    fetchedRows: 1000,
    aggregatedRows: 50,
    dateMissingCount: 0,
    placeholderSupplierCount: 0,
    trimmedAmountCount: 0,
    zeroNegAmountCount: 0,
    microAmountCount: 0,
    errorMessage: '',
    rateLimitedResetAt: null,
    licenseMeta: [{ name: 'OGL 3.0', url: null, publisher: null }],
    attribution: ATTRIBUTION_LATEST_SUCCESS,
    snapshotVersion: 'sv-1',
    durationMs: 60_000,
    finishedAt: new Date('2026-12-20T07:00:00Z'),
    ...overrides,
  }
}

/** 快照 fixture：窗口 2026-01-01 ~ 2026-12-20 全月轴，数据仅落在 06 / 09 / 10 三个月 */
function buildSnapshotRows(): GrowthBoardStatEntity[] {
  return [
    // 月度计数行（gb 三个月 + de 一个月）
    makeStatRow({ statMonth: '2026-06', processCount: 10, qualifyingCount: 6, amountMissingCount: 1 }),
    makeStatRow({ statMonth: '2026-09', processCount: 8, qualifyingCount: 4, amountMissingCount: 1 }),
    makeStatRow({ statMonth: '2026-10', processCount: 7, qualifyingCount: 3 }),
    makeStatRow({ sourceCode: 'ocp-de-bmi', statMonth: '2026-09', processCount: 5, qualifyingCount: 2 }),
    // 月度金额行（同月两币种分离，绝不跨币种累加）
    makeStatRow({ statMonth: '2026-06', currency: 'GBP', processCount: 6, amountTotal: '100.00' }),
    makeStatRow({ statMonth: '2026-06', currency: 'EUR', processCount: 4, amountTotal: '200.00' }),
    // 市场 × 月（热力列）
    makeStatRow({ dimType: 'country_month', statMonth: '2026-06', dimKey: 'GB', dimName: '英国', processCount: 10 }),
    makeStatRow({ dimType: 'country_month', statMonth: '2026-09', dimKey: 'DE', dimName: '德国', processCount: 5 }),
    // 品类 × 月：CPV:33 跨两源（行内占比 30/40 与 10/40）；环比参照组
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-06', dimKey: 'CPV:33', processCount: 30, sampleCodes: ['33190000'] }),
    makeStatRow({ sourceCode: 'ocp-de-bmi', dimType: 'category_month', scheme: 'CPV', statMonth: '2026-09', dimKey: 'CPV:33', processCount: 10, sampleCodes: ['33999900'] }),
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-06', dimKey: 'CPV:55', processCount: 5 }),
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-09', dimKey: 'CPV:55', processCount: 8 }),
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-06', dimKey: 'CPV:44', processCount: 4, sampleCodes: ['44000000'] }),
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-06', dimKey: 'CPV:66', processCount: 3 }),
    makeStatRow({ dimType: 'category_month', scheme: 'CPV', statMonth: '2026-09', dimKey: 'CPV:77', processCount: 6 }),
    // 买方（同键跨源合并：12 + 3 = 15）
    makeStatRow({ dimType: 'buyer', statMonth: 'ALL', dimKey: 'health board', dimName: 'Health Board', processCount: 12, recent3mCount: 7, lastActivityMonth: '2026-11' }),
    makeStatRow({ sourceCode: 'ocp-de-bmi', dimType: 'buyer', statMonth: 'ALL', dimKey: 'health board', dimName: 'Health Board', processCount: 3, recent3mCount: 2, lastActivityMonth: '2026-10' }),
    makeStatRow({ dimType: 'buyer', statMonth: 'ALL', dimKey: 'acme co', dimName: 'Acme Co', processCount: 8, recent3mCount: 4, lastActivityMonth: '2026-09' }),
    // 授标月（全来源哨兵）
    makeStatRow({ sourceCode: 'ALL', dimType: 'award_month', statMonth: '2026-09', processCount: 20, awardCount: 20, amountMissingCount: 2, amountTrimmedCount: 1, amountZeroNegCount: 3, amountMicroCount: 4 }),
    makeStatRow({ sourceCode: 'ALL', dimType: 'award_month', statMonth: '2026-09', currency: 'GBP', processCount: 8, awardCount: 8, amountTotal: '500.00' }),
    makeStatRow({ sourceCode: 'ALL', dimType: 'award_month', statMonth: '2026-09', currency: 'EUR', processCount: 6, awardCount: 6, amountTotal: '300.00' }),
    // 供应商（授标环全源）
    makeStatRow({ sourceCode: 'ALL', dimType: 'supplier', statMonth: 'ALL', dimKey: 'acme gmbh', dimName: 'Acme GmbH', awardCount: 9, recent3mCount: 5, lastActivityMonth: '2026-11' }),
  ]
}

describe('获客看板查询服务（§六 出参口径守护）', () => {
  let statRepo: RepoMock
  let syncLogRepo: RepoMock
  let outboxRepo: RepoMock
  let isConfigured: jest.Mock
  let searchProcesses: jest.Mock<(query?: unknown) => Promise<unknown>>
  let service: BoardService

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-12-20T12:00:00Z').getTime())
    statRepo = createRepoMock(createQb({ many: buildSnapshotRows() }))
    syncLogRepo = createRepoMock(createQb({
      many: [
        makeLog({ dateMissingCount: 3 }), // gb process success 07:00（最新成功批次）
        makeLog({ sourceCode: 'ocp-de-bmi', status: 'partial', createTime: new Date('2026-12-20T06:00:00Z'), dateMissingCount: 1, attribution: 'partial 批次署名' }),
        makeLog({ sourceCode: 'ALL', syncKind: 'awards', createTime: new Date('2026-12-19T09:00:00Z'), attribution: '授标批次署名' }),
        makeLog({ sourceCode: 'ocp-gb-cf', status: 'failed', createTime: new Date('2026-12-20T08:00:00Z'), attribution: ATTRIBUTION_FAILED }),
      ],
    }))
    outboxRepo = createRepoMock(createQb({ rawMany: [{ connectionKey: 'board-sync:ocp-de-bmi' }] }))
    isConfigured = jest.fn(() => true)
    searchProcesses = jest.fn<(query?: unknown) => Promise<unknown>>()
    service = new BoardService(
      statRepo as unknown as Repository<GrowthBoardStatEntity>,
      syncLogRepo as unknown as Repository<GrowthBoardSyncLogEntity>,
      outboxRepo as unknown as Repository<OutboxTaskEntity>,
      { isConfigured, searchProcesses } as unknown as DatahubClientService,
    )
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('快照为空返回 never_synced 空结构且补零轴全零（不抛错，大屏不中断）', async () => {
    statRepo = createRepoMock(createQb({ many: [] }))
    service = new BoardService(
      statRepo as unknown as Repository<GrowthBoardStatEntity>,
      syncLogRepo as unknown as Repository<GrowthBoardSyncLogEntity>,
      outboxRepo as unknown as Repository<OutboxTaskEntity>,
      { isConfigured, searchProcesses } as unknown as DatahubClientService,
    )

    const vo = await service.getOverview({ months: 12 })
    expect(vo.meta.dataStatus).toBe('never_synced')
    expect(vo.meta.lastSyncedAt).toBeNull()
    expect(vo.monthlyTrend.months).toHaveLength(12)
    expect(vo.monthlyTrend.total.every(value => value === 0)).toBe(true)
    expect(vo.kpi.processTotal.value).toBe(0)
    expect(vo.buyerTop).toEqual([])
  })

  it('凭据未配置返回 not_configured 空结构（不抛错）', async () => {
    isConfigured.mockReturnValue(false)
    const vo = await service.getOverview({ months: 12 })
    expect(vo.meta.dataStatus).toBe('not_configured')
    expect(vo.kpi.processTotal.value).toBe(0)
    expect(vo.monthlyTrend.series).toEqual([])
  })

  it('按来源、品类和起止月交叉统计，保留品类库对照量', async () => {
    const query = { months: 12, sources: 'ocp-de-bmi', division: '33', fromMonth: '2026-09', toMonth: '2026-09' }
    const vo = await service.getOverview(query)
    expect(vo.kpi.processTotal.value).toBe(10)
    expect(vo.monthlyTrend.total).toEqual([10])
    expect(vo.breakdown).toEqual([expect.objectContaining({ count: 10, dateTo: '2026-09-30' })])
    expect(vo.buyerTop).toEqual([])
    const empty = await service.getOverview({ ...query, division: '35' })
    expect(empty.kpi.processTotal.value).toBe(0)
    expect(empty.meta.divisionCounts?.['33']).toBe(10)
    await expect(service.getOverview({ ...query, fromMonth: '2026-10' })).rejects.toThrow()
  })

  it('缺日期与金额缺失两口径分离：excludedNoDate 取 sync_log 缺日期（可见来源已落快照批次求和），金额池缺失率走 stat 金额缺失计数', async () => {
    const vo = await service.getOverview({ months: 12 })
    // 流程总数 = 10 + 8 + 7 + 5 = 30；缺日期 = gb 3 + de 1 = 4（gb-cf 最新行 failed 未落快照不计入）
    expect(vo.kpi.processTotal.value).toBe(30)
    expect(vo.kpi.processTotal.excludedNoDate).toEqual({ count: 4, pct: 0.1333 })
    expect(vo.kpi.processTotal.note).toBe('缺日期 13.33% 未入月度统计')
    expect(vo.monthlyTrend.excludedNoDate).toEqual({ count: 4, pct: 0.1333 })
    // 金额缺失口径独立：stat 行 amountMissingCount = 2 → 金额池缺失率 2 / 30
    expect(vo.kpi.amountPool.missingPct).toBe(0.0667)
  })

  it('授标 / 流程比注记经 formatPct 一次格式化，不输出双百分号', async () => {
    const vo = await service.getOverview({ months: 12 })
    // awardTotal 20 / processTotal 30 = 66.67%（formatPct 自带 %，模板串不得再拼一个）
    expect(vo.kpi.awardTotal.note).toBe('全来源口径 · 授标 / 流程比 66.67%')
    expect(vo.kpi.awardTotal.note).not.toContain('%%')
  })

  it('币种分组无跨币种合计：金额池主币种取最大且币种计数独立', async () => {
    const vo = await service.getOverview({ months: 12 })
    expect(vo.kpi.amountPool.primary).toEqual({ currency: 'EUR', total: 200 })
    expect(vo.kpi.amountPool.currencyCount).toBe(2)
    // 授标金额按币种两柱独立，无 800 合计行
    expect(vo.currencyAmount.map(item => item.currency).sort()).toEqual(['EUR', 'GBP'])
    expect(vo.currencyAmount.find(item => item.currency === 'GBP')).toMatchObject({ amount: 500, awardCount: 8 })
    expect(vo.currencyAmount.find(item => item.currency === 'EUR')).toMatchObject({ amount: 300, awardCount: 6 })
  })

  it('热力行内占比归一：CPV:33 在 GB 0.75 / DE 0.25', async () => {
    const vo = await service.getOverview({ months: 12 })
    const cells = vo.heatmap.cells.filter(cell => cell.rowKey === 'CPV:33')
    expect(cells.find(cell => cell.colCode === 'GB')).toMatchObject({ count: 30, rowShare: 0.75 })
    expect(cells.find(cell => cell.colCode === 'DE')).toMatchObject({ count: 10, rowShare: 0.25 })
    expect(vo.heatmap.mode).toBe('rowShare')
  })

  it('attribution 取最近 success 批次（失败批次不透出署名）', async () => {
    const vo = await service.getOverview({ months: 12 })
    expect(vo.meta.attribution).toBe(ATTRIBUTION_LATEST_SUCCESS)
    // 部分来源失败 → dataStatus partial（gb-cf 最新行 failed）
    expect(vo.meta.dataStatus).toBe('partial')
  })

  it('品类环比：近 3 完整月 vs 前 3 完整月，prev=0 不造 ∞（pct=null dir=none）', async () => {
    const vo = await service.getOverview({ months: 12 })
    const byKey = new Map(vo.categoryRank.map(item => [item.dimKey, item]))
    // 近 3 月（09/10/11）= 8，前 3 月（06/07/08）= 5 → 0.6 up
    expect(byKey.get('CPV:55')!.mom).toEqual({ pct: 0.6, dir: 'up', basis: '近 3 月 vs 前 3 月' })
    // 仅前 3 月有数据 → -1 down
    expect(byKey.get('CPV:44')!.mom.pct).toBe(-1)
    expect(byKey.get('CPV:44')!.mom.dir).toBe('down')
    // 仅近 3 月有数据（prev=0）→ pct=null、dir='none'
    expect(byKey.get('CPV:77')!.mom).toEqual({ pct: null, dir: 'none', basis: '近 3 月 vs 前 3 月' })
    // 排名按可见窗口合计降序：CPV:33 = 40 居首
    expect(vo.categoryRank[0].dimKey).toBe('CPV:33')
    expect(vo.categoryRank[0].processCount).toBe(40)
  })

  it('买方跨源按归一化名合并且未归并口径保留同名多写', async () => {
    const vo = await service.getOverview({ months: 12 })
    expect(vo.buyerTop[0]).toMatchObject({ name: 'Health Board', processCount: 15, recent3mCount: 9, lastActivityMonth: '2026-11' })
    expect(vo.supplierTop[0]).toMatchObject({ name: 'Acme GmbH', awardCount: 9 })
    expect(vo.kpi.activeBuyers.value).toBe(2)
    expect(vo.kpi.filteredSuppliers.value).toBe(1)
  })

  it('健康卡状态判定：48h 内 good、同步中 running 优先', async () => {
    const vo = await service.getOverview({ months: 12 })
    const health = new Map(vo.health.map(item => [item.sourceCode, item]))
    expect(health.get('ocp-gb-fts')!.status).toBe('good')
    expect(health.get('ocp-de-bmi')!.status).toBe('running')
    // 逐源金额缺失率（分母为该源月度计数行流程数：gb 三个月 10+8+7 = 25，缺失 2）
    expect(health.get('ocp-gb-fts')!.amountMissingPct).toBe(0.08)
  })

  it('sync-status：running 取自 outbox PROCESSING 行，最新批次字段随行透出', async () => {
    const vo = await service.getSyncStatus()
    expect(vo.configured).toBe(true)
    const bySource = new Map(vo.sources.map(item => [`${item.sourceCode}:${item.syncKind}`, item]))
    expect(bySource.get('ocp-gb-fts:process')).toMatchObject({ lastStatus: 'success', fetchedRows: 1000, aggregatedRows: 50, running: false })
    expect(bySource.get('ocp-de-bmi:process')).toMatchObject({ lastStatus: 'partial', running: true })
    expect(bySource.get('ALL:awards')).toMatchObject({ lastStatus: 'success' })
    expect(vo.attribution).toBe(ATTRIBUTION_LATEST_SUCCESS)
  })

  it('drill 平台限流降级为 BOARD_DRILL_UNAVAILABLE（快照图表不受影响）', async () => {
    searchProcesses.mockRejectedValue(new DatahubRateLimitedError('daily', '2026-12-21T00:00:00Z'))
    await expect(service.getDrill({ pageSize: 20 })).rejects.toMatchObject({ code: 500400003 })
  })

  it('drill 来源准入守门：未启用来源（美源）与准入清单外来源拒绝透传平台检索', async () => {
    await expect(service.getDrill({ pageSize: 20, sourceCode: 'us-usaspending' })).rejects.toMatchObject({ code: 500400001 })
    await expect(service.getDrill({ pageSize: 20, sourceCode: 'zz-unknown' })).rejects.toMatchObject({ code: 500400001 })
    expect(searchProcesses).not.toHaveBeenCalled()
  })

  it('drill snapshotTotal 取快照计数（规避深翻页时延，非平台 total）', async () => {
    searchProcesses.mockResolvedValue({
      list: [],
      pagination: { cursor: null, hasMore: false, pageSize: 20 },
      meta: { attribution: '署名', license: [], snapshotVersion: null },
    })
    const vo = await service.getDrill({ pageSize: 20 })
    expect(vo.snapshotTotal).toBe(30)
    expect(vo.notices).toContain('预算非成交口径')
  })

  it('品类钻取分母按码长唯一归属 scheme，跨 scheme 同前缀不双计', async () => {
    searchProcesses.mockResolvedValue({
      list: [],
      pagination: { cursor: null, hasMore: false, pageSize: 20 },
      meta: { attribution: '署名', license: [], snapshotVersion: null },
    })
    const cpvRow = makeStatRow({ dimType: 'category_month', dimKey: 'CPV:33', scheme: 'CPV', currency: '', processCount: 12 })
    const naicsRow = makeStatRow({ dimType: 'category_month', dimKey: 'NAICS:33', scheme: 'NAICS', currency: '', processCount: 18 })
    const extractDimKeys = (q: MockQb): unknown[][] =>
      [...q.where.mock.calls, ...q.andWhere.mock.calls]
        .map(call => call[1])
        .filter((params): params is Record<string, unknown> => Boolean(params) && 'dimKeys' in (params as object))
        .map(params => params.dimKeys as unknown[])

    // 8 位 → 仅查 CPV:33（IN 谓词由 SQL 承担，mock 只回命中行；绑定断言防同前缀双查回归）
    const qb8 = createQb({ many: [cpvRow] })
    statRepo.createQueryBuilder.mockImplementation(() => qb8)
    expect((await service.getDrill({ pageSize: 20, categoryCode: '33190000' })).snapshotTotal).toBe(12)
    expect(extractDimKeys(qb8)).toEqual([['CPV:33']])

    // 6 位 → 仅查 NAICS:33
    const qb6 = createQb({ many: [naicsRow] })
    statRepo.createQueryBuilder.mockImplementation(() => qb6)
    expect((await service.getDrill({ pageSize: 20, categoryCode: '339999' })).snapshotTotal).toBe(18)
    expect(extractDimKeys(qb6)).toEqual([['NAICS:33']])

    // 7 位歧义码 → 双查兜底
    const qb7 = createQb({ many: [cpvRow, naicsRow] })
    statRepo.createQueryBuilder.mockImplementation(() => qb7)
    expect((await service.getDrill({ pageSize: 20, categoryCode: '3399999' })).snapshotTotal).toBe(30)
    expect(extractDimKeys(qb7)).toEqual([['CPV:33', 'NAICS:33']])
  })
})
