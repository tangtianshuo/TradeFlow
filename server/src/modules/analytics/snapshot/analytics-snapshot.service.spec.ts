import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { AnalyticsSnapshotService } from './analytics-snapshot.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmRepurchaseAttributionEntity } from '../../crm/entities/crm-repurchase-attribution.entity'
import type { DataScopeContext } from '../../system/scope/site-scope.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_ALL, DATA_SCOPE_SITE } from '../../system/system.constants'
import { ANALYTICS_SNAPSHOT_OWNER_SENTINEL } from '../analytics.constants'
import { AnalyticsDailySnapshotEntity } from '../entities/analytics-daily-snapshot.entity'
import { AnalyticsErrorCode } from '../error-codes'

const USER_ID = '00000000-0000-4000-8000-000000000001'
const SITE_A = '00000000-0000-4000-8000-000000000011'
const SITE_B = '00000000-0000-4000-8000-000000000012'

type MockQb = Record<string, jest.Mock> & {
  getRawMany: jest.Mock<() => Promise<Record<string, unknown>[]>>
}

function createQb(rawMany: unknown[] = []): MockQb {
  const qb = {} as MockQb
  for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy', 'setParameters', 'leftJoin', 'delete', 'execute']) {
    qb[method] = jest.fn().mockReturnValue(qb)
  }
  qb.getRawMany = jest.fn<() => Promise<Record<string, unknown>[]>>()
    .mockResolvedValue(rawMany as Record<string, unknown>[])
  return qb
}

interface TxSnapshotRepo {
  createQueryBuilder: jest.Mock<() => MockQb>
  create: jest.Mock<(entity: Partial<AnalyticsDailySnapshotEntity>) => AnalyticsDailySnapshotEntity>
  save: jest.Mock<(rows: AnalyticsDailySnapshotEntity[]) => Promise<AnalyticsDailySnapshotEntity[]>>
}

function buildCtx(overrides: Partial<DataScopeContext> = {}): DataScopeContext {
  return {
    userId: USER_ID,
    isAllScope: true,
    hasValidScope: true,
    effectiveScope: DATA_SCOPE_ALL,
    allowedSiteIds: 'ALL',
    teamUserIds: 'ALL',
    hasExplicitSiteRestriction: false,
    ...overrides,
  }
}

