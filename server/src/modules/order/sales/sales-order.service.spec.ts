import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { OrderSalesOrderService } from './sales-order.service'
import { CRM_OPPORTUNITY_STAGE } from '../../crm/crm.constants'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import type { PermissionService } from '../../system/permission.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderBuyerConfirmationEntity } from '../entities/order-buyer-confirmation.entity'
import { OrderChangeRecordEntity } from '../entities/order-change-record.entity'
import { OrderDocumentEntity } from '../entities/order-document.entity'
import { OrderPaymentAllocationEntity } from '../entities/order-payment-allocation.entity'
import { OrderQuoteItemEntity } from '../entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from '../entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import type { OrderFinanceService } from '../finance/finance.service'
import {
  ORDER_CHANGE_APPROVAL_STATUS,
  ORDER_CHANGE_TYPE,
  ORDER_CONFIRMATION_REVIEW_STATUS,
  ORDER_DOC_RELEASE_STATUS,
  ORDER_DOCUMENT_STATUS,
  ORDER_DOCUMENT_TYPE,
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_RECEIVABLE_STATUS,
  ORDER_RELEASE_GATE_MODE,
} from '../order.constants'
import type {
  ConvertQuoteToOrderDto,
} from './dto/sales-order.dto'

const USER_ID = '00000000-0000-4000-8000-000000000011'
const SITE_ID = '00000000-0000-4000-8000-000000000201'
const OPP_ID = '00000000-0000-4000-8000-000000000401'
const QUOTE_ID = '00000000-0000-4000-8000-000000000801'
const ORDER_ID = '00000000-0000-4000-8000-000000000811'
const EXISTING_ORDER_ID = '00000000-0000-4000-8000-000000000812'
const CONFIRMATION_ID = '00000000-0000-4000-8000-000000000813'

function buildQuote(overrides: Partial<OrderQuoteEntity> = {}): OrderQuoteEntity {
  const quote = new OrderQuoteEntity()
  quote.id = QUOTE_ID
  quote.quoteGroupNo = 'QT-20261211-AAAAAA'
  quote.versionNo = 1
  quote.opportunityId = OPP_ID
  quote.siteId = SITE_ID
  quote.accountId = '00000000-0000-4000-8000-000000000601'
  quote.ownerId = USER_ID
  quote.incoterm = 'FOB'
  quote.namedPlace = 'Shanghai'
  quote.paymentTerms = 'T/T 30/70'
  quote.leadTimeDays = 30
  quote.validUntil = new Date(Date.now() + 30 * 24 * 3600 * 1000)
  quote.currency = 'USD'
  quote.freightAmount = '0.00'
  quote.sampleFee = '0.00'
  quote.totalAmount = '11000.00'
  quote.estimatedMarginRate = null
  quote.status = 3
  quote.pdfStorageKey = null
  quote.pdfSha256 = null
  quote.mailMessageId = null
  quote.sentAt = new Date()
  quote.frozenAt = new Date()
  quote.createTime = new Date()
  quote.updateTime = new Date()
  return Object.assign(quote, overrides)
}

function buildOrder(overrides: Partial<OrderSalesOrderEntity> = {}): OrderSalesOrderEntity {
  const order = new OrderSalesOrderEntity()
  order.id = ORDER_ID
  order.orderNo = 'SO-20261211-AAAAAA'
  order.sourceQuoteId = QUOTE_ID
  order.siteId = SITE_ID
  order.opportunityId = OPP_ID
  order.accountId = '00000000-0000-4000-8000-000000000601'
  order.contactId = null
  order.ownerId = USER_ID
  order.merchandiserId = null
  order.financeId = null
  order.currency = 'USD'
  order.baseCurrency = 'USD'
  order.fxRate = '1.000000'
  order.rateDirection = '1 USD = 1.000000 USD'
  order.fxLockedAt = new Date()
  order.totalAmount = '11000.00'
  order.totalBaseAmount = '11000.00'
  order.paidAmount = '11000.00'
  order.refundedAmount = '0.00'
  order.releaseGateMode = ORDER_RELEASE_GATE_MODE.NONE
  order.fulfillmentStatus = ORDER_FULFILLMENT_STATUS.DELIVERED
  order.paymentStatus = ORDER_PAYMENT_STATUS.SETTLED
  order.documentStatus = ORDER_DOCUMENT_STATUS.RELEASED
  order.orderStatus = ORDER_MAIN_STATUS.IN_PROGRESS
  order.closedAt = null
  order.createTime = new Date()
  order.updateTime = new Date()
  return Object.assign(order, overrides)
}

