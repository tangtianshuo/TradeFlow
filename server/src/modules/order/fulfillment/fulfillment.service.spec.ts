import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { OrderFulfillmentService } from './fulfillment.service'
import { OutboxService } from '../../../worker/outbox.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderDocumentEntity } from '../entities/order-document.entity'
import { OrderFulfillmentBatchEntity } from '../entities/order-fulfillment-batch.entity'
import { OrderFulfillmentItemEntity } from '../entities/order-fulfillment-item.entity'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from '../entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import {
  ORDER_BATCH_STATUS,
  ORDER_DOC_RELEASE_STATUS,
  ORDER_DOCUMENT_STATUS,
  ORDER_DOCUMENT_TYPE,
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_RECEIVABLE_STATUS,
  ORDER_RELEASE_GATE_MODE,
} from '../order.constants'
import type { OrderSalesOrderService } from '../sales/sales-order.service'
import type {
  FulfillmentBatchCreateDto,
  FulfillmentBatchUpdateDto,
} from './dto/fulfillment.dto'

const USER_ID = '00000000-0000-4000-8000-000000000011'
const MERCH_ID = '00000000-0000-4000-8000-000000000012'
const SITE_ID = '00000000-0000-4000-8000-000000000201'
const OPP_ID = '00000000-0000-4000-8000-000000000401'
const ORDER_ID = '00000000-0000-4000-8000-000000000811'
const ITEM_A_ID = '00000000-0000-4000-8000-000000000821'
const ITEM_B_ID = '00000000-0000-4000-8000-000000000822'
const BATCH_ID = '00000000-0000-4000-8000-000000000831'
const DOC_ID = '00000000-0000-4000-8000-000000000841'
const PLAN_ID = '00000000-0000-4000-8000-000000000851'

function buildOrder(overrides: Partial<OrderSalesOrderEntity> = {}): OrderSalesOrderEntity {
  const order = new OrderSalesOrderEntity()
  order.id = ORDER_ID
  order.orderNo = 'SO-20261211-AAAAAA'
  order.sourceQuoteId = '00000000-0000-4000-8000-000000000801'
  order.siteId = SITE_ID
  order.opportunityId = OPP_ID
  order.accountId = '00000000-0000-4000-8000-000000000601'
  order.contactId = null
  order.ownerId = USER_ID
  order.merchandiserId = MERCH_ID
  order.financeId = null
  order.currency = 'USD'
  order.baseCurrency = 'USD'
  order.fxRate = '1.000000'
  order.rateDirection = '1 USD = 1.000000 USD'
  order.fxLockedAt = new Date()
  order.totalAmount = '11000.00'
  order.totalBaseAmount = '11000.00'
  order.paidAmount = '0.00'
  order.refundedAmount = '0.00'
  order.releaseGateMode = ORDER_RELEASE_GATE_MODE.NONE
  order.fulfillmentStatus = ORDER_FULFILLMENT_STATUS.PENDING
  order.paymentStatus = 0
  order.documentStatus = ORDER_DOCUMENT_STATUS.PENDING_DOCS
  order.orderStatus = ORDER_MAIN_STATUS.IN_PROGRESS
  order.closedAt = null
  order.createTime = new Date()
  order.updateTime = new Date()
  return Object.assign(order, overrides)
}

function buildOrderItem(id: string, orderedQty: number, deliveredQty = 0): OrderSalesOrderItemEntity {
  const item = new OrderSalesOrderItemEntity()
  item.id = id
  item.orderId = ORDER_ID
  item.quoteItemId = `quote-item-${id}`
  item.isCustom = false
  item.skuId = `sku-${id}`
  item.skuVersionId = null
  item.skuCodeSnapshot = `SKU-${id.slice(-3)}`
  item.itemName = `标准品 ${id.slice(-3)}`
  item.specSnapshot = { color: 'red' }
  item.unit = 'PCS'
  item.orderedQty = orderedQty.toFixed(4)
  item.deliveredQty = deliveredQty.toFixed(4)
  item.unitPrice = '10.0000'
  item.lineAmount = (orderedQty * 10).toFixed(2)
  return item
}