describe('AnalyticsSnapshotService 日聚合快照重算', () => {
  let service: AnalyticsSnapshotService
  let snapshotRepo: TxSnapshotRepo
  let siteRepo: { createQueryBuilder: jest.Mock<() => MockQb> }
  let inquiryRepo: { createQueryBuilder: jest.Mock<() => MockQb> }
  let repurchaseRepo: { createQueryBuilder: jest.Mock<() => MockQb> }
  let dataSource: { transaction: jest.Mock }
  let siteScopeService: { getScopeContext: jest.Mock<SiteScopeService['getScopeContext']> }
  let deleteQb: MockQb
  let savedRows: AnalyticsDailySnapshotEntity[]

  beforeEach(() => {
    deleteQb = createQb()
    savedRows = []

    snapshotRepo = {
      createQueryBuilder: jest.fn<() => MockQb>().mockReturnValue(deleteQb),
      create: jest.fn<(entity: Partial<AnalyticsDailySnapshotEntity>) => AnalyticsDailySnapshotEntity>(
        entity => ({ ...entity }) as AnalyticsDailySnapshotEntity,
      ),
      save: jest.fn<(rows: AnalyticsDailySnapshotEntity[]) => Promise<AnalyticsDailySnapshotEntity[]>>(
        (rows) => {
          savedRows.push(...rows)
          return Promise.resolve(rows)
        },
      ),
    }
    siteRepo = { createQueryBuilder: jest.fn<() => MockQb>().mockReturnValue(createQb([{ id: SITE_A }])) }
    inquiryRepo = { createQueryBuilder: jest.fn<() => MockQb>().mockReturnValue(createQb()) }
    repurchaseRepo = { createQueryBuilder: jest.fn<() => MockQb>().mockReturnValue(createQb()) }

    const manager = {
      getRepository: jest.fn().mockReturnValue(snapshotRepo),
    } as unknown as EntityManager
    dataSource = {
      transaction: jest.fn((cb: (manager: EntityManager) => Promise<void>) => cb(manager)),
    }

    siteScopeService = {
      getScopeContext: jest.fn<SiteScopeService['getScopeContext']>().mockResolvedValue(buildCtx()),
    }

    service = new AnalyticsSnapshotService(
      snapshotRepo as unknown as Repository<AnalyticsDailySnapshotEntity>,
      siteRepo as unknown as Repository<CmsSiteEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      dataSource as unknown as DataSource,
      siteScopeService as unknown as SiteScopeService,
    )
  })

  it('重算区间跨度超出 92 天上限应抛出 DATE_RANGE_INVALID', async () => {
    await expect(
      service.rebuildRange({ startDate: '2026-09-01', endDate: '2026-12-11' }, USER_ID),
    ).rejects.toMatchObject({ code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID.code })
    expect(siteScopeService.getScopeContext).not.toHaveBeenCalled()
  })

  it('开始日期晚于结束日期应抛出 DATE_RANGE_INVALID', async () => {
    await expect(
      service.rebuildRange({ startDate: '2026-12-11', endDate: '2026-12-01' }, USER_ID),
    ).rejects.toMatchObject({ code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID.code })
  })

  it('无有效数据范围应 fail-closed 拒绝重算', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      hasValidScope: false,
      isAllScope: false,
      allowedSiteIds: [],
      teamUserIds: [],
    }))

    await expect(
      service.rebuildRange({ startDate: '2026-12-01', endDate: '2026-12-11' }, USER_ID),
    ).rejects.toMatchObject({
      status: 403,
      code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.code,
    })
  })

  it('传参站点超出授权范围应 fail-closed 拒绝重算', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SITE,
      allowedSiteIds: [SITE_A],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    await expect(
      service.rebuildRange({ startDate: '2026-12-01', endDate: '2026-12-11', siteIds: [SITE_B] }, USER_ID),
    ).rejects.toMatchObject({
      status: 403,
      code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.code,
    })
  })

  it('授权站点范围为空时应返回零重算提示且不触发聚合与入库', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SITE,
      allowedSiteIds: [],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    const result = await service.rebuildRange({ startDate: '2026-12-01', endDate: '2026-12-11' }, USER_ID)
    expect(result.rebuiltCount).toBe(0)
    expect(inquiryRepo.createQueryBuilder).not.toHaveBeenCalled()
    expect(dataSource.transaction).not.toHaveBeenCalled()
  })

  it('快照行应按日期×站点聚合且负责人维度统一落零哨兵', async () => {
    inquiryRepo.createQueryBuilder.mockReturnValueOnce(createQb([{
      statDate: '2026-12-10',
      siteId: SITE_A,
      inquiryTotal: '5',
      inquiryValid: '4',
      replied: '2',
      quoted: '3',
      won: '1',
    }]))
    repurchaseRepo.createQueryBuilder.mockReturnValueOnce(createQb([{
      statDate: '2026-12-10',
      siteId: SITE_A,
      direct: '1',
      organic: '2',
    }]))

    const result = await service.rebuildRange({ startDate: '2026-12-10', endDate: '2026-12-10' }, USER_ID)
    expect(result.rebuiltCount).toBe(1)
    expect(savedRows).toHaveLength(1)
    expect(savedRows[0]).toMatchObject({
      statDate: '2026-12-10',
      siteId: SITE_A,
      ownerId: ANALYTICS_SNAPSHOT_OWNER_SENTINEL,
      sourceChannel: 'unknown',
      inquiryTotalCount: 5,
      inquiryValidCount: 4,
      repliedCount: 2,
      quotedOppCount: 3,
      wonOrderCount: 1,
      repurchaseDirectCount: 1,
      repurchaseOrganicCount: 2,
      orderBaseAmount: '0',
    })
    expect(savedRows[0].snapshotComputedAt).toBeInstanceOf(Date)

    // 先删后插：删除覆盖同区间同站点投影行
    expect(dataSource.transaction).toHaveBeenCalledTimes(1)
    expect(deleteQb.delete).toHaveBeenCalled()
    const deleteParams = deleteQb.setParameters.mock.calls[0][0] as Record<string, unknown>
    expect(deleteParams.startDate).toBe('2026-12-10')
    expect(deleteParams.endDate).toBe('2026-12-10')
  })

  it('窗口外日期的聚合行应被丢弃且不同站点行应各自落表', async () => {
    inquiryRepo.createQueryBuilder.mockReturnValueOnce(createQb([
      { statDate: '2026-11-30', siteId: SITE_A, inquiryTotal: '9', inquiryValid: '9', replied: '0', quoted: '0', won: '0' },
      { statDate: '2026-12-01', siteId: SITE_A, inquiryTotal: '3', inquiryValid: '2', replied: '1', quoted: '1', won: '0' },
      { statDate: '2026-12-01', siteId: SITE_B, inquiryTotal: '7', inquiryValid: '6', replied: '2', quoted: '4', won: '2' },
      { statDate: '2026-12-02', siteId: SITE_A, inquiryTotal: '4', inquiryValid: '4', replied: '0', quoted: '2', won: '1' },
    ]))

    const result = await service.rebuildRange({ startDate: '2026-12-01', endDate: '2026-12-02' }, USER_ID)
    expect(result.rebuiltCount).toBe(3)
    expect(savedRows.map(row => `${row.statDate}|${row.siteId}`).sort()).toEqual([
      `2026-12-01|${SITE_A}`,
      `2026-12-01|${SITE_B}`,
      `2026-12-02|${SITE_A}`,
    ])
    const siteBRow = savedRows.find(row => row.siteId === SITE_B)
    expect(siteBRow).toMatchObject({ inquiryTotalCount: 7, wonOrderCount: 2, repurchaseDirectCount: 0 })
  })
})