function buildOrderItems(): OrderSalesOrderItemEntity[] {
  return [
    Object.assign(new OrderSalesOrderItemEntity(), {
      id: '00000000-0000-4000-8000-000000000821',
      orderId: ORDER_ID,
      isCustom: false,
      skuId: 'sku-a',
      itemName: '标准品 A',
      unit: 'PCS',
      orderedQty: '1000.0000',
      deliveredQty: '1000.0000',
    }),
    Object.assign(new OrderSalesOrderItemEntity(), {
      id: '00000000-0000-4000-8000-000000000822',
      orderId: ORDER_ID,
      isCustom: false,
      skuId: 'sku-b',
      itemName: '标准品 B',
      unit: 'PCS',
      orderedQty: '500.0000',
      deliveredQty: '500.0000',
    }),
  ]
}

type Harness = ReturnType<typeof buildHarness>

function buildHarness(order: OrderSalesOrderEntity = buildOrder()) {
  const currentOrder = order

  const orderRepo = {
    update: jest.fn((_where: unknown, changes: Partial<OrderSalesOrderEntity>) => {
      Object.assign(currentOrder, changes)
      return Promise.resolve({ affected: 1 })
    }),
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>()
      .mockImplementation((criteria?: { where?: { sourceQuoteId?: string } }) => {
        if (criteria?.where?.sourceQuoteId) {
          return Promise.resolve(null)
        }
        return Promise.resolve(currentOrder)
      }),
    find: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity[]>>().mockResolvedValue([]),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
    createQueryBuilder: jest.fn(),
  }
  const itemRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderItemEntity[]>>()
      .mockImplementation(() => Promise.resolve(buildOrderItems())),
    save: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]),
  }
  const quoteRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderQuoteEntity | null>>()
      .mockResolvedValue(buildQuote()),
    find: jest.fn<(...args: unknown[]) => Promise<OrderQuoteEntity[]>>().mockResolvedValue([]),
  }
  const quoteItemRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderQuoteItemEntity[]>>().mockResolvedValue([
      Object.assign(new OrderQuoteItemEntity(), {
        id: 'quote-item-a',
        quoteId: QUOTE_ID,
        lineNo: 1,
        isCustom: false,
        skuId: 'sku-a',
        skuCodeSnapshot: 'SKU-A',
        itemName: '标准品 A',
        specSnapshot: { color: 'red' },
        unit: 'PCS',
        quantity: '1000.0000',
        unitPrice: '8.0000',
        lineAmount: '8000.00',
      }),
    ]),
  }
  const confirmationRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderBuyerConfirmationEntity | null>>()
      .mockResolvedValue(null),
  }
  const documentRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderDocumentEntity[]>>().mockResolvedValue([
      Object.assign(new OrderDocumentEntity(), {
        id: 'doc-1',
        orderId: ORDER_ID,
        docType: ORDER_DOCUMENT_TYPE.PI,
        releaseStatus: ORDER_DOC_RELEASE_STATUS.RELEASED,
      }),
      Object.assign(new OrderDocumentEntity(), {
        id: 'doc-2',
        orderId: ORDER_ID,
        docType: ORDER_DOCUMENT_TYPE.CI,
        releaseStatus: ORDER_DOC_RELEASE_STATUS.RELEASED,
      }),
    ]),
  }
  const planRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderReceivablePlanEntity[]>>().mockResolvedValue([]),
  }
  const allocationRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderPaymentAllocationEntity[]>>().mockResolvedValue([]),
  }
  const changeRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderChangeRecordEntity[]>>().mockResolvedValue([]),
    count: jest.fn<(...args: unknown[]) => Promise<number>>().mockResolvedValue(0),
  }
  const oppRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<CrmOpportunityEntity | null>>()
      .mockResolvedValue(Object.assign(new CrmOpportunityEntity(), { id: OPP_ID, originSiteId: SITE_ID, stage: CRM_OPPORTUNITY_STAGE.NEGOTIATING })),
    save: jest.fn((entity: CrmOpportunityEntity) => Promise.resolve(entity)),
  }

  const txOrderRepo = {
    update: orderRepo.update,
    createQueryBuilder: jest.fn().mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn<() => Promise<{ identifiers: unknown[] }>>()
        .mockResolvedValue({ identifiers: [{ id: ORDER_ID }] }),
    }),
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>()
      .mockImplementation((opts?: { lock?: unknown }) => Promise.resolve(opts?.lock ? currentOrder : insertedOrder)),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
  }
  const txItemRepo = {
    find: itemRepo.find,
    save: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]),
    create: jest.fn((data: Partial<OrderSalesOrderItemEntity>) => Object.assign(new OrderSalesOrderItemEntity(), data)),
  }
  const txOppRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<CrmOpportunityEntity | null>>()
      .mockImplementation(() => oppRepo.findOne({})),
    save: jest.fn((entity: CrmOpportunityEntity) => Promise.resolve(entity)),
  }

  let insertedOrder: OrderSalesOrderEntity | null = null

  const repoMap = new Map<unknown, unknown>([
    [OrderSalesOrderEntity, txOrderRepo],
    [OrderChangeRecordEntity, changeRepo],
    [OrderDocumentEntity, documentRepo],
    [OrderQuoteEntity, quoteRepo],
    [OrderQuoteItemEntity, quoteItemRepo],
    [OrderBuyerConfirmationEntity, confirmationRepo],
    [OrderSalesOrderItemEntity, txItemRepo],
    [CrmOpportunityEntity, txOppRepo],
  ])
  const txManager = {
    getRepository: (entity: unknown) => {
      const repo = repoMap.get(entity)
      if (!repo) {
        throw new Error('未预期的实体仓储请求')
      }
      return repo
    },
  } as unknown as EntityManager
  const dataSource = {
    transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
    getRepository: (entity: unknown) => {
      const repo = repoMap.get(entity)
      if (!repo) {
        throw new Error('未预期的实体仓储请求')
      }
      return repo
    },
  } as unknown as DataSource

  const siteScopeService = {
    assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
    getScopeContext: jest.fn<SiteScopeService['getScopeContext']>().mockResolvedValue({
      userId: USER_ID,
      hasValidScope: true,
      isAllScope: true,
      allowedSiteIds: 'ALL',
      teamUserIds: 'ALL',
      effectiveScope: 0,
      hasExplicitSiteRestriction: false,
    }),
  }
  const financeService = {
    summarize: jest.fn<OrderFinanceService['summarize']>().mockResolvedValue({
      baseCurrency: 'USD',
      estimatedCostBaseAmount: 3000,
      confirmedCostBaseAmount: 2000,
      totalCostBaseAmount: 5000,
      grossProfitBaseAmount: 6000,
      grossMarginRate: 0.5455,
      costCompletenessRate: 0.6667,
      items: [],
    }),
    loadBatches: jest.fn<OrderFinanceService['loadBatches']>().mockResolvedValue([]),
    loadReceipts: jest.fn<OrderFinanceService['loadReceipts']>().mockResolvedValue([]),
    toPlanVo: jest.fn<OrderFinanceService['toPlanVo']>(),
  } as unknown as OrderFinanceService

  const service = new OrderSalesOrderService(
    orderRepo as unknown as Repository<OrderSalesOrderEntity>,
    itemRepo as unknown as Repository<OrderSalesOrderItemEntity>,
    quoteRepo as unknown as Repository<OrderQuoteEntity>,
    { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
    documentRepo as unknown as Repository<OrderDocumentEntity>,
    planRepo as unknown as Repository<OrderReceivablePlanEntity>,
    allocationRepo as unknown as Repository<OrderPaymentAllocationEntity>,
    changeRepo as unknown as Repository<OrderChangeRecordEntity>,
    oppRepo as unknown as Repository<CrmOpportunityEntity>,
    dataSource,
    siteScopeService as unknown as SiteScopeService,
    { loadMaps: jest.fn<() => Promise<unknown>>().mockResolvedValue({
      siteNames: new Map([[SITE_ID, '演示站']]),
      companyNames: new Map(),
      contactNames: new Map(),
      oppNos: new Map([[OPP_ID, 'OPP-1']]),
      userNames: new Map([[USER_ID, '销售甲']]),
    }) } as never,
    financeService,
    { getUserPermissionCodes: jest.fn<PermissionService['getUserPermissionCodes']>().mockResolvedValue([]) } as unknown as PermissionService,
  )

  return {
    service,
    currentOrder,
    orderRepo,
    itemRepo,
    quoteRepo,
    quoteItemRepo,
    confirmationRepo,
    documentRepo,
    planRepo,
    changeRepo,
    oppRepo,
    txOrderRepo,
    txItemRepo,
    txOppRepo,
    dataSource,
    financeService,
    setPermissionCodes(codes: string[]) {
      const permissionService = {
        getUserPermissionCodes: jest.fn<PermissionService['getUserPermissionCodes']>().mockResolvedValue(codes),
      }
      const rebuilt = new OrderSalesOrderService(
        orderRepo as unknown as Repository<OrderSalesOrderEntity>,
        itemRepo as unknown as Repository<OrderSalesOrderItemEntity>,
        quoteRepo as unknown as Repository<OrderQuoteEntity>,
        { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
        documentRepo as unknown as Repository<OrderDocumentEntity>,
        planRepo as unknown as Repository<OrderReceivablePlanEntity>,
        allocationRepo as unknown as Repository<OrderPaymentAllocationEntity>,
        changeRepo as unknown as Repository<OrderChangeRecordEntity>,
        oppRepo as unknown as Repository<CrmOpportunityEntity>,
        dataSource,
        siteScopeService as unknown as SiteScopeService,
        { loadMaps: jest.fn<() => Promise<unknown>>().mockResolvedValue({
          siteNames: new Map(),
          companyNames: new Map(),
          contactNames: new Map(),
          oppNos: new Map(),
          userNames: new Map(),
        }) } as never,
        financeService,
        permissionService as unknown as PermissionService,
      )
      return rebuilt
    },
    setInsertResult(inserted: boolean) {
      txOrderRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        orIgnore: jest.fn().mockReturnThis(),
        execute: jest.fn<() => Promise<{ identifiers: unknown[] }>>()
          .mockResolvedValue({ identifiers: inserted ? [{ id: ORDER_ID }] : [] }),
      })
    },
    setInsertedOrder(entity: OrderSalesOrderEntity | null) {
      txOrderRepo.findOne.mockResolvedValueOnce(null)
      insertedOrder = entity
    },
  }
}

