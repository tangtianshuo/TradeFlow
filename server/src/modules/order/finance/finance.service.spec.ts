import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { OrderFinanceService } from './finance.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderChangeRecordEntity } from '../entities/order-change-record.entity'
import { OrderCostItemEntity } from '../entities/order-cost-item.entity'
import { OrderPaymentAllocationEntity } from '../entities/order-payment-allocation.entity'
import { OrderPaymentReceiptEntity } from '../entities/order-payment-receipt.entity'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import {
  ORDER_CHANGE_APPROVAL_STATUS,
  ORDER_CHANGE_TYPE,
  ORDER_COST_CATEGORY,
  ORDER_COST_STAGE,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_RECEIPT_TYPE,
  ORDER_RECEIVABLE_STATUS,
} from '../order.constants'
import type {
  OrderChangeCreateDto,
  PaymentReceiptCreateDto,
} from './dto/finance.dto'

const USER_ID = '00000000-0000-4000-8000-000000000011'
const ORDER_ID = '00000000-0000-4000-8000-000000000811'
const PLAN_ID = '00000000-0000-4000-8000-000000000851'
const RECEIPT_ID = '00000000-0000-4000-8000-000000000861'
const COST_ID = '00000000-0000-4000-8000-000000000871'
const CHANGE_ID = '00000000-0000-4000-8000-000000000881'

function buildOrder(overrides: Partial<OrderSalesOrderEntity> = {}): OrderSalesOrderEntity {
  const order = new OrderSalesOrderEntity()
  order.id = ORDER_ID
  order.orderNo = 'SO-20261211-AAAAAA'
  order.sourceQuoteId = '00000000-0000-4000-8000-000000000801'
  order.siteId = '00000000-0000-4000-8000-000000000201'
  order.opportunityId = '00000000-0000-4000-8000-000000000401'
  order.accountId = '00000000-0000-4000-8000-000000000601'
  order.contactId = null
  order.ownerId = USER_ID
  order.merchandiserId = null
  order.financeId = null
  order.currency = 'USD'
  order.baseCurrency = 'CNY'
  order.fxRate = '7.150000'
  order.rateDirection = '1 USD = 7.150000 CNY'
  order.fxLockedAt = new Date()
  order.totalAmount = '1000.00'
  order.totalBaseAmount = '7150.00'
  order.paidAmount = '0.00'
  order.refundedAmount = '0.00'
  order.releaseGateMode = 0
  order.fulfillmentStatus = 0
  order.paymentStatus = ORDER_PAYMENT_STATUS.UNPAID
  order.documentStatus = 0
  order.orderStatus = ORDER_MAIN_STATUS.IN_PROGRESS
  order.closedAt = null
  order.createTime = new Date()
  order.updateTime = new Date()
  return Object.assign(order, overrides)
}

function buildPlan(overrides: Partial<OrderReceivablePlanEntity> = {}): OrderReceivablePlanEntity {
  const plan = new OrderReceivablePlanEntity()
  plan.id = PLAN_ID
  plan.orderId = ORDER_ID
  plan.phaseName = '30% 定金'
  plan.batchId = null
  plan.dueDate = '2027-01-20'
  plan.currency = 'USD'
  plan.expectedAmount = '300.00'
  plan.allocatedAmount = '0.00'
  plan.status = ORDER_RECEIVABLE_STATUS.PENDING
  plan.createTime = new Date()
  return Object.assign(plan, overrides)
}

type Harness = ReturnType<typeof buildHarness>

