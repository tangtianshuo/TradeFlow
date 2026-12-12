import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CrmLifecycleService } from './lifecycle.service'
import { CrmRecommendationDispatchHandler } from './recommendation-dispatch.handler'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import type { NotificationService } from '../../notification/notification.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { CrmMailPortRegistry, CrmOrderLookupRegistry } from '../crm-ports.registry'
import {
  CRM_AFTER_SALES_TASK_STATUS,
  CRM_RECOMMENDATION_STATUS,
  CRM_REPURCHASE_ATTRIBUTION_KIND,
  CRM_WHOLE_ORDER_BATCH_ID,
} from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactSuppressionEntity } from '../entities/crm-contact-suppression.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmRecommendationRuleEntity } from '../entities/crm-recommendation-rule.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../entities/crm-repurchase-attribution.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'

const SITE_ID = '00000000-0000-4000-8000-000000000201'
const SITE_NEW_ID = '00000000-0000-4000-8000-000000000202'
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000301'
const CONTACT_ID = '00000000-0000-4000-8000-000000000302'
const ORDER_ID = '00000000-0000-4000-8000-000000000601'
const USER_ID = '00000000-0000-4000-8000-000000000011'
const SKU_ID = '00000000-0000-4000-8000-000000000102'
const PRODUCT_ID = '00000000-0000-4000-8000-000000000101'

function createRepoMock<T extends object>() {
  let seq = 1
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    create: jest.fn((data?: Partial<T>) => ({
      id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
      ...data,
    }) as T),
    save: jest.fn((entity: T) => Promise.resolve(entity)),
  }
}