function buildConvertDto(overrides: Partial<ConvertQuoteToOrderDto> = {}): ConvertQuoteToOrderDto {
  return {
    sourceQuoteId: QUOTE_ID,
    merchandiserId: '00000000-0000-4000-8000-000000000012',
    releaseGateMode: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT,
    ...overrides,
  }
}

describe('OrderSalesOrderService 报价幂等转单', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('有效报价无确认或确认缺凭证不能直接转单', async () => {
    for (const latest of [null, Object.assign(new OrderBuyerConfirmationEntity(), { reviewStatus: 0 })]) {
      h.confirmationRepo.findOne.mockResolvedValue(latest)
      await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
        code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.code,
      })
    }
    expect(h.txItemRepo.save).not.toHaveBeenCalled()
    expect(h.txOppRepo.save).not.toHaveBeenCalled()
  })

  it('过期前登记的普通确认不能代替主管复核', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ validUntil: new Date(0) }))
    h.confirmationRepo.findOne.mockResolvedValue(Object.assign(new OrderBuyerConfirmationEntity(), {
      reviewStatus: 0, evidenceType: 1, mailMessageId: 'mail-id',
    }))
    await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED.code,
    })
  })

  it('正常转单：冻结成交行快照、锁定 1:1 汇率并把商机推进为成交', async () => {
    h.confirmationRepo.findOne.mockResolvedValue(Object.assign(new OrderBuyerConfirmationEntity(), {
      quoteId: QUOTE_ID, evidenceType: 1, mailMessageId: 'mail-id', reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PASSED,
    }))
    h.setInsertResult(true)
    h.setInsertedOrder(buildOrder())

    const result = await h.service.convertFromQuote(buildConvertDto(), USER_ID)

    expect(result.idempotentReused).toBeFalsy()
    expect(result.orderNo).toBe('SO-20261211-AAAAAA')

    const savedItems = h.txItemRepo.save.mock.calls[0]?.[0] as OrderSalesOrderItemEntity[]
    expect(savedItems[0]?.quoteItemId).toBe('quote-item-a')
    expect(savedItems[0]?.orderedQty).toBe('1000.0000')
    expect(savedItems[0]?.skuCodeSnapshot).toBe('SKU-A')

    const qb = h.txOrderRepo.createQueryBuilder() as { values: jest.Mock }
    const insertValues = qb.values.mock.calls[0]?.[0] as OrderSalesOrderEntity | undefined
    expect(insertValues?.baseCurrency).toBe('USD')
    expect(insertValues?.fxRate).toBe('1.000000')
    expect(insertValues?.releaseGateMode).toBe(ORDER_RELEASE_GATE_MODE.FULL_PAYMENT)

    expect(h.txOppRepo.save).toHaveBeenCalledWith(expect.objectContaining({ stage: CRM_OPPORTUNITY_STAGE.WON }))
  })

  it('外币报价转单未锁汇时拒绝，要求显式锁定下单汇率', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ currency: 'EUR' }))
    h.confirmationRepo.findOne.mockResolvedValue(Object.assign(new OrderBuyerConfirmationEntity(), {
      quoteId: QUOTE_ID, evidenceType: 1, mailMessageId: 'mail-id', reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PASSED,
    }))

    await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.FX_RATE_REQUIRED.code,
    })
    const rejectedQb = h.txOrderRepo.createQueryBuilder() as { values: jest.Mock }
    expect(rejectedQb.values).not.toHaveBeenCalled()
  })

  it('外币报价转单锁汇后按汇率折算本位币金额并记录方向与依据', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ currency: 'EUR', totalAmount: '10000.00' }))
    h.confirmationRepo.findOne.mockResolvedValue(Object.assign(new OrderBuyerConfirmationEntity(), {
      quoteId: QUOTE_ID, evidenceType: 1, mailMessageId: 'mail-id', reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PASSED,
    }))
    h.setInsertResult(true)
    h.setInsertedOrder(buildOrder({ currency: 'EUR', baseCurrency: 'USD', fxRate: '0.920000' }))

    await h.service.convertFromQuote(buildConvertDto({
      baseCurrency: 'USD',
      fxRate: 0.92,
      rateBasisNote: '2026-12-13 中行中间价',
    }), USER_ID)

    const qb = h.txOrderRepo.createQueryBuilder() as { values: jest.Mock }
    const insertValues = qb.values.mock.calls[0]?.[0] as OrderSalesOrderEntity | undefined
    expect(insertValues?.baseCurrency).toBe('USD')
    expect(insertValues?.fxRate).toBe('0.920000')
    expect(insertValues?.rateDirection).toBe('1 EUR = 0.920000 USD')
    expect(insertValues?.fxLockedAt).toBeInstanceOf(Date)
    expect(insertValues?.totalBaseAmount).toBe('9200.00')
  })

  it('同一报价重复转单直接复用既有订单并标记幂等复用', async () => {
    h.txOrderRepo.findOne.mockResolvedValueOnce(buildOrder({ id: EXISTING_ORDER_ID, orderNo: 'SO-20261211-EXIST' }))
    const result = await h.service.convertFromQuote(buildConvertDto(), USER_ID)

    expect(result.idempotentReused).toBe(true)
    expect(result.orderNo).toBe('SO-20261211-EXIST')
    expect(h.txItemRepo.save).not.toHaveBeenCalled()
  })

  it('草稿 / 待发送等未发出报价不可转单', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: 0 }))

    await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_STATUS_INVALID.code,
    })
  })

  it('已替代版本无复核放行的买家确认时阻断转单', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: 4 }))

    await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED.code,
    })
  })

  it('已替代版本经主管复核放行后允许转单', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: 4 }))
    h.confirmationRepo.findOne.mockResolvedValue(
      Object.assign(new OrderBuyerConfirmationEntity(), {
        id: CONFIRMATION_ID,
        evidenceType: 2,
        evidenceStorageKey: `private/order/confirmations/${SITE_ID}/${QUOTE_ID}/pi.pdf`,
        quoteId: QUOTE_ID,
        reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED,
      }),
    )
    h.setInsertResult(true)
    h.setInsertedOrder(buildOrder())

    const result = await h.service.convertFromQuote(buildConvertDto(), USER_ID)

    expect(result.idempotentReused).toBeFalsy()
  })

  it('已正式发出但超有效期的报价须主管复核后方可转单', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ validUntil: new Date(Date.now() - 1000) }))

    await expect(h.service.convertFromQuote(buildConvertDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED.code,
    })
  })
})