function buildHarness(order: OrderSalesOrderEntity = buildOrder()) {
  const orderRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>()
      .mockImplementation(() => Promise.resolve(currentOrder)),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
  }
  const planRepo = {
    create: jest.fn((data: Partial<OrderReceivablePlanEntity>) => Object.assign(new OrderReceivablePlanEntity(), data)),
    find: jest.fn<(...args: unknown[]) => Promise<OrderReceivablePlanEntity[]>>().mockResolvedValue([]),
    save: jest.fn((entity: OrderReceivablePlanEntity) =>
      Promise.resolve(Object.assign(entity, { id: PLAN_ID }))),
  }
  const storedReceipts: OrderPaymentReceiptEntity[] = []
  const receiptRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderPaymentReceiptEntity[]>>()
      .mockImplementation(() => Promise.resolve([...storedReceipts])),
    save: jest.fn((entity: OrderPaymentReceiptEntity) => {
      storedReceipts.push(Object.assign(entity, { id: RECEIPT_ID }))
      return Promise.resolve(entity)
    }),
  }
  const storedCosts: OrderCostItemEntity[] = []
  const costRepo = {
    create: jest.fn((data: Partial<OrderCostItemEntity>) => Object.assign(new OrderCostItemEntity(), data)),
    find: jest.fn<(...args: unknown[]) => Promise<OrderCostItemEntity[]>>()
      .mockImplementation(() => Promise.resolve([...storedCosts])),
    save: jest.fn((entity: OrderCostItemEntity) => {
      storedCosts.push(Object.assign(entity, { id: COST_ID }))
      return Promise.resolve(entity)
    }),
  }
  const storedChanges: OrderChangeRecordEntity[] = []
  const changeRepo = {
    create: jest.fn((data: Partial<OrderChangeRecordEntity>) => Object.assign(new OrderChangeRecordEntity(), data)),
    find: jest.fn<(...args: unknown[]) => Promise<OrderChangeRecordEntity[]>>()
      .mockImplementation(() => Promise.resolve([...storedChanges])),
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderChangeRecordEntity | null>>()
      .mockImplementation(() => Promise.resolve(storedChanges[0] ?? null)),
    save: jest.fn((entity: OrderChangeRecordEntity) => {
      storedChanges.push(Object.assign(entity, { id: CHANGE_ID }))
      return Promise.resolve(entity)
    }),
  }

  const currentOrder = order

  const txPlanRepo = {
    find: jest.fn<(...args: unknown[]) => Promise<OrderReceivablePlanEntity[]>>().mockImplementation(() => planRepo.find({})),
    save: jest.fn((entity: OrderReceivablePlanEntity) => Promise.resolve(Object.assign(entity, { id: PLAN_ID }))),
  }
  const txReceiptRepo = {
    create: jest.fn((data: Partial<OrderPaymentReceiptEntity>) => Object.assign(new OrderPaymentReceiptEntity(), data)),
    save: jest.fn((entity: OrderPaymentReceiptEntity) => {
      storedReceipts.push(Object.assign(entity, { id: RECEIPT_ID }))
      return Promise.resolve(entity)
    }),
  }
  const txAllocationRepo = {
    create: jest.fn((data: Partial<OrderPaymentAllocationEntity>) => Object.assign(new OrderPaymentAllocationEntity(), data)),
    save: jest.fn((entity: OrderPaymentAllocationEntity) => Promise.resolve(entity)),
  }
  const txOrderRepo = {
    findOne: jest.fn<(...args: unknown[]) => Promise<OrderSalesOrderEntity | null>>().mockImplementation(() => Promise.resolve(currentOrder)),
    save: jest.fn((entity: OrderSalesOrderEntity) => Promise.resolve(entity)),
  }

  const txChangeRepo = {
    save: jest.fn((entity: OrderChangeRecordEntity) => Promise.resolve(entity)),
  }
  const repoMap = new Map<unknown, unknown>([
    [OrderSalesOrderEntity, txOrderRepo],
    [OrderReceivablePlanEntity, txPlanRepo],
    [OrderPaymentReceiptEntity, txReceiptRepo],
    [OrderPaymentAllocationEntity, txAllocationRepo],
    [OrderChangeRecordEntity, txChangeRepo],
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
  } as unknown as DataSource

  const siteScopeService = {
    assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
  }

  const service = new OrderFinanceService(
    orderRepo as unknown as Repository<OrderSalesOrderEntity>,
    { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
    { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
    { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
    planRepo as unknown as Repository<OrderReceivablePlanEntity>,
    receiptRepo as unknown as Repository<OrderPaymentReceiptEntity>,
    { find: jest.fn<(...args: unknown[]) => Promise<never[]>>().mockResolvedValue([]) } as never,
    costRepo as unknown as Repository<OrderCostItemEntity>,
    changeRepo as unknown as Repository<OrderChangeRecordEntity>,
    dataSource,
    siteScopeService as unknown as SiteScopeService,
    { loadMaps: jest.fn<() => Promise<unknown>>().mockResolvedValue({ userNames: new Map([[USER_ID, '财务甲']]) }) } as never,
  )

  return {
    service,
    get currentOrder() {
      return currentOrder
    },
    orderRepo,
    planRepo,
    txPlanRepo,
    txOrderRepo,
    siteScopeService,
    storedReceipts,
    receiptRepo,
    costRepo,
    changeRepo,
    storedCosts,
    storedChanges,
  }
}

function buildReceiptDto(overrides: Partial<PaymentReceiptCreateDto> = {}): PaymentReceiptCreateDto {
  return {
    receiptType: ORDER_RECEIPT_TYPE.INCOMING,
    currency: 'USD',
    originalAmount: 300,
    bankFee: 15,
    fxRate: 7.15,
    receivedAt: Date.parse('2026-12-11T10:00:00Z'),
    allocations: [{ planId: PLAN_ID, allocatedAmount: 300 }],
    ...overrides,
  }
}

describe('OrderFinanceService 回款核销与锁汇', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('汇率不大于 0 时拒绝并抛 FX_RATE_INVALID', async () => {
    await expect(h.service.createReceipt(ORDER_ID, buildReceiptDto({ fxRate: 0 }), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.FX_RATE_INVALID.code,
    })
    await expect(h.service.createReceipt(ORDER_ID, buildReceiptDto({ fxRate: -1 }), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.FX_RATE_INVALID.code,
    })
  })

  it('核销分配金额合计超过实收余额时拒绝并抛 RECEIPT_ALLOCATION_EXCEEDED', async () => {
    h.planRepo.find.mockResolvedValue([buildPlan()])

    await expect(h.service.createReceipt(
      ORDER_ID,
      buildReceiptDto({ originalAmount: 200, allocations: [{ planId: PLAN_ID, allocatedAmount: 300 }] }),
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.RECEIPT_ALLOCATION_EXCEEDED.code })
  })

  it('核销节点不属于当前订单或币种不一致时分别拒绝', async () => {
    h.planRepo.find.mockResolvedValue([buildPlan({ orderId: '00000000-0000-4000-8000-000000000999' })])

    await expect(h.service.createReceipt(ORDER_ID, buildReceiptDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.RECEIPT_PLAN_NOT_EXISTS.code,
    })

    h.planRepo.find.mockResolvedValue([buildPlan({ currency: 'EUR' })])
    await expect(h.service.createReceipt(ORDER_ID, buildReceiptDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.RECEIPT_CURRENCY_MISMATCH.code,
    })
  })

  it('入账核销后：水单按汇率折算本位币、节点结清、订单收款状态推进为部分到账', async () => {
    h.planRepo.find.mockResolvedValue([buildPlan()])

    const vo = await h.service.createReceipt(ORDER_ID, buildReceiptDto(), USER_ID)

    expect(vo.baseAmount).toBe(2145)
    expect(vo.rateDirection).toBe('1 USD = 7.150000 CNY')
    expect(vo.bankFee).toBe(15)
    expect(h.currentOrder.paidAmount).toBe('2145.00')
    expect(h.currentOrder.paymentStatus).toBe(ORDER_PAYMENT_STATUS.PARTIAL)
    // 节点应收 300 全额核销 → 已结清（事务内保存）
    const savedPlan = h.txPlanRepo.save.mock.calls.map(call => call[0])[0]
    expect(savedPlan.allocatedAmount).toBe('300.00')
    expect(savedPlan.status).toBe(ORDER_RECEIVABLE_STATUS.SETTLED)
  })

  it('部分核销节点置为部分核销状态', async () => {
    h.planRepo.find.mockResolvedValue([buildPlan({ expectedAmount: '500.00' })])

    await h.service.createReceipt(
      ORDER_ID,
      buildReceiptDto({ allocations: [{ planId: PLAN_ID, allocatedAmount: 300 }] }),
      USER_ID,
    )

    const savedPlan = h.txPlanRepo.save.mock.calls.map(call => call[0])[0]
    expect(savedPlan.status).toBe(ORDER_RECEIVABLE_STATUS.PARTIAL)
  })

  it('退款不得正向核销或超过净实收，拒绝时无写入', async () => {
    h.currentOrder.paidAmount = '80.00'
    h.planRepo.find.mockResolvedValue([buildPlan({ expectedAmount: '100.00', allocatedAmount: '80.00' })])
    const dto = buildReceiptDto({ receiptType: ORDER_RECEIPT_TYPE.REFUND, originalAmount: 20, fxRate: 1, allocations: [{ planId: PLAN_ID, allocatedAmount: 20 }] })
    await expect(h.service.createReceipt(ORDER_ID, dto, USER_ID)).rejects.toMatchObject({ code: OrderErrorCode.REFUND_ALLOCATION_FORBIDDEN.code })
    await expect(h.service.createReceipt(ORDER_ID, { ...dto, allocations: [], originalAmount: 81 }, USER_ID)).rejects.toMatchObject({ code: OrderErrorCode.REFUND_EXCEEDED.code })
    expect(h.storedReceipts).toHaveLength(0)
    expect(h.txPlanRepo.save).not.toHaveBeenCalled()
    expect(h.txOrderRepo.save).not.toHaveBeenCalled()
  })

  it('加锁重读计划余额，拒绝超额或重复计划行', async () => {
    h.planRepo.find.mockResolvedValue([buildPlan({ allocatedAmount: '290.00' })])
    for (const amounts of [[11], [5, 5]]) {
      const allocations = amounts.map(allocatedAmount => ({ planId: PLAN_ID, allocatedAmount }))
      await expect(h.service.createReceipt(ORDER_ID, buildReceiptDto({ allocations }), USER_ID))
        .rejects.toMatchObject({ code: OrderErrorCode.PLAN_ALLOCATION_INVALID.code })
    }
    expect(h.txOrderRepo.findOne).toHaveBeenCalledWith({ where: { id: ORDER_ID }, lock: { mode: 'pessimistic_write' } })
    expect(h.storedReceipts).toHaveLength(0)
  })

  it('退款支出累计 refundedAmount 并将订单收款状态置为有退款', async () => {
    h.currentOrder.paidAmount = '715.00'
    await h.service.createReceipt(
      ORDER_ID,
      buildReceiptDto({ receiptType: ORDER_RECEIPT_TYPE.REFUND, originalAmount: 100, allocations: [] }),
      USER_ID,
    )

    expect(h.currentOrder.refundedAmount).toBe('715.00')
    expect(h.currentOrder.paymentStatus).toBe(ORDER_PAYMENT_STATUS.REFUNDED)
  })

  it('净实收覆盖订单本位币金额后收款状态置为已核销', async () => {
    const settled = buildHarness(buildOrder({ paidAmount: '7150.00', totalBaseAmount: '7150.00' }))
    await expect(
      settled.service.createReceipt(
        ORDER_ID,
        buildReceiptDto({ originalAmount: 0.01, allocations: [] }),
        USER_ID,
      ),
    ).resolves.toBeDefined()
    // 已达全额后再次小额入账仍保持已核销
    expect(settled.currentOrder.paymentStatus).toBe(ORDER_PAYMENT_STATUS.SETTLED)
  })
})

describe('OrderFinanceService 成本毛利与改单审批', () => {
  let h: Harness

  beforeEach(() => {
    h = buildHarness()
  })

  it('录入成本时按汇率折算本位币并锁定方向串', async () => {
    const vo = await h.service.createCost(
      ORDER_ID,
      {
        costStage: ORDER_COST_STAGE.ESTIMATED,
        costCategory: ORDER_COST_CATEGORY.PROCUREMENT,
        vendorName: '工厂甲',
        currency: 'CNY',
        originalAmount: 5000,
        fxRate: 1,
      },
      USER_ID,
    )

    expect(vo.baseAmount).toBe(5000)
    expect(vo.baseCurrency).toBe('CNY')
    expect(vo.rateDirection).toBe('1 CNY = 1.000000 CNY')
    expect(h.storedCosts).toHaveLength(1)
  })

  it('成本录入汇率非法时抛 FX_RATE_INVALID', async () => {
    await expect(h.service.createCost(
      ORDER_ID,
      {
        costStage: ORDER_COST_STAGE.CONFIRMED,
        costCategory: ORDER_COST_CATEGORY.LOGISTICS,
        currency: 'CNY',
        originalAmount: 100,
        fxRate: 0,
      },
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.FX_RATE_INVALID.code })
  })

  it('毛利汇总：预估 3000 确认 2000 收入 7150 → 毛利 2150 毛利率 30.07% 完整率 66.67%', async () => {
    h.costRepo.find.mockResolvedValue([
      Object.assign(new OrderCostItemEntity(), { baseAmount: '3000.00', costStage: ORDER_COST_STAGE.ESTIMATED }),
      Object.assign(new OrderCostItemEntity(), { baseAmount: '2000.00', costStage: ORDER_COST_STAGE.CONFIRMED }),
    ])

    const summary = await h.service.getCosts(ORDER_ID, USER_ID)

    expect(summary.baseCurrency).toBe('CNY')
    expect(summary.estimatedCostBaseAmount).toBe(3000)
    expect(summary.confirmedCostBaseAmount).toBe(2000)
    expect(summary.totalCostBaseAmount).toBe(5000)
    expect(summary.grossProfitBaseAmount).toBe(2150)
    expect(summary.grossMarginRate).toBe(0.3007)
    expect(summary.costCompletenessRate).toBe(0.6667)
  })

  it('无成本明细时毛利字段返回 null 而非 0（避免误导前端渲染）', async () => {
    const summary = await h.service.getCosts(ORDER_ID, USER_ID)

    expect(summary.totalCostBaseAmount).toBeNull()
    expect(summary.grossProfitBaseAmount).toBeNull()
    expect(summary.grossMarginRate).toBeNull()
    expect(summary.costCompletenessRate).toBeNull()
  })

  it('提交改单申请落待批记录；非进行中订单拒绝提交', async () => {
    const dto = {
      changeType: ORDER_CHANGE_TYPE.AMOUNT_QTY,
      diffSnapshot: { itemId: 'x', oldQty: 1000, newQty: 900 },
      reason: '买家削减数量',
    } as OrderChangeCreateDto

    const vo = await h.service.createChange(ORDER_ID, dto, USER_ID)

    expect(vo.approvalStatus).toBe(ORDER_CHANGE_APPROVAL_STATUS.PENDING)
    expect(h.storedChanges).toHaveLength(1)

    h.orderRepo.findOne.mockResolvedValue(buildOrder({ orderStatus: ORDER_MAIN_STATUS.CLOSED }))
    await expect(h.service.createChange(ORDER_ID, dto, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.ORDER_STATUS_INVALID.code,
    })
  })

  it('无原订单授权时不能审批改单', async () => {
    const record = Object.assign(new OrderChangeRecordEntity(), { orderId: ORDER_ID, approvalStatus: ORDER_CHANGE_APPROVAL_STATUS.PENDING })
    h.storedChanges.push(record)
    h.siteScopeService.assertRecordAccess.mockRejectedValue(new Error('无权审批'))
    await expect(h.service.approveChange(CHANGE_ID, { approved: true }, USER_ID)).rejects.toThrow('无权审批')
    expect(record.approvalStatus).toBe(ORDER_CHANGE_APPROVAL_STATUS.PENDING)
  })

  it('审批取消类改单通过后订单置为已取消；重复审批被拒绝', async () => {
    const record = new OrderChangeRecordEntity()
    record.orderId = ORDER_ID
    record.changeType = ORDER_CHANGE_TYPE.CANCEL
    record.diffSnapshot = {}
    record.reason = '买家取消'
    record.approvalStatus = ORDER_CHANGE_APPROVAL_STATUS.PENDING
    h.storedChanges.push(record)

    await h.service.approveChange(CHANGE_ID, { approved: true }, USER_ID)

    expect(record.approvalStatus).toBe(ORDER_CHANGE_APPROVAL_STATUS.APPROVED)
    expect(record.approvedBy).toBe(USER_ID)
    expect(h.currentOrder.orderStatus).toBe(ORDER_MAIN_STATUS.CANCELLED)

    await expect(h.service.approveChange(CHANGE_ID, { approved: true }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.ORDER_CHANGE_NOT_EXISTS.code,
    })
  })

  it('应收计划创建后为待收状态', async () => {
    const vo = await h.service.createReceivablePlan(
      ORDER_ID,
      { phaseName: '尾款', dueDate: '2027-02-01', currency: 'USD', expectedAmount: 700 },
      USER_ID,
    )

    expect(vo.status).toBe(ORDER_RECEIVABLE_STATUS.PENDING)
    expect(vo.expectedAmount).toBe(700)
    expect(vo.currency).toBe('USD')
  })
})
