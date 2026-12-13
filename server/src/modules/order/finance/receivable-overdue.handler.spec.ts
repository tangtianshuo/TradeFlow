import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { OrderReceivableOverdueHandler } from './receivable-overdue.handler'
import type { NotificationService } from '../../notification/notification.service'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { ORDER_RECEIVABLE_STATUS } from '../order.constants'

function makePlan(overrides: Partial<OrderReceivablePlanEntity> = {}): OrderReceivablePlanEntity {
  const plan = new OrderReceivablePlanEntity()
  plan.id = overrides.id ?? 'plan-1'
  plan.orderId = overrides.orderId ?? 'order-1'
  plan.phaseName = overrides.phaseName ?? '30% 定金'
  plan.batchId = null
  plan.dueDate = overrides.dueDate ?? '2026-12-10'
  plan.currency = overrides.currency ?? 'USD'
  plan.expectedAmount = overrides.expectedAmount ?? '3000.00'
  plan.allocatedAmount = overrides.allocatedAmount ?? '0.00'
  plan.status = overrides.status ?? ORDER_RECEIVABLE_STATUS.PENDING
  return plan
}

function makeOrder(overrides: Partial<OrderSalesOrderEntity> = {}): OrderSalesOrderEntity {
  const order = new OrderSalesOrderEntity()
  order.id = overrides.id ?? 'order-1'
  order.orderNo = overrides.orderNo ?? 'SO-20261210-000001'
  order.siteId = overrides.siteId ?? 'site-1'
  order.ownerId = overrides.ownerId ?? 'sales-1'
  order.creator = overrides.creator ?? 'sales-1'
  return order
}

describe('OrderReceivableOverdueHandler', () => {
  let planRepo: {
    find: jest.Mock<() => Promise<OrderReceivablePlanEntity[]>>
    update: jest.Mock<() => Promise<unknown>>
  }
  let orderRepo: { find: jest.Mock<() => Promise<OrderSalesOrderEntity[]>> }
  let notificationService: { dispatchNotification: jest.Mock<() => Promise<unknown>> }
  let handler: OrderReceivableOverdueHandler

  beforeEach(() => {
    planRepo = {
      find: jest.fn<() => Promise<OrderReceivablePlanEntity[]>>().mockResolvedValue([]),
      update: jest.fn<() => Promise<unknown>>().mockResolvedValue({}),
    }
    orderRepo = { find: jest.fn<() => Promise<OrderSalesOrderEntity[]>>().mockResolvedValue([]) }
    notificationService = {
      dispatchNotification: jest.fn<() => Promise<unknown>>().mockResolvedValue({}),
    }
    handler = new OrderReceivableOverdueHandler(
      planRepo as unknown as Repository<OrderReceivablePlanEntity>,
      orderRepo as unknown as Repository<OrderSalesOrderEntity>,
      notificationService as unknown as NotificationService,
    )
  })

  it('到期未结清计划应置为已逾期并按订单向负责人派发每日一次提醒', async () => {
    planRepo.find.mockResolvedValueOnce([
      makePlan({ id: 'plan-1', orderId: 'order-1', phaseName: '30% 定金', expectedAmount: '3000.00', allocatedAmount: '900.00' }),
      makePlan({ id: 'plan-2', orderId: 'order-1', phaseName: '尾款', expectedAmount: '7000.00', allocatedAmount: '0.00' }),
      makePlan({ id: 'plan-3', orderId: 'order-2' }),
    ])
    orderRepo.find.mockResolvedValueOnce([
      makeOrder({ id: 'order-1', orderNo: 'SO-20261210-000001', ownerId: 'sales-1' }),
      makeOrder({ id: 'order-2', orderNo: 'SO-20261210-000002', ownerId: '', creator: 'sales-2' }),
    ])

    const outcome = await handler.handle({ payload: { now: '2026-12-13T02:00:00Z' } } as never)
    expect(outcome.outcome).toBe('succeeded')

    expect(planRepo.update).toHaveBeenCalledTimes(1)
    const [criteria, patch] = planRepo.update.mock.calls[0] as unknown as [{ id: { value: string[] } }, Record<string, unknown>]
    expect(patch).toEqual({ status: ORDER_RECEIVABLE_STATUS.OVERDUE })
    expect([...criteria.id.value]).toEqual(expect.arrayContaining(['plan-1', 'plan-2', 'plan-3']))
    expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(2)
    expect(notificationService.dispatchNotification).toHaveBeenCalledWith(expect.objectContaining({
      recipientUserId: 'sales-1',
      bizType: 'ORDER',
      title: '【应收逾期】订单 SO-20261210-000001',
      bucket: '2026-12-13',
      summary: expect.stringContaining('30% 定金'),
    }))
    // 无负责人时回退创建人
    expect(notificationService.dispatchNotification).toHaveBeenCalledWith(expect.objectContaining({
      recipientUserId: 'sales-2',
    }))
  })

  it('扫描只命中待收与部分核销状态，已结清与已逾期不重复处理', async () => {
    await handler.handle({ payload: { now: '2026-12-13T02:00:00Z' } } as never)
    const arg = (planRepo.find.mock.calls as unknown as [[{
      where: { status: { value: number[] }, dueDate: { type: string, value: string } }
    }]])[0][0]
    expect([...arg.where.status.value]).toEqual([
      ORDER_RECEIVABLE_STATUS.PENDING,
      ORDER_RECEIVABLE_STATUS.PARTIAL,
    ])
    expect(arg.where.dueDate.type).toBe('lessThan')
    expect(arg.where.dueDate.value).toBe('2026-12-13')
  })

  it('无到期计划时直接返回零并跳过通知', async () => {
    const outcome = await handler.handle({ payload: {} } as never)
    expect(outcome).toEqual({
      outcome: 'succeeded',
      result: { overdueTotal: 0, notified: 0, checkedOn: expect.any(String) },
    })
    expect(planRepo.update).not.toHaveBeenCalled()
    expect(notificationService.dispatchNotification).not.toHaveBeenCalled()
  })

  it('通知派发失败不阻断扫描，其余订单仍收到提醒', async () => {
    planRepo.find.mockResolvedValueOnce([makePlan({ id: 'plan-1', orderId: 'order-1' })])
    orderRepo.find.mockResolvedValueOnce([makeOrder({ id: 'order-1' })])
    notificationService.dispatchNotification.mockRejectedValueOnce(new Error('wecom down'))

    const outcome = await handler.handle({ payload: { now: '2026-12-13T02:00:00Z' } } as never)
    expect(outcome.outcome).toBe('succeeded')
    expect(notificationService.dispatchNotification).toHaveBeenCalledTimes(1)
  })
})