function buildBatch(overrides: Partial<OrderFulfillmentBatchEntity> = {}): OrderFulfillmentBatchEntity {
  const batch = new OrderFulfillmentBatchEntity()
  batch.id = BATCH_ID
  batch.orderId = ORDER_ID
  batch.batchNo = 1
  batch.plannedShipDate = null
  batch.actualShipDate = null
  batch.deliveredAt = null
  batch.carrierName = null
  batch.trackingNo = null
  batch.status = ORDER_BATCH_STATUS.PREPARING
  batch.deliveryProofKey = null
  batch.delayReason = null
  batch.createTime = new Date()
  return Object.assign(batch, overrides)
}

type Harness = ReturnType<typeof buildHarness>

function buildHarness(order: OrderSalesOrderEntity = buildOrder()) {
  const orderRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>().mockResolvedValue(order),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
  }
  const itemRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderItemEntity[]>>().mockResolvedValue([
      buildOrderItem(ITEM_A_ID, 1000),
      buildOrderItem(ITEM_B_ID, 500),
    ]),
  }
  const batchRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderFulfillmentBatchEntity | null>>().mockImplementation(() => Promise.resolve(lastSavedBatch ?? null)),
    find: jest.fn<(...args: unknown[]) => Promise<OrderFulfillmentBatchEntity[]>>().mockImplementation(() =>
      Promise.resolve(lastSavedBatch ? [lastSavedBatch] : [])),
    save: jest.fn((entity: OrderFulfillmentBatchEntity) => {
      lastSavedBatch = Object.assign(entity, { id: BATCH_ID })
      return Promise.resolve(lastSavedBatch)
    }),
    createQueryBuilder: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawOne: jest.fn<(...args: unknown[]) => Promise<{ max: number | null }>>().mockResolvedValue({ max: null }),
    }),
  }
  const batchItemRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderFulfillmentItemEntity[]>>()
      .mockImplementation((where?: { batchId?: string }) =>
        Promise.resolve(storedBatchItems.filter(row => !where?.batchId || row.batchId === (where).batchId))),
    save: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]),
    delete: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(undefined),
  }
  const documentRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderDocumentEntity[]>>().mockResolvedValue([]),
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderDocumentEntity | null>>().mockResolvedValue(null),
    save: jest.fn((entity: OrderDocumentEntity) => Promise.resolve(Object.assign(entity, { id: DOC_ID }))),
  }
  const planRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderReceivablePlanEntity[]>>().mockResolvedValue([]),
  }
  let lastSavedBatch: OrderFulfillmentBatchEntity | null = null
  const storedBatchItems: OrderFulfillmentItemEntity[] = []
  const outboxService = {
    enqueue: jest.fn<OutboxService['enqueue']>().mockResolvedValue({
      task: {} as never,
      deduplicated: false,
    }),
  }
  const salesOrderService = {
    refreshFulfillmentProjection: jest.fn<OrderSalesOrderService['refreshFulfillmentProjection']>()
      .mockImplementation(async (_manager: EntityManager, orderId: string) => {
        // 与真实投影同口径：交付数量写回订单行并推进履约状态
        const items = await itemRepo.find({ where: { orderId } })
        const rows = await batchItemRepo.find({ where: {} })
        for (const item of items) {
          const shipped = rows.filter(row => row.orderItemId === item.id)
          const total = shipped.reduce((sum, row) => sum + Number(row.shippedQty), 0)
          item.deliveredQty = total.toFixed(4)
        }
        const anyDelivered = items.some(item => Number(item.deliveredQty) > 0)
        const allDelivered = items.every(item => Number(item.deliveredQty) >= Number(item.orderedQty))
        order.fulfillmentStatus = allDelivered
          ? ORDER_FULFILLMENT_STATUS.DELIVERED
          : anyDelivered
            ? ORDER_FULFILLMENT_STATUS.PARTIAL
            : ORDER_FULFILLMENT_STATUS.PENDING
      }),
  } as unknown as OrderSalesOrderService

  const txOrderRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>().mockImplementation(async () => orderRepo.findOne({})),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
  }
  const txItemRepo = { find: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderItemEntity[]>>().mockImplementation(() => itemRepo.find({})), save: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]) }
  const txBatchRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderFulfillmentBatchEntity[]>>().mockImplementation(() => batchRepo.find({})),
    save: jest.fn((entity: OrderFulfillmentBatchEntity) => {
      lastSavedBatch = Object.assign(entity, { id: BATCH_ID })
      return Promise.resolve(lastSavedBatch)
    }),
    create: jest.fn((data: Partial<OrderFulfillmentBatchEntity>) => Object.assign(new OrderFulfillmentBatchEntity(), data)),
  }
  const txBatchItemRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderFulfillmentItemEntity[]>>().mockImplementation(() => batchItemRepo.find({})),
    save: jest.fn((data: unknown) => {
      const rows = (Array.isArray(data) ? data : [data]) as OrderFulfillmentItemEntity[]
      for (const row of rows) {
        storedBatchItems.push(row instanceof OrderFulfillmentItemEntity
          ? row
          : Object.assign(new OrderFulfillmentItemEntity(), row))
      }
      return Promise.resolve(rows)
    }),
    create: jest.fn((data: Partial<OrderFulfillmentItemEntity>) => Object.assign(new OrderFulfillmentItemEntity(), data)),
    delete: jest.fn<() => Promise<unknown>>().mockImplementation(() => {
      storedBatchItems.length = 0
      return Promise.resolve(undefined)
    }),
  }
  const txDocumentRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderDocumentEntity[]>>().mockImplementation(() => documentRepo.find({})),
    save: jest.fn((entity: OrderDocumentEntity) => Promise.resolve(Object.assign(entity, { id: DOC_ID }))),
    create: jest.fn((data: Partial<OrderDocumentEntity>) => Object.assign(new OrderDocumentEntity(), data)),
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>().mockImplementation(() => Promise.resolve(order)),
  }

  const repoMap = new Map<unknown, unknown>([
    [OrderSalesOrderEntity, txOrderRepo],
    [OrderSalesOrderItemEntity, txItemRepo],
    [OrderFulfillmentBatchEntity, txBatchRepo],
    [OrderFulfillmentItemEntity, txBatchItemRepo],
    [OrderDocumentEntity, txDocumentRepo],
    [OrderReceivablePlanEntity, planRepo],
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
  const allocatedRows = jest.fn<() => Promise<{ allocated: string }[]>>().mockResolvedValue([])
  const dataSource = {
    createQueryBuilder: () => ({
      innerJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(), getRawMany: allocatedRows,
    }),
    transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
  } as unknown as DataSource

  const siteScopeService = {
    assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
    assertSiteAccess: jest.fn<SiteScopeService['assertSiteAccess']>().mockResolvedValue(undefined),
    getScopeContext: jest.fn<SiteScopeService['getScopeContext']>(),
  }

  const service = new OrderFulfillmentService(
    orderRepo as unknown as Repository<OrderSalesOrderEntity>,
    itemRepo as unknown as Repository<OrderSalesOrderItemEntity>,
    batchRepo as unknown as Repository<OrderFulfillmentBatchEntity>,
    batchItemRepo as unknown as Repository<OrderFulfillmentItemEntity>,
    documentRepo as unknown as Repository<OrderDocumentEntity>,
    planRepo as unknown as Repository<OrderReceivablePlanEntity>,
    dataSource,
    siteScopeService as unknown as SiteScopeService,
    outboxService as unknown as OutboxService,
    salesOrderService,
    { loadMaps: jest.fn<() => Promise<unknown>>().mockResolvedValue({ userNames: new Map() }) } as never,
  )

  return {
    service,
    allocatedRows,
    order,
    orderRepo,
    itemRepo,
    batchRepo,
    batchItemRepo,
    documentRepo,
    planRepo,
    outboxService,
    salesOrderService,
  }
}

function buildCreateDto(overrides: Partial<FulfillmentBatchCreateDto> = {}): FulfillmentBatchCreateDto {
  return {
    plannedShipDate: '2027-01-15',
    items: [{ orderItemId: ITEM_A_ID, shippedQty: 600 }],
    ...overrides,
  }
}

function buildUpdateDto(overrides: Partial<FulfillmentBatchUpdateDto> = {}): FulfillmentBatchUpdateDto {
  return {
    status: ORDER_BATCH_STATUS.INSPECTED,
    ...overrides,
  }
}

describe('OrderFulfillmentService 分批履约数量校验', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('首批发货未超量：批次落库、履约状态推进为部分履约', async () => {
    const vo = await h.service.createBatch(ORDER_ID, buildCreateDto(), USER_ID)

    expect(vo.batchNo).toBe(1)
    expect(vo.items[0]?.shippedQty).toBe(600)
    expect(h.order.fulfillmentStatus).toBe(ORDER_FULFILLMENT_STATUS.PARTIAL)
    expect(h.outboxService.enqueue).not.toHaveBeenCalled()
  })

  it('累计出货超过订单行数量时拒绝并抛 FULFILLMENT_QTY_EXCEEDED', async () => {
    await h.service.createBatch(ORDER_ID, buildCreateDto(), USER_ID)

    // 第二批再发 500 使 A 行累计 1100 > 订单数量 1000
    h.batchRepo.createQueryBuilder.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawOne: jest.fn<(...args: unknown[]) => Promise<{ max: number | null }>>().mockResolvedValue({ max: 1 }),
    })
    await expect(h.service.createBatch(
      ORDER_ID,
      buildCreateDto({ items: [{ orderItemId: ITEM_A_ID, shippedQty: 500 }] }),
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.FULFILLMENT_QTY_EXCEEDED.code })
  })

  it('出货行不属于当前订单时抛 FULFILLMENT_ITEM_INVALID', async () => {
    await expect(h.service.createBatch(
      ORDER_ID,
      buildCreateDto({ items: [{ orderItemId: '00000000-0000-4000-8000-000000000999', shippedQty: 1 }] }),
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.FULFILLMENT_ITEM_INVALID.code })
  })

  it('恰好发满全部订单行后履约状态置为已交付', async () => {
    h.batchItemRepo.find.mockResolvedValue([
      Object.assign(new OrderFulfillmentItemEntity(), { batchId: BATCH_ID, orderItemId: ITEM_A_ID, shippedQty: '1000.0000' }),
      Object.assign(new OrderFulfillmentItemEntity(), { batchId: BATCH_ID, orderItemId: ITEM_B_ID, shippedQty: '500.0000' }),
    ])

    await h.service.createBatch(
      ORDER_ID,
      buildCreateDto({
        items: [
          { orderItemId: ITEM_A_ID, shippedQty: 1000 },
          { orderItemId: ITEM_B_ID, shippedQty: 500 },
        ],
      }),
      USER_ID,
    )

    expect(h.order.fulfillmentStatus).toBe(ORDER_FULFILLMENT_STATUS.DELIVERED)
  })
})

