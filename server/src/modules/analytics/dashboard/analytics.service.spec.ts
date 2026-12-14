import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { AnalyticsDashboardService } from './analytics.service'
import { CmsSiteDomainEntity } from '../../cms/entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import {
  CRM_OPPORTUNITY_STAGE,
  CRM_REPURCHASE_ATTRIBUTION_KIND,
} from '../../crm/crm.constants'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../../crm/entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../../crm/entities/crm-after-sales-task.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../../crm/entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../../crm/entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../../crm/entities/crm-repurchase-attribution.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { GrowthGscPageMetricEntity } from '../../growth/entities/growth-gsc-page-metric.entity'
import type { PermissionService } from '../../system/permission.service'
import type { DataScopeContext } from '../../system/scope/site-scope.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_ALL, DATA_SCOPE_SELF, DATA_SCOPE_SITE } from '../../system/system.constants'
import { AnalyticsErrorCode } from '../error-codes'

const USER_ID = '00000000-0000-4000-8000-000000000001'
const SITE_A = '00000000-0000-4000-8000-000000000011'
const SITE_B = '00000000-0000-4000-8000-000000000012'

/** 可链式 mock 的 QueryBuilder（含可编程的取值终端） */
type MockQb = Record<string, jest.Mock> & {
  getRawOne: jest.Mock<() => Promise<Record<string, unknown> | undefined>>
  getRawMany: jest.Mock<() => Promise<Record<string, unknown>[]>>
}

function createQb(script: { rawOne?: unknown, rawMany?: unknown[] } = {}): MockQb {
  const qb = {} as MockQb
  for (const method of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
    'addGroupBy',
    'orderBy',
    'addOrderBy',
    'limit',
    'offset',
    'setParameters',
    'innerJoin',
    'leftJoin',
    'delete',
  ]) {
    qb[method] = jest.fn().mockReturnValue(qb)
  }
  qb.getRawOne = script.rawOne === undefined
    ? jest.fn<() => Promise<Record<string, unknown> | undefined>>()
    : jest.fn<() => Promise<Record<string, unknown> | undefined>>().mockResolvedValue(script.rawOne as Record<string, unknown>)
  qb.getRawMany = jest.fn<() => Promise<Record<string, unknown>[]>>()
    .mockResolvedValue((script.rawMany ?? []) as Record<string, unknown>[])
  return qb
}

interface RepoMock { createQueryBuilder: jest.Mock<() => MockQb> }

