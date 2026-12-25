import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import type { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { GrowthGscConnectionEntity } from '../entities/growth-gsc-connection.entity'
import { GrowthGscPageMetricEntity } from '../entities/growth-gsc-page-metric.entity'
import { GrowthSeoTodoEntity } from '../entities/growth-seo-todo.entity'
import {
  GROWTH_GSC_AUTH_TYPE,
  GROWTH_GSC_SYNC_STATUS,
  GROWTH_OUTBOX_TASKS,
  GROWTH_SEO_ISSUE_TYPE,
  GROWTH_SEO_SEVERITY,
  GROWTH_SEO_TODO_STATUS,
} from '../growth.constants'
import type { GscClient, GscFetchOptions, GscPageMetricRow } from './gsc-client.interface'
import { GrowthGscSyncHandler } from './gsc-sync.handler'
import { GrowthGscService } from './gsc.service'

describe('GrowthGscService 与 GrowthGscSyncHandler', () => {
  let cryptoService: CredentialsCryptoService
  let gscService: GrowthGscService
  let syncHandler: GrowthGscSyncHandler

  let connectionStore: GrowthGscConnectionEntity[]
  let metricStore: GrowthGscPageMetricEntity[]
  let todoStore: GrowthSeoTodoEntity[]
  let enqueueMock: jest.Mock<(...args: unknown[]) => Promise<unknown>>
  let fetchPageMetricsMock: jest.Mock<(options: GscFetchOptions) => Promise<GscPageMetricRow[]>>
  let seq: number

  beforeEach(() => {
    seq = 1
    const configService = {
      get: jest.fn((key: string) => (key === 'env' ? 'test' : undefined)),
    } as unknown as ConfigService
    cryptoService = new CredentialsCryptoService(configService)

    connectionStore = []
    metricStore = []
    todoStore = []

    enqueueMock = jest.fn(() =>
      Promise.resolve({ task: { id: 'outbox-gsc-1' }, deduplicated: false }),
    )
    fetchPageMetricsMock = jest.fn(() => Promise.resolve([]))

    const connectionRepo = {
      findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
        const found = connectionStore.find(c => !where.siteId || c.siteId === where.siteId)
        return Promise.resolve(found ?? null)
      }),
      find: jest.fn(({ where }: { where?: { isEnabled?: boolean } } = {}) => {
        if (where?.isEnabled !== undefined)
          return Promise.resolve(connectionStore.filter(c => c.isEnabled === where.isEnabled))
        return Promise.resolve(connectionStore)
      }),
      create: jest.fn((data: Partial<GrowthGscConnectionEntity>) => ({ ...data }) as GrowthGscConnectionEntity),
      save: jest.fn((entity: GrowthGscConnectionEntity) => {
        if (!entity.id) {
          entity.id = `conn-${++seq}`
          connectionStore.push(entity)
        }
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<GrowthGscConnectionEntity>

    const metricRepo = {
      find: jest.fn(({ where }: { where: { siteId: string } }) =>
        Promise.resolve(metricStore.filter(m => m.siteId === where.siteId)),
      ),
      create: jest.fn((data: Partial<GrowthGscPageMetricEntity>) => ({ ...data }) as GrowthGscPageMetricEntity),
      save: jest.fn((entities: GrowthGscPageMetricEntity[]) => {
        for (const entity of entities) {
          if (!entity.id) {
            entity.id = `metric-${++seq}`
            metricStore.push(entity)
          }
        }
        return Promise.resolve(entities)
      }),
      createQueryBuilder: jest.fn(() => {
        let targetSiteId: string | undefined
        const qb = {
          where: jest.fn((_sql: string, params: { siteId?: string }) => {
            if (params.siteId)
              targetSiteId = params.siteId
            return qb
          }),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn(() =>
            Promise.resolve(
              targetSiteId ? metricStore.filter(m => m.siteId === targetSiteId) : metricStore,
            ),
          ),
        }
        return qb
      }),
    } as unknown as Repository<GrowthGscPageMetricEntity>

    const todoRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(todoStore.find(t => t.id === where.id) ?? null),
      ),
      find: jest.fn(({ where }: { where: { siteId: string } }) =>
        Promise.resolve(
          todoStore.filter(
            t => t.siteId === where.siteId
              && (t.status === GROWTH_SEO_TODO_STATUS.OPEN || t.status === GROWTH_SEO_TODO_STATUS.IN_PROGRESS),
          ),
        ),
      ),
      create: jest.fn((data: Partial<GrowthSeoTodoEntity>) => ({ ...data }) as GrowthSeoTodoEntity),
      save: jest.fn((entityOrList: GrowthSeoTodoEntity | GrowthSeoTodoEntity[]) => {
        const list = Array.isArray(entityOrList) ? entityOrList : [entityOrList]
        for (const entity of list) {
          if (!entity.id) {
            entity.id = `todo-${++seq}`
            todoStore.push(entity)
          }
        }
        return Promise.resolve(entityOrList)
      }),
    } as unknown as Repository<GrowthSeoTodoEntity>

    const siteRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id } as CmsSiteEntity),
      ),
    } as unknown as Repository<CmsSiteEntity>

    const dataSource = {
      transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          getRepository: (entityCls: unknown) => {
            if (entityCls === GrowthGscPageMetricEntity)
              return metricRepo
            if (entityCls === GrowthSeoTodoEntity)
              return todoRepo
            if (entityCls === GrowthGscConnectionEntity)
              return connectionRepo
            throw new Error(`未 mock 的 Entity: ${String(entityCls)}`)
          },
        } as unknown as EntityManager
        return cb(manager)
      }),
    } as unknown as DataSource

    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      getScopeContext: jest.fn(() =>
        Promise.resolve({
          userId: 'user-1',
          isAllScope: true,
          hasValidScope: true,
          effectiveScope: 1,
          allowedSiteIds: 'ALL' as const,
          teamUserIds: 'ALL' as const,
          hasExplicitSiteRestriction: false,
        }),
      ),
    } as unknown as SiteScopeService

    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    const gscClient: GscClient = {
      fetchPageMetrics: fetchPageMetricsMock,
    }

    gscService = new GrowthGscService(
      connectionRepo,
      metricRepo,
      todoRepo,
      siteRepo,
      siteScopeService,
      cryptoService,
      outboxService,
    )

    syncHandler = new GrowthGscSyncHandler(
      connectionRepo,
      metricRepo,
      todoRepo,
      dataSource,
      cryptoService,
      gscClient,
    )
  })

  it('配置 GSC 连接应加密凭据落库且触发同步应入队 growth.gsc.sync', async () => {
    const vo = await gscService.upsertConnection(
      'site-1',
      {
        propertyUri: 'sc-domain:brand-us.com',
        authType: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
        credentials: JSON.stringify({
          client_id: 'cid',
          client_secret: 'csec',
          refresh_token: 'rtok',
        }),
      },
      'user-1',
    )

    expect(vo.hasCredentials).toBe(true)
    expect(vo).not.toHaveProperty('credentialsEncrypted')
    expect(connectionStore[0].credentialsEncrypted).toMatch(/^v1:/)

    const enqueued = await gscService.triggerSync('site-1', {}, 'user-1')
    expect(enqueued.idempotencyKey).toMatch(/^growth:gsc:sync:site-1:\d{4}-\d{2}-\d{2}$/)
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: GROWTH_OUTBOX_TASKS.GSC_SYNC,
        connectionKey: 'gsc:site-1',
      }),
    )
  })

  it('应幂等 upsert 页面指标并运行三条异常检测规则，同时对未关闭待办去重更新', async () => {
    await gscService.upsertConnection(
      'site-1',
      {
        propertyUri: 'sc-domain:brand-us.com',
        authType: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
        credentials: JSON.stringify({ refresh_token: 'rtok' }),
      },
      'user-1',
    )

    // 预置两条前 7 天数据（排名第 3），用于验证排名跌落规则
    metricStore.push({
      id: 'm-prev-1',
      siteId: 'site-1',
      connectionId: connectionStore[0].id,
      metricDate: '2026-12-01',
      pageUrl: 'https://www.brand-us.com/products/lathe',
      impressions: 300,
      clicks: 3,
      ctr: '0.010000',
      avgPosition: '3.00',
      indexStatus: null,
    } as GrowthGscPageMetricEntity)

    fetchPageMetricsMock.mockResolvedValue([
      // 同一天同一 URL 在同次返回及后续同步应幂等更新而不重复
      {
        metricDate: '2026-12-10',
        pageUrl: 'https://www.brand-us.com/products/lathe',
        impressions: 600,
        clicks: 4,
        ctr: 0.006667,
        avgPosition: 10.0,
        indexStatus: 'INDEXED',
      },
      {
        metricDate: '2026-12-10',
        pageUrl: 'https://www.brand-us.com/products/broken-page',
        impressions: 50,
        clicks: 0,
        ctr: 0,
        avgPosition: 45,
        indexStatus: 'SOFT_404',
      },
    ])

    const outcome1 = await syncHandler.handle({
      id: 'task-gsc-1',
      payload: {
        siteId: 'site-1',
        startDate: '2026-12-05',
        endDate: '2026-12-11',
      },
    } as unknown as OutboxTaskEntity)

    expect(outcome1.outcome).toBe('succeeded')
    expect(metricStore).toHaveLength(3)
    expect(todoStore).toHaveLength(3)

    const issueTypes = todoStore.map(t => t.issueType)
    expect(issueTypes).toEqual(
      expect.arrayContaining([
        GROWTH_SEO_ISSUE_TYPE.LOW_CTR,
        GROWTH_SEO_ISSUE_TYPE.RANK_DROP,
        GROWTH_SEO_ISSUE_TYPE.INDEX_ERROR,
      ]),
    )
    const indexTodo = todoStore.find(t => t.issueType === GROWTH_SEO_ISSUE_TYPE.INDEX_ERROR)
    expect(indexTodo?.severity).toBe(GROWTH_SEO_SEVERITY.HIGH)

    // 第二次同步更新指标，未关闭待办不得重复创建
    fetchPageMetricsMock.mockResolvedValue([
      {
        metricDate: '2026-12-10',
        pageUrl: 'https://www.brand-us.com/products/lathe',
        impressions: 900,
        clicks: 5,
        ctr: 0.005556,
        avgPosition: 12.0,
        indexStatus: 'INDEXED',
      },
      {
        metricDate: '2026-12-10',
        pageUrl: 'https://www.brand-us.com/products/broken-page',
        impressions: 80,
        clicks: 0,
        ctr: 0,
        avgPosition: 46,
        indexStatus: '404_NOT_FOUND',
      },
    ])

    const res2 = await syncHandler.syncSite('site-1', {
      startDate: '2026-12-05',
      endDate: '2026-12-11',
    })

    // 指标条数仍为 3（幂等更新而非新增），待办条数仍为 3（去重更新而非堆积）
    expect(metricStore).toHaveLength(3)
    expect(todoStore).toHaveLength(3)
    expect(res2?.todosCreated).toBe(0)
    expect(res2?.todosUpdated).toBe(3)
    expect(metricStore.find(m => m.pageUrl.endsWith('/lathe') && m.metricDate === '2026-12-10')?.impressions).toBe(900)
  })

  it('单站同步发生授权失效时应仅记录该站错误而不阻塞其他站点同步', async () => {
    await gscService.upsertConnection(
      'site-bad',
      {
        propertyUri: 'sc-domain:bad.com',
        authType: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
        credentials: JSON.stringify({ refresh_token: 'expired' }),
      },
      'user-1',
    )
    await gscService.upsertConnection(
      'site-good',
      {
        propertyUri: 'sc-domain:good.com',
        authType: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
        credentials: JSON.stringify({ refresh_token: 'valid' }),
      },
      'user-1',
    )

    fetchPageMetricsMock.mockImplementation((options) => {
      if (options.propertyUri === 'sc-domain:bad.com')
        return Promise.reject(new Error('GSC API 响应异常（HTTP 401）：invalid_grant'))
      return Promise.resolve([
        {
          metricDate: '2026-12-10',
          pageUrl: 'https://good.com/',
          impressions: 800,
          clicks: 4,
          ctr: 0.005,
          avgPosition: 4.5,
          indexStatus: null,
        },
      ])
    })

    const batchResult = await syncHandler.syncAllEnabledSites({
      startDate: '2026-12-05',
      endDate: '2026-12-11',
    })

    expect(batchResult.total).toBe(2)
    expect(batchResult.failed).toHaveLength(1)
    expect(batchResult.failed[0].siteId).toBe('site-bad')
    expect(batchResult.failed[0].error).toContain('401')

    expect(batchResult.succeeded).toHaveLength(1)
    expect(batchResult.succeeded[0].siteId).toBe('site-good')

    const badConn = connectionStore.find(c => c.siteId === 'site-bad')
    const goodConn = connectionStore.find(c => c.siteId === 'site-good')
    expect(badConn?.syncStatus).toBe(GROWTH_GSC_SYNC_STATUS.ERROR)
    expect(badConn?.lastError).toContain('HTTP 401')
    expect(goodConn?.syncStatus).toBe(GROWTH_GSC_SYNC_STATUS.HEALTHY)
    expect(goodConn?.lastError).toBeNull()
  })

  it('每日定时任务载荷不含 siteId 时应自动走全站批量同步并在零启用连接时标记 skipped', async () => {
    const emptyOutcome = await syncHandler.handle({
      id: 'task-gsc-cron-empty',
      payload: { now: '2026-12-25T00:00:00.000Z' },
    } as unknown as OutboxTaskEntity)

    expect(emptyOutcome).toEqual({
      outcome: 'succeeded',
      result: {
        mode: 'cron_batch',
        total: 0,
        succeededCount: 0,
        failedCount: 0,
        skipped: true,
      },
    })

    await gscService.upsertConnection(
      'site-cron-1',
      {
        propertyUri: 'sc-domain:poenyhome.com',
        authType: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
        credentials: JSON.stringify({ refresh_token: 'valid' }),
      },
      'user-1',
    )
    fetchPageMetricsMock.mockResolvedValue([])

    const activeOutcome = await syncHandler.handle({
      id: 'task-gsc-cron-active',
      payload: { now: '2026-12-25T00:00:00.000Z' },
    } as unknown as OutboxTaskEntity)

    expect(activeOutcome).toEqual({
      outcome: 'succeeded',
      result: {
        mode: 'cron_batch',
        total: 1,
        succeededCount: 1,
        failedCount: 0,
        skipped: false,
      },
    })
  })
})