describe('OrderFulfillmentService 交付确认事件', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('批次直接以已交付创建时同事务入队 order.delivery.confirmed（幂等键与载荷契约齐备）', async () => {
    await h.service.createBatch(
      ORDER_ID,
      buildCreateDto({ status: ORDER_BATCH_STATUS.DELIVERED }),
      USER_ID,
    )

    expect(h.outboxService.enqueue).toHaveBeenCalledTimes(1)
    const call = h.outboxService.enqueue.mock.calls[0]
    const input = call?.[0] as { taskType: string, idempotencyKey: string, connectionKey: string, isOutbound: boolean, payload: Record<string, unknown> }
    expect(input.taskType).toBe('order.delivery.confirmed')
    expect(input.idempotencyKey).toBe(`order:delivered:${ORDER_ID}:${BATCH_ID}`)
    expect(input.connectionKey).toBe(`order:${ORDER_ID}`)
    expect(input.isOutbound).toBe(false)
    expect(input.payload.sourceOrderId).toBe(ORDER_ID)
    expect(input.payload.accountId).toBe(h.order.accountId)
    expect(input.payload.siteId).toBe(SITE_ID)
    expect(input.payload.ownerId).toBe(USER_ID)
    expect(input.payload.fulfillmentBatchId).toBe(BATCH_ID)
    // 本批标准行按 SKU 去重汇总出货数量
    const skuSummary = input.payload.skuSummary as { skuId: string, skuCode?: string, quantity: number }[]
    expect(skuSummary).toHaveLength(1)
    expect(skuSummary[0]?.quantity).toBe(600)
    expect(skuSummary[0]?.skuCode).toBe('SKU-821')
  })

  it('批次从已出货更新为已交付时触发一次交付事件', async () => {
    const shipped = buildBatch({ status: ORDER_BATCH_STATUS.SHIPPED })
    h.batchRepo.findOne.mockResolvedValue(shipped)
    h.batchRepo.find.mockResolvedValue([shipped])

    await h.service.updateBatch(BATCH_ID, buildUpdateDto({ status: ORDER_BATCH_STATUS.DELIVERED }), USER_ID)

    expect(h.outboxService.enqueue).toHaveBeenCalledTimes(1)
    expect(shipped.deliveredAt).toBeInstanceOf(Date)
  })

  it('已交付批次不允许回退状态', async () => {
    const delivered = buildBatch({ status: ORDER_BATCH_STATUS.DELIVERED })
    h.batchRepo.findOne.mockResolvedValue(delivered)

    await expect(h.service.updateBatch(BATCH_ID, buildUpdateDto({ status: ORDER_BATCH_STATUS.PREPARING }), USER_ID))
      .rejects.toMatchObject({ code: OrderErrorCode.ORDER_STATUS_INVALID.code })
  })
})