function createRepoMock(...qbs: MockQb[]): RepoMock {
  const createQueryBuilder = jest.fn<() => MockQb>()
  let cursor = 0
  createQueryBuilder.mockImplementation(() => {
    const qb = qbs[Math.min(cursor, qbs.length - 1)]
    cursor += 1
    return qb
  })
  return { createQueryBuilder }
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

describe('AnalyticsDashboardService 聚合与口径守护', () => {
  let service: AnalyticsDashboardService
  let siteRepo: RepoMock
  let domainRepo: RepoMock
  let inquiryRepo: RepoMock
  let oppRepo: RepoMock
  let accountRepo: RepoMock
  let activityLogRepo: RepoMock
  let reviewRepo: RepoMock
  let afterSalesTaskRepo: RepoMock
  let afterSalesIssueRepo: RepoMock
  let recTaskRepo: RepoMock
  let repurchaseRepo: RepoMock
  let todoRepo: RepoMock
  let gscRepo: RepoMock
  let siteScopeService: { getScopeContext: jest.Mock<SiteScopeService['getScopeContext']> }
  let permissionService: { getUserPermissionCodes: jest.Mock<PermissionService['getUserPermissionCodes']> }
  let orderRepoMocks: { createQueryBuilder: jest.Mock }[]

  beforeEach(() => {
    siteRepo = createRepoMock(createQb({ rawOne: { published: '3', pending: '1' } }))
    domainRepo = createRepoMock(createQb({ rawMany: [] }))
    inquiryRepo = createRepoMock(createQb({ rawOne: null }), createQb({ rawOne: null }), createQb({ rawMany: [] }))
    oppRepo = createRepoMock(createQb({ rawMany: [] }))
    accountRepo = createRepoMock(createQb())
    activityLogRepo = createRepoMock(createQb({ rawOne: { orderCount: '0' } }), createQb({ rawMany: [] }))
    reviewRepo = createRepoMock(createQb({ rawMany: [] }))
    afterSalesTaskRepo = createRepoMock(createQb({ rawOne: { createdInWindow: '0', closedInWindow: '0', pendingNow: '0' } }))
    afterSalesIssueRepo = createRepoMock(createQb({ rawOne: { openNow: '0', resolvedInWindow: '0', avgResolveHours: null } }))
    recTaskRepo = createRepoMock(createQb({ rawOne: { touch: '0', reply: '0' } }))
    repurchaseRepo = createRepoMock(createQb({ rawMany: [] }), createQb({ rawMany: [] }))
    todoRepo = createRepoMock(createQb({ rawOne: { dueCount: '0' } }))
    gscRepo = createRepoMock(createQb({ rawMany: [] }))

    siteScopeService = {
      getScopeContext: jest.fn<SiteScopeService['getScopeContext']>().mockResolvedValue(buildCtx()),
    }
    permissionService = {
      getUserPermissionCodes: jest.fn<PermissionService['getUserPermissionCodes']>().mockResolvedValue([
        'analytics:dashboard:query',
      ]),
    }

    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )
  })

  // ===== 观察窗口与时间区间校验 =====

  it('非法统计时区应抛出 DATE_RANGE_INVALID', async () => {
    await expect(service.getFunnel({ timezone: 'Mars/Olympus' }, USER_ID)).rejects.toMatchObject({
      code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID.code,
    })
  })

  it('开始日期晚于结束日期应抛出 DATE_RANGE_INVALID', async () => {
    await expect(
      service.getOpsHealth({ startDate: '2026-12-11', endDate: '2026-12-01' }, USER_ID),
    ).rejects.toMatchObject({ code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID.code })
  })

  it('统计区间跨度超出 366 天上限应抛出 DATE_RANGE_INVALID', async () => {
    await expect(
      service.getFinance({ startDate: '2025-01-01', endDate: '2026-12-11' }, USER_ID),
    ).rejects.toMatchObject({ code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID.code })
  })

  it('未传日期时默认观察最近 30 天且漏斗响应携带窗口元数据', async () => {
    const vo = await service.getFunnel({ timezone: 'UTC' }, USER_ID)
    const dayMs = 24 * 60 * 60 * 1000
    expect(vo.endAt - vo.startAt).toBe(30 * dayMs)
    expect(vo.timezone).toBe('UTC')
    expect(vo.cutoffAt).toBeLessThanOrEqual(Date.now())
  })

  it('Asia/Shanghai 时区切日应换算为 UTC 前一日 16 点起止', async () => {
    await service.getFunnel({ startDate: '2026-12-11', endDate: '2026-12-11', timezone: 'Asia/Shanghai' }, USER_ID)
    const funnelQb = inquiryRepo.createQueryBuilder.mock.results[0]?.value as MockQb
    const params = funnelQb.setParameters.mock.calls[0][0] as Record<string, unknown>
    expect(params.windowStart).toEqual(new Date('2026-12-10T16:00:00.000Z'))
    expect(params.windowEnd).toEqual(new Date('2026-12-11T16:00:00.000Z'))
  })

  // ===== 数据范围守护 =====

  it('传入未授权站点应 fail-closed 抛出 SITE_SCOPE_DENIED', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SITE,
      allowedSiteIds: [SITE_A],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    await expect(
      service.getOpsHealth({ siteIds: [SITE_B] }, USER_ID),
    ).rejects.toMatchObject({
      status: 403,
      code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.code,
    })
  })

  it('无有效数据范围（无启用角色）应 fail-closed 拒绝查询', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      hasValidScope: false,
      isAllScope: false,
      allowedSiteIds: [],
      teamUserIds: [],
    }))

    await expect(service.getFunnel({}, USER_ID)).rejects.toMatchObject({
      status: 403,
      code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.code,
    })
    expect(siteRepo.createQueryBuilder).not.toHaveBeenCalled()
  })

  it('授权站点范围为空时应短路返回零值面板且不触发聚合查询', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SITE,
      allowedSiteIds: [],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    const vo = await service.getOpsHealth({}, USER_ID)
    expect(vo).toMatchObject({
      publishedSiteCount: 0,
      pendingSiteCount: 0,
      expiringOrAbnormalCertCount: 0,
      unhealthyMailboxCount: 0,
      ambiguousMailCount: 0,
      earliestUnresolvedIssueAt: null,
    })
    expect(siteRepo.createQueryBuilder).not.toHaveBeenCalled()
    expect(domainRepo.createQueryBuilder).not.toHaveBeenCalled()
    expect(reviewRepo.createQueryBuilder).not.toHaveBeenCalled()
  })

  it('仅本人范围应强制负责人过滤收敛为当前用户', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SELF,
      allowedSiteIds: [SITE_A],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    await service.getLifecycle({}, USER_ID)
    const taskQb = afterSalesTaskRepo.createQueryBuilder.mock.results[0]?.value as MockQb
    const scopeParams = taskQb.setParameters.mock.calls.find(call =>
      Object.keys(call[0] as Record<string, unknown>).includes('scopeOwnerIds'),
    )
    expect(scopeParams).toBeDefined()
    expect((scopeParams?.[0] as Record<string, unknown>).scopeOwnerIds).toEqual([USER_ID])
  })

  // ===== 获客漏斗口径 =====

  it('空数据时漏斗各比率应除零归 0 且返回空来源分布', async () => {
    const vo = await service.getFunnel({}, USER_ID)
    expect(vo.totalInquiries).toBe(0)
    expect(vo.validInquiries).toBe(0)
    expect(vo.validRate).toBe(0)
    expect(vo.quoteRate).toBe(0)
    expect(vo.winRate).toBe(0)
    expect(vo.firstResponse).toEqual({
      medianSec: null,
      p95Sec: null,
      overdueCount: 0,
      unrepliedCount: 0,
      verifiedRepliedCount: 0,
    })
    expect(vo.buyerSources).toEqual([])
    expect(vo.gscMetrics).toEqual([])
  })

  it('漏斗各级比率应按分母逐级换算且分位数应从聚合行数值归一', async () => {
    inquiryRepo = createRepoMock(
      createQb({ rawOne: { total: '10', valid: '8', quoted: '4', won: '1' } }),
      createQb({ rawOne: { verified: '10', medianSec: '3600.5', p95Sec: '28800', overdue: '3', unreplied: '5' } }),
      createQb({ rawMany: [] }),
    )
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getFunnel({}, USER_ID)
    expect(vo.totalInquiries).toBe(10)
    expect(vo.validRate).toBe(0.8)
    expect(vo.quoteRate).toBe(0.5)
    expect(vo.winRate).toBe(0.25)
    expect(vo.firstResponse).toEqual({
      medianSec: 3600.5,
      p95Sec: 28800,
      overdueCount: 3,
      unrepliedCount: 5,
      verifiedRepliedCount: 10,
    })
  })

  it('买家来源无 UTM 快照时应显式归入未知分组并标注中文标签', async () => {
    // buyerSource 聚合链的 qb 单留引用，用于排序别名的引号契约断言（见用例末尾）
    const buyerSourceQb = createQb({
      rawMany: [
        { channel: '', inquiryCount: '2', validCount: '1', wonCount: '0' },
        { channel: 'google', inquiryCount: '6', validCount: '5', wonCount: '2' },
      ],
    })
    inquiryRepo = createRepoMock(
      createQb({ rawOne: null }),
      createQb({ rawOne: null }),
      buyerSourceQb,
    )
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getFunnel({}, USER_ID)
    expect(vo.buyerSources).toHaveLength(2)
    expect(vo.buyerSources[0]).toMatchObject({ channel: 'unknown', label: '未知来源' })
    expect(vo.buyerSources[1]).toMatchObject({ channel: 'google', label: 'google', inquiryCount: 6 })
    // order 模块接入前成交金额不冒算
    expect(vo.buyerSources[1].orderBaseAmount).toBeNull()
    // 契约守护：真实 PG 会把未加引号的标识符折叠为小写，ORDER BY 引用驼峰输出别名必须带引号
    // （回归守护：裸别名曾在真库触发 column "inquirycount" does not exist 500）
    expect(buyerSourceQb.orderBy).toHaveBeenCalledWith('"inquiryCount"', 'DESC')
  })

  // ===== 履约与资金毛利 =====
  // 旧口径用例已随订单域事实源接入移除：成交订单数不再取商机成交日志，
  // 成本毛利不再固定零值，改由「财务面板应聚合订单域真实金额」等用例守护新口径

  it('无成本毛利权限时毛利与成本字段应全部剥离为 null', async () => {
    permissionService.getUserPermissionCodes.mockResolvedValue(['analytics:dashboard:query'])
    ;(orderRepoMocks[0].createQueryBuilder).mockReturnValue(makeFinanceQb({ orderCount: 2, totalOrderBaseAmount: '100.00', deliveredBaseAmount: '0', netReceivedBaseAmount: '0' }))
    ;(orderRepoMocks[1].createQueryBuilder).mockReturnValue(makeFinanceQb({ standard: '0', custom: '0' }))
    ;(orderRepoMocks[2].createQueryBuilder).mockReturnValue(makeFinanceQb({ due: '0', overdue: '0' }))
    ;(orderRepoMocks[3].createQueryBuilder).mockReturnValue(makeFinanceQb({ refund: '0' }))

    const vo = await service.getFinance({}, USER_ID)
    expect(vo.estimatedProfitBaseAmount).toBeNull()
    expect(vo.estimatedMarginRate).toBeNull()
    expect(vo.totalCostBaseAmount).toBeNull()
    expect(vo.costCompletenessRate).toBeNull()
    expect(vo.confirmedCostRatio).toBeNull()
  })

  // ===== 售后与复购 =====

  it('复购回复率应为回复数除以触达数且零触达时归 0', async () => {
    const emptyVo = await service.getLifecycle({}, USER_ID)
    expect(emptyVo.repurchase.buyerReplyRate).toBe(0)

    recTaskRepo = createRepoMock(createQb({ rawOne: { touch: '4', reply: '1' } }))
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getLifecycle({}, USER_ID)
    expect(vo.repurchase.buyerReplyRate).toBe(0.25)
  })

  it('复购三口径计数应按归因口径拆分且自然复购不并入推荐功劳', async () => {
    repurchaseRepo = createRepoMock(createQb({
      rawMany: [
        { kind: String(CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_RECOMMENDATION), cnt: '3' },
        { kind: String(CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY), cnt: '2' },
        { kind: String(CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_ORGANIC), cnt: '5' },
      ],
    }))
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getLifecycle({}, USER_ID)
    expect(vo.repurchase.directRepurchaseCount).toBe(3)
    expect(vo.repurchase.historicalAssistedNaturalCount).toBe(2)
    expect(vo.repurchase.pureOrganicRepurchaseCount).toBe(5)
  })

  it('售后关闭率应按窗口内关闭数除以创建数计算', async () => {
    afterSalesTaskRepo = createRepoMock(
      createQb({ rawOne: { createdInWindow: '8', closedInWindow: '6', pendingNow: '2' } }),
    )
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getLifecycle({ startDate: '2026-12-01', endDate: '2026-12-11' }, USER_ID)
    expect(vo.afterSales.closeRate).toBe(0.75)
    expect(vo.afterSales.pendingCallbackCount).toBe(2)
  })

  // ===== 站群与邮箱健康 =====

  it('最早未处理异常应取证书异常与身份歧义裁决中的较早者并附摘要', async () => {
    domainRepo = createRepoMock(createQb({
      rawMany: [{
        id: 'd1',
        host: 'shop-a.com',
        tlsStatus: '3',
        tlsExpiresAt: new Date('2026-12-09T00:00:00Z'),
        lastCheckedAt: null,
      }],
    }))
    reviewRepo = createRepoMock(createQb({
      rawMany: [{ id: 'r1', createTime: new Date('2026-12-10T00:00:00Z') }],
    }))
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const vo = await service.getOpsHealth({ startDate: '2026-12-01', endDate: '2026-12-11' }, USER_ID)
    expect(vo.publishedSiteCount).toBe(3)
    expect(vo.pendingSiteCount).toBe(1)
    expect(vo.expiringOrAbnormalCertCount).toBe(1)
    expect(vo.ambiguousMailCount).toBe(1)
    expect(vo.earliestUnresolvedIssueAt).toBe(new Date('2026-12-09T00:00:00Z').getTime())
    expect(vo.earliestUnresolvedIssueSummary).toContain('shop-a.com')
  })

  it('无异常时最早未处理异常应为 null（暴露积压长尾语义）', async () => {
    const vo = await service.getOpsHealth({}, USER_ID)
    expect(vo.earliestUnresolvedIssueAt).toBeNull()
    expect(vo.earliestUnresolvedIssueSummary).toBeNull()
  })

  // ===== 受控下钻 =====

  it('未知下钻指标标识应抛 METRIC_UNKNOWN 且不触发范围解析', async () => {
    await expect(
      service.getDrilldown({ metricKey: 'EVIL_METRIC' } as never, USER_ID),
    ).rejects.toMatchObject({
      code: AnalyticsErrorCode.ANALYTICS_DRILLDOWN_METRIC_UNKNOWN.code,
    })
    expect(siteScopeService.getScopeContext).not.toHaveBeenCalled()
  })

  it('空授权范围的下钻应返回空页且不触发源查询', async () => {
    siteScopeService.getScopeContext.mockResolvedValue(buildCtx({
      isAllScope: false,
      effectiveScope: DATA_SCOPE_SITE,
      allowedSiteIds: [],
      teamUserIds: [USER_ID],
      hasExplicitSiteRestriction: true,
    }))

    const page = await service.getDrilldown({ metricKey: 'FUNNEL_INQUIRY_TOTAL', pageNo: 1, pageSize: 10 }, USER_ID)
    expect(page).toEqual({ list: [], total: 0 })
    expect(inquiryRepo.createQueryBuilder).not.toHaveBeenCalled()
  })

  it('FINANCE_ORDER 下钻应在无成本权限时剥离金额并保留行结构', async () => {
    permissionService.getUserPermissionCodes.mockResolvedValue([])
    const occurredAt = new Date('2026-12-10T10:00:00Z')
    activityLogRepo = createRepoMock(createQb({
      rawMany: [{
        recordId: 'opp-1',
        recordNo: 'OPP-20261210-0001',
        siteId: SITE_A,
        siteName: '站A',
        accountName: '客户甲',
        ownerName: '张三',
        extraSummary: '采购项目',
        stage: String(CRM_OPPORTUNITY_STAGE.WON),
        currency: 'USD',
        baseAmount: '99.50',
        occurredAt,
        totalCount: '1',
      }],
    }))
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const page = await service.getDrilldown(
      { metricKey: 'FINANCE_ORDER', startDate: '2026-12-01', endDate: '2026-12-11', pageNo: 1, pageSize: 10 },
      USER_ID,
    )
    expect(page.total).toBe(1)
    expect(page.list[0]).toMatchObject({
      recordId: 'opp-1',
      recordNo: 'OPP-20261210-0001',
      recordType: 'OPPORTUNITY',
      siteName: '站A',
      ownerName: '张三',
      statusLabel: '成交',
      occurredAt: occurredAt.getTime(),
    })
    // 无成本权限：商机估算额剥离
    expect(page.list[0].baseAmount).toBeNull()
  })

  it('下钻分页总数应取自窗口函数计数而非行数', async () => {
    const rows = [
      { recordId: 'i1', recordNo: 'INQ-1', siteId: SITE_A, validityStatus: '1', countryCode: 'US', occurredAt: new Date('2026-12-10T00:00:00Z'), totalCount: '2' },
      { recordId: 'i2', recordNo: 'INQ-2', siteId: SITE_A, validityStatus: '0', countryCode: null, occurredAt: new Date('2026-12-09T00:00:00Z'), totalCount: '2' },
    ]
    inquiryRepo = createRepoMock(createQb({ rawMany: rows }))
    orderRepoMocks = [
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
      { createQueryBuilder: jest.fn() },
    ]
    service = new AnalyticsDashboardService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      domainRepo as unknown as Repository<CmsSiteDomainEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      activityLogRepo as unknown as Repository<CrmActivityLogEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      gscRepo as unknown as Repository<GrowthGscPageMetricEntity>,
      orderRepoMocks[0] as never,
      orderRepoMocks[1] as never,
      orderRepoMocks[2] as never,
      orderRepoMocks[3] as never,
      orderRepoMocks[4] as never,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
    )

    const page = await service.getDrilldown(
      { metricKey: 'FUNNEL_INQUIRY_TOTAL', pageNo: 1, pageSize: 2 },
      USER_ID,
    )
    expect(page.total).toBe(2)
    expect(page.list).toHaveLength(2)
    expect(page.list[1].statusLabel).toBe('待判定')
    expect(page.list[1].extraSummary).toBeNull()
  })

  function makeFinanceQb(raw: Record<string, unknown>) {
    const qb: Record<string, jest.Mock & { getRawOne?: jest.Mock, getRawMany?: jest.Mock }> = {}
    for (const method of ['select', 'addSelect', 'where', 'andWhere', 'innerJoin', 'setParameters']) {
      qb[method] = jest.fn().mockReturnThis()
    }
    qb.getRawOne = jest.fn(() => Promise.resolve(raw))
    qb.getRawMany = jest.fn(() => Promise.resolve([raw]))
    return qb
  }

  it('财务面板应聚合订单域真实金额，无成本权限时成本字段剥离', async () => {
    ;(orderRepoMocks[0].createQueryBuilder).mockReturnValue(
      makeFinanceQb({ orderCount: 3, totalOrderBaseAmount: '30000.00', deliveredBaseAmount: '20000.00', netReceivedBaseAmount: '25000.00' }),
    )
    ;(orderRepoMocks[1].createQueryBuilder).mockReturnValue(makeFinanceQb({ standard: '24000.00', custom: '6000.00' }))
    ;(orderRepoMocks[2].createQueryBuilder).mockReturnValue(makeFinanceQb({ due: '500.00', overdue: '300.00' }))
    ;(orderRepoMocks[3].createQueryBuilder).mockReturnValue(makeFinanceQb({ refund: '200.00' }))

    const vo = await service.getFinance({}, USER_ID)

    expect(vo.orderCount).toBe(3)
    expect(vo.totalOrderBaseAmount).toBe(30000)
    expect(vo.standardSkuBaseAmount).toBe(24000)
    expect(vo.customOemBaseAmount).toBe(6000)
    expect(vo.deliveredBaseAmount).toBe(20000)
    expect(vo.netReceivedBaseAmount).toBe(25000)
    expect(vo.receivableDueBaseAmount).toBe(500)
    expect(vo.receivableOverdueBaseAmount).toBe(300)
    expect(vo.refundBaseAmount).toBe(200)
    // 无成本权限：成本与毛利字段剥离（不返回 0 误导）
    expect(vo.estimatedProfitBaseAmount).toBeNull()
    expect(vo.totalCostBaseAmount).toBeNull()
    // 未查询成本表
    expect(orderRepoMocks[4].createQueryBuilder).not.toHaveBeenCalled()
  })

  it('有成本权限时财务面板返回成本毛利聚合与完成度', async () => {
    permissionService.getUserPermissionCodes.mockResolvedValue(['analytics:dashboard:query', 'analytics:profit:query'])
    ;(orderRepoMocks[0].createQueryBuilder).mockReturnValue(
      makeFinanceQb({ orderCount: 4, totalOrderBaseAmount: '40000.00', deliveredBaseAmount: '0', netReceivedBaseAmount: '0' }),
    )
    ;(orderRepoMocks[1].createQueryBuilder).mockReturnValue(makeFinanceQb({ standard: '40000.00', custom: '0' }))
    ;(orderRepoMocks[2].createQueryBuilder).mockReturnValue(makeFinanceQb({ due: '0', overdue: '0' }))
    ;(orderRepoMocks[3].createQueryBuilder).mockReturnValue(makeFinanceQb({ refund: '0' }))
    ;(orderRepoMocks[4].createQueryBuilder).mockReturnValue(makeFinanceQb({ estimated: '18000.00', confirmed: '5000.00', costOrders: 2 }))

    const vo = await service.getFinance({}, USER_ID)

    expect(vo.estimatedCostBaseAmount).toBe(18000)
    expect(vo.confirmedCostBaseAmount).toBe(5000)
    expect(vo.totalCostBaseAmount).toBe(23000)
    expect(vo.estimatedProfitBaseAmount).toBe(17000)
    expect(vo.costCompleteOrderCount).toBe(2)
    expect(vo.costCompletenessRate).toBeCloseTo(0.5, 4)
    expect(vo.confirmedCostRatio).toBeCloseTo(0.125, 4)
  })

  it('逾期应收与退款下钻应返回订单域明细', async () => {
    const drillQb = (raw: Record<string, unknown>) => {
      const qb: Record<string, jest.Mock & { getRawMany?: jest.Mock }> = {}
      for (const method of ['select', 'addSelect', 'where', 'andWhere', 'innerJoin', 'setParameters', 'orderBy', 'addOrderBy', 'offset', 'limit']) {
        qb[method] = jest.fn().mockReturnThis()
      }
      qb.getRawMany = jest.fn(() => Promise.resolve([raw]))
      return qb
    }
    ;(orderRepoMocks[2].createQueryBuilder).mockReturnValue(
      drillQb({ recordId: 'plan-1', recordNo: 'SO-1 · 尾款', currency: 'USD', baseAmount: '300.00', occurredAt: '2026-12-10', planStatus: 3, totalCount: '1' }),
    )
    ;(orderRepoMocks[3].createQueryBuilder).mockReturnValue(
      drillQb({ recordId: 'refund-1', recordNo: 'SO-1', currency: 'USD', baseAmount: '200.00', occurredAt: new Date('2026-12-12T08:00:00Z'), totalCount: '1' }),
    )

    const receivable = await service.getDrilldown({ metricKey: 'FINANCE_RECEIVABLE_OVERDUE', pageNo: 1, pageSize: 10 }, USER_ID)
    expect(receivable.total).toBe(1)
    expect(receivable.list[0]?.recordType).toBe('receivable_plan')
    expect(receivable.list[0]?.baseAmount).toBe(300)

    const refund = await service.getDrilldown({ metricKey: 'FINANCE_REFUND', pageNo: 1, pageSize: 10 }, USER_ID)
    expect(refund.total).toBe(1)
    expect(refund.list[0]?.recordType).toBe('refund_receipt')
    expect(refund.list[0]?.baseAmount).toBe(200)
  })
})