describe('CrmLifecycleService 售后、五重抑制、撤销与复购归因', () => {
  let service: CrmLifecycleService
  let dispatchHandler: CrmRecommendationDispatchHandler

  let afterSalesTaskRepo: ReturnType<typeof createRepoMock<CrmAfterSalesTaskEntity>>
  let afterSalesIssueRepo: ReturnType<typeof createRepoMock<CrmAfterSalesIssueEntity>>
  let recRuleRepo: ReturnType<typeof createRepoMock<CrmRecommendationRuleEntity>>
  let recTaskRepo: ReturnType<typeof createRepoMock<CrmRecommendationTaskEntity>>
  let suppressionRepo: ReturnType<typeof createRepoMock<CrmContactSuppressionEntity>>
  let repurchaseRepo: ReturnType<typeof createRepoMock<CrmRepurchaseAttributionEntity>>
  let accountRepo: ReturnType<typeof createRepoMock<CrmAccountEntity>>
  let contactRepo: ReturnType<typeof createRepoMock<CrmContactEntity>>
  let skuRepo: ReturnType<typeof createRepoMock<PimSkuEntity>>
  let productRepo: ReturnType<typeof createRepoMock<PimProductEntity>>
  let siteProductRepo: ReturnType<typeof createRepoMock<PimSiteProductEntity>>

  let txAfterSalesTaskRepo: ReturnType<typeof createRepoMock<CrmAfterSalesTaskEntity>>
  let txRecTaskRepo: ReturnType<typeof createRepoMock<CrmRecommendationTaskEntity>>
  let txOppRepo: ReturnType<typeof createRepoMock<CrmOpportunityEntity>>
  let txAttrRepo: ReturnType<typeof createRepoMock<CrmRepurchaseAttributionEntity>>
  let txTodoRepo: ReturnType<typeof createRepoMock<CrmTodoEntity>>
  let txLogRepo: ReturnType<typeof createRepoMock<CrmActivityLogEntity>>

  let mailPortRegistry: CrmMailPortRegistry
  let orderLookupRegistry: CrmOrderLookupRegistry
  let outboxService: { enqueue: jest.Mock<OutboxService['enqueue']> }

  beforeEach(() => {
    afterSalesTaskRepo = createRepoMock<CrmAfterSalesTaskEntity>()
    afterSalesIssueRepo = createRepoMock<CrmAfterSalesIssueEntity>()
    recRuleRepo = createRepoMock<CrmRecommendationRuleEntity>()
    recTaskRepo = createRepoMock<CrmRecommendationTaskEntity>()
    suppressionRepo = createRepoMock<CrmContactSuppressionEntity>()
    repurchaseRepo = createRepoMock<CrmRepurchaseAttributionEntity>()
    accountRepo = createRepoMock<CrmAccountEntity>()
    contactRepo = createRepoMock<CrmContactEntity>()
    skuRepo = createRepoMock<PimSkuEntity>()
    productRepo = createRepoMock<PimProductEntity>()
    siteProductRepo = createRepoMock<PimSiteProductEntity>()

    txAfterSalesTaskRepo = createRepoMock<CrmAfterSalesTaskEntity>()
    txRecTaskRepo = createRepoMock<CrmRecommendationTaskEntity>()
    txOppRepo = createRepoMock<CrmOpportunityEntity>()
    txAttrRepo = createRepoMock<CrmRepurchaseAttributionEntity>()
    txTodoRepo = createRepoMock<CrmTodoEntity>()
    txLogRepo = createRepoMock<CrmActivityLogEntity>()

    const repoMap = new Map<unknown, unknown>([
      [CrmAfterSalesTaskEntity, txAfterSalesTaskRepo],
      [CrmRecommendationTaskEntity, txRecTaskRepo],
      [CrmOpportunityEntity, txOppRepo],
      [CrmRepurchaseAttributionEntity, txAttrRepo],
      [CrmTodoEntity, txTodoRepo],
      [CrmActivityLogEntity, txLogRepo],
    ])

    const txManager = {
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as EntityManager

    const dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    const siteScopeService = {
      assertSiteAccess: jest.fn<SiteScopeService['assertSiteAccess']>().mockResolvedValue(undefined),
      assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const notificationService = {
      dispatchNotification: jest.fn<NotificationService['dispatchNotification']>().mockResolvedValue({} as never),
    } as unknown as NotificationService

    outboxService = {
      enqueue: jest.fn<OutboxService['enqueue']>().mockResolvedValue({
        task: {} as never,
        deduplicated: false,
      }),
    }

    mailPortRegistry = new CrmMailPortRegistry()
    orderLookupRegistry = new CrmOrderLookupRegistry()

    service = new CrmLifecycleService(
      afterSalesTaskRepo as unknown as Repository<CrmAfterSalesTaskEntity>,
      afterSalesIssueRepo as unknown as Repository<CrmAfterSalesIssueEntity>,
      recRuleRepo as unknown as Repository<CrmRecommendationRuleEntity>,
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      suppressionRepo as unknown as Repository<CrmContactSuppressionEntity>,
      repurchaseRepo as unknown as Repository<CrmRepurchaseAttributionEntity>,
      accountRepo as unknown as Repository<CrmAccountEntity>,
      contactRepo as unknown as Repository<CrmContactEntity>,
      skuRepo as unknown as Repository<PimSkuEntity>,
      productRepo as unknown as Repository<PimProductEntity>,
      siteProductRepo as unknown as Repository<PimSiteProductEntity>,
      dataSource,
      siteScopeService,
      notificationService,
      outboxService as unknown as OutboxService,
      mailPortRegistry,
      orderLookupRegistry,
    )

    dispatchHandler = new CrmRecommendationDispatchHandler(
      recTaskRepo as unknown as Repository<CrmRecommendationTaskEntity>,
      contactRepo as unknown as Repository<CrmContactEntity>,
      txLogRepo as unknown as Repository<CrmActivityLogEntity>,
      service,
      mailPortRegistry,
    )
  })

  it('交付触发创建售后任务在同 (sourceOrderId, batchId, taskType) 下应保持幂等去重', async () => {
    const existingTask = {
      id: 'task-existing',
      sourceOrderId: ORDER_ID,
      fulfillmentBatchId: CRM_WHOLE_ORDER_BATCH_ID,
      taskType: 1,
      status: CRM_AFTER_SALES_TASK_STATUS.PENDING,
    } as CrmAfterSalesTaskEntity

    txAfterSalesTaskRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existingTask)

    const first = await service.createAfterSalesFromDelivery({
      sourceOrderId: ORDER_ID,
      accountId: ACCOUNT_ID,
      siteId: SITE_ID,
      ownerId: USER_ID,
      skuSummary: [{ skuId: SKU_ID, quantity: 100 }],
    })
    expect(first.deduplicated).toBe(false)
    expect(txAfterSalesTaskRepo.save).toHaveBeenCalledTimes(1)

    const second = await service.createAfterSalesFromDelivery({
      sourceOrderId: ORDER_ID,
      accountId: ACCOUNT_ID,
      siteId: SITE_ID,
      ownerId: USER_ID,
      skuSummary: [{ skuId: SKU_ID, quantity: 100 }],
    })
    expect(second.deduplicated).toBe(true)
    expect(second.task.id).toBe('task-existing')
    expect(txAfterSalesTaskRepo.save).toHaveBeenCalledTimes(1)
  })

  it('存在未解决售后问题时关闭售后任务应被 AFTER_SALES_OPEN_ISSUES_BLOCK 门禁阻断', async () => {
    afterSalesTaskRepo.findOne.mockResolvedValue({
      id: 'task-1',
      siteId: SITE_ID,
      ownerId: USER_ID,
    } as CrmAfterSalesTaskEntity)
    afterSalesIssueRepo.count.mockResolvedValue(1)

    await expect(
      service.closeAfterSalesTask('task-1', { feedbackSummary: '已完成' }, USER_ID),
    ).rejects.toMatchObject({
      code: CrmErrorCode.AFTER_SALES_OPEN_ISSUES_BLOCK.code,
    })

    afterSalesIssueRepo.count.mockResolvedValue(0)
    const closed = await service.closeAfterSalesTask('task-1', { feedbackSummary: '确认正常' }, USER_ID)
    expect(closed.status).toBe(CRM_AFTER_SALES_TASK_STATUS.CLOSED)
  })

  it('五重抑制检查应按 1未结售后 -> 2全局退订 -> 3拒绝抑制 -> 4硬退信投诉 -> 5频次上限 依次拦截', async () => {
    // 第 1 重：存在未解决售后问题
    afterSalesIssueRepo.count.mockResolvedValueOnce(1)
    const layer1 = await service.checkRecommendationSuppression({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      email: 'buyer@acme.com',
    })
    expect(layer1).toMatchObject({ suppressed: true, layer: 1 })

    afterSalesIssueRepo.count.mockResolvedValue(0)

    // 第 2 重：全局退订 (reasonType = 1)
    const checkSuppressionMock = jest.fn(() => Promise.resolve(({
      suppressed: true,
      reasonType: 1,
      reason: '退订',
    })))
    mailPortRegistry.register({
      checkSuppression: checkSuppressionMock,
      enqueueOneToOneMail: jest.fn(() => Promise.resolve({ mailMessageId: 'mail-1' })),
    })
    const layer2 = await service.checkRecommendationSuppression({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      email: 'buyer@acme.com',
    })
    expect(layer2).toMatchObject({ suppressed: true, layer: 2 })

    // 第 3 重：明确拒绝/冷静期
    checkSuppressionMock.mockResolvedValue({ suppressed: false, reasonType: 0, reason: '' })
    suppressionRepo.find.mockResolvedValueOnce([
      {
        contactId: CONTACT_ID,
        suppressionType: 1,
        scope: 'ALL',
        expiresAt: null,
        reason: '拒绝推荐同类产品',
      } as CrmContactSuppressionEntity,
    ])
    const layer3 = await service.checkRecommendationSuppression({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      email: 'buyer@acme.com',
    })
    expect(layer3).toMatchObject({ suppressed: true, layer: 3 })

    // 第 4 重：硬退信 / 垃圾投诉 (reasonType = 2)
    suppressionRepo.find.mockResolvedValue([])
    checkSuppressionMock.mockResolvedValueOnce({
      suppressed: true,
      reasonType: 2,
      reason: '硬退信',
    })
    const layer4 = await service.checkRecommendationSuppression({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      email: 'buyer@acme.com',
    })
    expect(layer4).toMatchObject({ suppressed: true, layer: 4 })

    // 第 5 重：14 天频次上限
    checkSuppressionMock.mockResolvedValue({ suppressed: false, reasonType: 0, reason: '' })
    recTaskRepo.count.mockResolvedValueOnce(2)
    const layer5 = await service.checkRecommendationSuppression({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      email: 'buyer@acme.com',
    })
    expect(layer5).toMatchObject({ suppressed: true, layer: 5 })
  })

  it('排队推荐应允许撤销，已发送推荐撤销应抛 RECOMMENDATION_CANCEL_FORBIDDEN；Worker 发信前二次抑制应拦截', async () => {
    recTaskRepo.findOne.mockResolvedValueOnce({
      id: 'rec-queued',
      accountId: ACCOUNT_ID,
      siteId: SITE_ID,
      ownerId: USER_ID,
      status: CRM_RECOMMENDATION_STATUS.QUEUED,
      mailMessageId: null,
    } as CrmRecommendationTaskEntity)

    const cancelled = await service.cancelRecommendation('rec-queued', USER_ID)
    expect(cancelled.status).toBe(CRM_RECOMMENDATION_STATUS.CANCELLED)

    recTaskRepo.findOne.mockResolvedValueOnce({
      id: 'rec-sent',
      accountId: ACCOUNT_ID,
      siteId: SITE_ID,
      ownerId: USER_ID,
      status: CRM_RECOMMENDATION_STATUS.SENT,
      mailMessageId: 'mail-sent-1',
    } as CrmRecommendationTaskEntity)

    await expect(
      service.cancelRecommendation('rec-sent', USER_ID),
    ).rejects.toMatchObject({
      code: CrmErrorCode.RECOMMENDATION_CANCEL_FORBIDDEN.code,
    })

    // 模拟排队后在 Worker 发送前客户新增了未决售后问题 -> 二次检查拦截
    recTaskRepo.findOne.mockResolvedValueOnce({
      id: 'rec-queued-2',
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      siteId: SITE_ID,
      ownerId: USER_ID,
      status: CRM_RECOMMENDATION_STATUS.QUEUED,
    } as CrmRecommendationTaskEntity)
    contactRepo.findOne.mockResolvedValueOnce({
      id: CONTACT_ID,
      primaryEmail: 'buyer@acme.com',
    } as CrmContactEntity)
    afterSalesIssueRepo.count.mockResolvedValueOnce(1)

    const dispatchOutcome = await dispatchHandler.handle({
      id: 'outbox-1',
      payload: { recommendationTaskId: 'rec-queued-2' },
    } as unknown as OutboxTaskEntity)

    expect(dispatchOutcome).toEqual({
      outcome: 'succeeded',
      result: {
        suppressed: true,
        layer: 1,
        reason: '客户尚有未解决的售后问题工单，禁止发送推荐邮件',
      },
    })
    expect(recTaskRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: CRM_RECOMMENDATION_STATUS.SKIPPED_SUPPRESSED }),
    )
  })

  it('发送推荐时应校验推荐 SKU 在售且在目标站点已上架', async () => {
    accountRepo.findOne.mockResolvedValue({
      id: ACCOUNT_ID,
      primarySiteId: SITE_ID,
      ownerId: USER_ID,
    } as CrmAccountEntity)
    contactRepo.findOne.mockResolvedValue({
      id: CONTACT_ID,
      primaryEmail: 'buyer@acme.com',
    } as CrmContactEntity)
    skuRepo.find.mockResolvedValue([
      { id: SKU_ID, productId: PRODUCT_ID, skuCode: 'SKU-1', status: PIM_SKU_STATUS.ACTIVE, unit: 'PCS' } as PimSkuEntity,
    ])
    productRepo.find.mockResolvedValue([
      { id: PRODUCT_ID, nameI18n: { en: 'Pump' }, status: PIM_PRODUCT_STATUS.ACTIVE } as unknown as PimProductEntity,
    ])
    siteProductRepo.find.mockResolvedValue([]) // 未上架到该站

    await expect(
      service.sendRecommendation(
        {
          accountId: ACCOUNT_ID,
          contactId: CONTACT_ID,
          siteId: SITE_ID,
          recommendedSkus: [{ skuId: SKU_ID }],
          reasonText: '配套推荐',
          emailSubject: 'Recommended Spare Parts',
          emailBodyHtml: '<p>Hello</p>',
        },
        USER_ID,
      ),
    ).rejects.toMatchObject({
      code: CrmErrorCode.RECOMMENDATION_PRODUCT_INVALID.code,
    })
  })

  it('复购商机应校验原订单已交付并固化双口径归因且绝不篡改原订单', async () => {
    // 1. 原订单未交付或不存在时阻断
    orderLookupRegistry.register({
      findDeliveredOrder: jest.fn((id: string) =>
        Promise.resolve(id === ORDER_ID
          ? {
              orderId: ORDER_ID,
              siteId: SITE_ID,
              accountId: ACCOUNT_ID,
              contactId: CONTACT_ID,
              ownerId: USER_ID,
              isDelivered: true,
              purchasedSkuIds: [SKU_ID],
            }
          : null),
      ),
      listDeliveredOrdersByAccount: jest.fn(() => Promise.resolve([])),
    })

    await expect(
      service.createRepurchaseOpportunity(
        {
          originOrderId: '00000000-0000-4000-8000-000000000999',
          activeSiteId: SITE_NEW_ID,
          title: '复购单',
        },
        USER_ID,
      ),
    ).rejects.toMatchObject({
      code: CrmErrorCode.REPURCHASE_ORIGIN_ORDER_INVALID.code,
    })

    // 2. 存在推荐历史（非直接点击推荐）-> 口径 2（有推荐历史同期自然复购）
    accountRepo.findOne.mockResolvedValue({
      id: ACCOUNT_ID,
      ownerId: USER_ID,
    } as CrmAccountEntity)
    recTaskRepo.count.mockResolvedValueOnce(1)

    const result = await service.createRepurchaseOpportunity(
      {
        originOrderId: ORDER_ID,
        activeSiteId: SITE_NEW_ID,
        title: '第二独立站补货复购',
      },
      USER_ID,
    )

    expect(result.attribution.originOrderId).toBe(ORDER_ID)
    expect(result.attribution.activeSiteId).toBe(SITE_NEW_ID)
    expect(result.attribution.attributionKind).toBe(
      CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY,
    )
    expect(txOppRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        originOrderId: ORDER_ID,
        originSiteId: SITE_NEW_ID,
      }),
    )
  })
})