describe('OrderSalesOrderService 关单检查与执行', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('四项前置条件全部满足时 canClose 为真', async () => {
    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)

    expect(check.canClose).toBe(true)
    expect(check.checks).toHaveLength(4)
    expect(check.checks.every(item => item.passed)).toBe(true)
  })

  it('履约未完成且无已核准差异时履约检查不通过并给出阻塞原因', async () => {
    h.itemRepo.find.mockResolvedValue([
      Object.assign(buildOrderItems()[0], { deliveredQty: '600.0000' }),
      buildOrderItems()[1],
    ])

    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)

    const fulfillment = check.checks.find(item => item.key === 'fulfillment')
    expect(fulfillment?.passed).toBe(false)
    expect(fulfillment?.blockingReason).toContain('未交付')
    expect(check.canClose).toBe(false)
  })

  it('未指明交付差额的改单不能豁免履约', async () => {
    h.itemRepo.find.mockResolvedValue([
      Object.assign(buildOrderItems()[0], { deliveredQty: '600.0000' }),
      buildOrderItems()[1],
    ])
    h.changeRepo.find.mockResolvedValue([
      Object.assign(new OrderChangeRecordEntity(), {
        changeType: ORDER_CHANGE_TYPE.AMOUNT_QTY,
        approvalStatus: ORDER_CHANGE_APPROVAL_STATUS.APPROVED,
      }),
    ])

    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)
    expect(check.checks.find(item => item.key === 'fulfillment')?.passed).toBe(false)
  })

  it('交付差额核准绑定具体订单行、订购数量与当前缺口', async () => {
    const item = Object.assign(buildOrderItems()[0], { deliveredQty: '600.0000' })
    h.itemRepo.find.mockResolvedValue([item])
    const snapshot = { orderItemId: item.id, orderedQty: Number(item.orderedQty), missingQty: Number(item.orderedQty) - 600 }
    h.changeRepo.find.mockResolvedValue([Object.assign(new OrderChangeRecordEntity(), {
      approvedBy: USER_ID, diffSnapshot: { deliveryShortfalls: [snapshot] },
    })])
    expect((await h.service.getCloseCheck(ORDER_ID, USER_ID)).canClose).toBe(true)
    snapshot.missingQty -= 1
    expect((await h.service.getCloseCheck(ORDER_ID, USER_ID)).canClose).toBe(false)
  })

  it('定金计划结清仍欠 900，已批减免只按指定币种和上限抵扣一次', async () => {
    h.currentOrder.totalBaseAmount = '1000.00'
    h.currentOrder.paidAmount = '100.00'
    h.planRepo.find.mockResolvedValue([Object.assign(new OrderReceivablePlanEntity(), { status: ORDER_RECEIVABLE_STATUS.SETTLED })])
    const payment = async () => (await h.service.getCloseCheck(ORDER_ID, USER_ID)).checks.find(item => item.key === 'payment')
    expect((await payment())?.blockingReason).toContain('900.00')
    const waiver = Object.assign(new OrderChangeRecordEntity(), {
      approvedBy: USER_ID, diffSnapshot: { baseCurrency: 'USD', totalBaseAmount: 1000, waivedBaseAmount: 500 },
    })
    h.changeRepo.find.mockResolvedValue([waiver, waiver])
    expect((await payment())?.blockingReason).toContain('400.00')
    h.currentOrder.paidAmount = '500.00'
    expect((await payment())?.passed).toBe(true)
  })

  it('历史计划已结清但退款导致净实收不足，补收前拒绝关单', async () => {
    h.currentOrder.refundedAmount = '2000.00'
    h.planRepo.find.mockResolvedValue([Object.assign(new OrderReceivablePlanEntity(), { status: ORDER_RECEIVABLE_STATUS.SETTLED })])
    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)
    expect(check.checks.find(item => item.key === 'payment')?.blockingReason).toContain('2000.00')
    await expect(h.service.close(ORDER_ID, {}, USER_ID)).rejects.toMatchObject({ code: OrderErrorCode.ORDER_CLOSE_CHECK_FAILED.code })
    expect(h.orderRepo.update).not.toHaveBeenCalled()
    h.currentOrder.paidAmount = '13000.00'
    expect((await h.service.getCloseCheck(ORDER_ID, USER_ID)).canClose).toBe(true)
  })

  it('关单写入前余额已变更，拒绝使用旧检查结果', async () => {
    h.orderRepo.update.mockResolvedValue({ affected: 0 })
    await expect(h.service.close(ORDER_ID, {}, USER_ID)).rejects.toMatchObject({ code: OrderErrorCode.ORDER_CLOSE_CHECK_FAILED.code })
    expect(h.orderRepo.update).toHaveBeenCalledWith(expect.objectContaining({ paidAmount: '11000.00', refundedAmount: '0.00' }), expect.anything())
  })

  it('应收未结清时收款检查不通过并携带缺口金额', async () => {
    h.currentOrder.paidAmount = '3000.00'
    h.planRepo.find.mockResolvedValue([
      Object.assign(new OrderReceivablePlanEntity(), {
        status: ORDER_RECEIVABLE_STATUS.PARTIAL,
        expectedAmount: '11000.00',
        allocatedAmount: '3000.00',
      }),
    ])

    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)

    const payment = check.checks.find(item => item.key === 'payment')
    expect(payment?.passed).toBe(false)
    expect(payment?.blockingReason).toContain('缺口')
  })

  it('尚有单证未放单时单证检查不通过', async () => {
    h.documentRepo.find.mockResolvedValue([
      Object.assign(new OrderDocumentEntity(), { docType: ORDER_DOCUMENT_TYPE.PI, releaseStatus: ORDER_DOC_RELEASE_STATUS.READY_TO_RELEASE }),
      Object.assign(new OrderDocumentEntity(), { docType: ORDER_DOCUMENT_TYPE.CI, releaseStatus: ORDER_DOC_RELEASE_STATUS.RELEASED }),
    ])

    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)

    const documents = check.checks.find(item => item.key === 'documents')
    expect(documents?.passed).toBe(false)
  })

  it('存在待批改单时变更检查不通过，关单被拒绝且携带逐项清单', async () => {
    h.changeRepo.count.mockResolvedValue(1)

    const check = await h.service.getCloseCheck(ORDER_ID, USER_ID)
    expect(check.canClose).toBe(false)

    await expect(h.service.close(ORDER_ID, {}, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.ORDER_CLOSE_CHECK_FAILED.code,
    })
  })

  it('全部条件满足执行关单：订单置为已结案并记录关单时间', async () => {
    await h.service.close(ORDER_ID, { remark: '客户确认收货' }, USER_ID)

    expect(h.currentOrder.orderStatus).toBe(ORDER_MAIN_STATUS.CLOSED)
    expect(h.currentOrder.closedAt).toBeInstanceOf(Date)
  })

  it('已结案订单不允许重复关单', async () => {
    h.currentOrder.orderStatus = ORDER_MAIN_STATUS.CLOSED

    await expect(h.service.close(ORDER_ID, {}, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.ORDER_STATUS_INVALID.code,
    })
  })
})