describe('OrderFulfillmentService 单证上传与放单门槛', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  function buildDoc(overrides: Partial<OrderDocumentEntity> = {}): OrderDocumentEntity {
    const doc = new OrderDocumentEntity()
    doc.id = DOC_ID
    doc.orderId = ORDER_ID
    doc.batchId = null
    doc.docType = ORDER_DOCUMENT_TYPE.PI
    doc.fileName = 'PI.pdf'
    doc.storageKey = 'private/order/documents/x/PI.pdf'
    doc.releaseStatus = ORDER_DOC_RELEASE_STATUS.PENDING_REVIEW
    doc.releasedBy = null
    doc.releasedAt = null
    doc.createTime = new Date()
    return Object.assign(doc, overrides)
  }

  it('必需单证（PI/CI）齐备后订单单证状态推进为待放单', async () => {
    h.documentRepo.find.mockResolvedValue([
      buildDoc({ docType: ORDER_DOCUMENT_TYPE.PI }),
      buildDoc({ docType: ORDER_DOCUMENT_TYPE.CI }),
    ])

    await h.service.uploadDocument(
      ORDER_ID,
      { docType: ORDER_DOCUMENT_TYPE.CI, fileName: 'CI.pdf', storageKey: 'private/order/documents/x/CI.pdf' },
      USER_ID,
    )

    expect(h.order.documentStatus).toBe(ORDER_DOCUMENT_STATUS.READY_TO_RELEASE)
  })

  it('全款门槛未达标：返回 released=false 并携带缺口金额与责任角色（不抛错）', async () => {
    const doc = buildDoc()
    h.documentRepo.findOne.mockResolvedValue(doc)
    const gated = buildOrder({
      releaseGateMode: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT,
      paidAmount: '3000.00',
      totalBaseAmount: '11000.00',
    })
    h.orderRepo.findOne.mockResolvedValue(gated)

    const result = await h.service.releaseDocument(DOC_ID, {}, USER_ID)

    expect(result.released).toBe(false)
    expect(result.shortfallAmount).toBe(8000)
    expect(result.currency).toBe('USD')
    expect(result.responsibleRole).toBe('finance')
    expect(result.blockedReason).toContain('8000.00')
    expect(doc.releaseStatus).toBe(ORDER_DOC_RELEASE_STATUS.PENDING_REVIEW)
  })

  it('全款门槛达标（退款扣减净实收后仍覆盖）：放单成功并推进订单单证状态', async () => {
    const doc = buildDoc()
    h.documentRepo.findOne.mockResolvedValue(doc)
    const paidUp = buildOrder({
      releaseGateMode: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT,
      paidAmount: '12000.00',
      refundedAmount: '1000.00',
      totalBaseAmount: '11000.00',
    })
    h.orderRepo.findOne.mockResolvedValue(paidUp)
    h.documentRepo.find.mockResolvedValue([doc])

    const result = await h.service.releaseDocument(DOC_ID, {}, USER_ID)

    expect(result.released).toBe(true)
    expect(result.document?.releaseStatus).toBe(ORDER_DOC_RELEASE_STATUS.RELEASED)
    expect(doc.releasedBy).toBe(USER_ID)
    expect(paidUp.documentStatus).toBe(ORDER_DOCUMENT_STATUS.RELEASED)
  })

  it('按批到账门槛：本批应收节点未结清时按节点缺口阻塞放单', async () => {
    const doc = buildDoc({ batchId: BATCH_ID })
    h.documentRepo.findOne.mockResolvedValue(doc)
    const batchGate = buildOrder({ releaseGateMode: ORDER_RELEASE_GATE_MODE.BATCH_PAYMENT })
    h.orderRepo.findOne.mockResolvedValue(batchGate)
    const unsettled = new OrderReceivablePlanEntity()
    unsettled.id = PLAN_ID
    unsettled.orderId = ORDER_ID
    unsettled.batchId = BATCH_ID
    unsettled.phaseName = '本批货款'
    unsettled.dueDate = '2027-01-20'
    unsettled.currency = 'USD'
    unsettled.expectedAmount = '6000.00'
    unsettled.allocatedAmount = '2000.00'
    unsettled.status = ORDER_RECEIVABLE_STATUS.PARTIAL
    h.planRepo.find.mockResolvedValue([unsettled])

    const result = await h.service.releaseDocument(DOC_ID, {}, USER_ID)

    expect(result.released).toBe(false)
    expect(result.shortfallAmount).toBe(4000)
    expect(result.currency).toBe('USD')
  })

  it('批次已结清但退款造成核销缺口时拦截，补收覆盖全部核销后允许放单', async () => {
    const doc = buildDoc({ batchId: BATCH_ID })
    h.documentRepo.findOne.mockResolvedValue(doc)
    h.documentRepo.find.mockResolvedValue([doc])
    h.order.releaseGateMode = ORDER_RELEASE_GATE_MODE.BATCH_PAYMENT
    h.order.paidAmount = '6000.00'
    h.order.refundedAmount = '1000.00'
    h.planRepo.find.mockResolvedValue([Object.assign(new OrderReceivablePlanEntity(), { status: ORDER_RECEIVABLE_STATUS.SETTLED })])
    h.allocatedRows.mockResolvedValue([{ allocated: '2000.00' }, { allocated: '4000.00' }])
    const blocked = await h.service.releaseDocument(DOC_ID, {}, USER_ID)
    expect(blocked).toMatchObject({ released: false, shortfallAmount: 1000, responsibleRole: 'finance' })
    h.order.paidAmount = '7000.00'
    expect((await h.service.releaseDocument(DOC_ID, {}, USER_ID)).released).toBe(true)
  })

  it('特批放单必须填写 overrideReason，否则抛 DOCUMENT_RELEASE_GATE_BLOCKED', async () => {
    const doc = buildDoc()
    h.documentRepo.findOne.mockResolvedValue(doc)
    const gated = buildOrder({ releaseGateMode: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT, paidAmount: '0.00' })
    h.orderRepo.findOne.mockResolvedValue(gated)

    await expect(h.service.releaseDocument(DOC_ID, { managerOverride: true }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.DOCUMENT_RELEASE_GATE_BLOCKED.code,
    })
  })

  it('已放单单证不允许重复放单', async () => {
    h.documentRepo.findOne.mockResolvedValue(buildDoc({ releaseStatus: ORDER_DOC_RELEASE_STATUS.RELEASED }))

    await expect(h.service.releaseDocument(DOC_ID, {}, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.ORDER_DOCUMENT_NOT_EXISTS.code,
    })
  })
})
