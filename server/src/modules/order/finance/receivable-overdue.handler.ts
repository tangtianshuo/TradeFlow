/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 应收逾期扫描 Outbox 处理器（order.receivable.overdue_check）：到期未结清计划置为已逾期并按日通知订单负责人
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, LessThan } from 'typeorm'
import type { Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { NOTIFICATION_BIZ_TYPES, NOTIFICATION_EVENT_TYPES } from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { ORDER_OUTBOX_TASKS, ORDER_RECEIVABLE_STATUS } from '../order.constants'
import { toNumber } from '../order.utils'

@Injectable()
export class OrderReceivableOverdueHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(OrderReceivableOverdueHandler.name)
  readonly taskType = ORDER_OUTBOX_TASKS.RECEIVABLE_OVERDUE_CHECK

  constructor(
    @InjectRepository(OrderReceivablePlanEntity)
    private readonly planRepo: Repository<OrderReceivablePlanEntity>,
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    private readonly notificationService: NotificationService,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const now = typeof task.payload?.now === 'string' ? new Date(task.payload.now) : new Date()
    const todayStr = now.toISOString().slice(0, 10)

    // 到期未结清：待收 / 部分核销且到期日早于今日（date 列为字符串，直接字典序比较）
    const duePlans = await this.planRepo.find({
      where: {
        status: In([ORDER_RECEIVABLE_STATUS.PENDING, ORDER_RECEIVABLE_STATUS.PARTIAL]),
        dueDate: LessThan(todayStr),
      },
    })
    if (duePlans.length === 0) {
      return { outcome: 'succeeded', result: { overdueTotal: 0, notified: 0, checkedOn: todayStr } }
    }

    // 置为已逾期：处理器重试时已逾期计划不再命中，天然幂等
    await this.planRepo.update(
      { id: In(duePlans.map(plan => plan.id)) },
      { status: ORDER_RECEIVABLE_STATUS.OVERDUE },
    )

    // 按订单聚合，向负责人（无负责人回退创建人）派发每日一次的逾期提醒
    const orderById = new Map<string, OrderSalesOrderEntity>()
    const orderIds = [...new Set(duePlans.map(plan => plan.orderId))]
    const orders = await this.orderRepo.find({ where: { id: In(orderIds) } })
    for (const order of orders)
      orderById.set(order.id, order)

    let notified = 0
    for (const orderId of orderIds) {
      const order = orderById.get(orderId)
      if (!order)
        continue
      const recipient = order.ownerId || order.creator
      if (!recipient)
        continue
      const plans = duePlans.filter(plan => plan.orderId === orderId)
      const summary = plans
        .map(plan => `「${plan.phaseName}」${plan.currency} ${toNumber(plan.expectedAmount).toFixed(2)}（到期 ${plan.dueDate}，未核销 ${(toNumber(plan.expectedAmount) - toNumber(plan.allocatedAmount)).toFixed(2)}）`)
        .join('；')
      try {
        await this.notificationService.dispatchNotification({
          recipientUserId: recipient,
          siteId: order.siteId,
          eventType: NOTIFICATION_EVENT_TYPES.ORDER_EVENT,
          bizType: NOTIFICATION_BIZ_TYPES.ORDER,
          bizId: order.id,
          title: `【应收逾期】订单 ${order.orderNo}`,
          summary: `共 ${plans.length} 个应收节点已逾期：${summary}`,
          deepLinkPath: '/order/sales',
          dueAt: null,
          // 每日一桶：同一天多次扫描只保留一条提醒
          bucket: todayStr,
        })
        notified++
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`应收逾期通知派发失败（不阻断扫描）[orderId=${orderId}]：${msg}`)
      }
    }

    this.logger.log(`应收逾期扫描完成 [${todayStr}]：逾期节点 ${duePlans.length} 个，覆盖订单 ${orderIds.length} 张，通知 ${notified} 人`)
    return {
      outcome: 'succeeded',
      result: { overdueTotal: duePlans.length, orders: orderIds.length, notified, checkedOn: todayStr },
    }
  }
}