describe('OrderSalesOrderService 成本字段权限隔离', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('无 order:cost:query 权限时详情剔除成本明细且毛利字段为 null', async () => {
    const noCostService = h.setPermissionCodes([])

    const vo = await noCostService.getDetail(ORDER_ID, USER_ID)

    expect(vo.costItems).toBeUndefined()
    expect(vo.estimatedCostBaseAmount ?? null).toBeNull()
    expect(vo.grossProfitBaseAmount ?? null).toBeNull()
    expect(vo.grossMarginRate ?? null).toBeNull()
    expect(vo.costCompletenessRate ?? null).toBeNull()
    expect(h.financeService.summarize).not.toHaveBeenCalled() // eslint-disable-line @typescript-eslint/unbound-method
  })

  it('持有 order:cost:query 权限时详情返回成本汇总与毛利', async () => {
    const costService = h.setPermissionCodes(['order:cost:query'])

    const vo = await costService.getDetail(ORDER_ID, USER_ID)

    expect(vo.costItems).toEqual([])
    expect(vo.estimatedCostBaseAmount).toBe(3000)
    expect(vo.confirmedCostBaseAmount).toBe(2000)
    expect(vo.grossProfitBaseAmount).toBe(6000)
    expect(vo.grossMarginRate).toBe(0.5455)
    expect(vo.costCompletenessRate).toBe(0.6667)
  })
})
