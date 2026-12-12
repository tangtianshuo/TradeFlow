/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: CRM 订单只读查询端口实现（CrmOrderLookupPort）：已交付订单详情、已购 SKU 汇总与客户历史交付订单
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import type {
  CrmDeliveredOrderInfo,
  CrmOrderLookupPort,
} from '../../crm/crm-ports.registry'
import type { AfterSalesSkuSummaryItem } from '../../crm/crm.constants'
import { OrderFulfillmentBatchEntity } from '../entities/order-fulfillment-batch.entity'
import { OrderSalesOrderItemEntity } from '../entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import {
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
} from '../order.constants'
import { toNumber } from '../order.utils'

@Injectable()
export class OrderCrmLookupProvider implements CrmOrderLookupPort {
  constructor(
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    @InjectRepository(OrderSalesOrderItemEntity)
    private readonly itemRepo: Repository<OrderSalesOrderItemEntity>,
    @InjectRepository(OrderFulfillmentBatchEntity)
    private readonly batchRepo: Repository<OrderFulfillmentBatchEntity>,
  ) {}

  /** 按订单 ID 查询订单只读详情（含已购 SKU 汇总；订单不存在返回 null） */
  async findDeliveredOrder(orderId: string): Promise<CrmDeliveredOrderInfo | null> {
    const order = await this.orderRepo.findOne({ where: { id: orderId } })
    if (!order) {
      return null
    }
    const [items, batches] = await Promise.all([
      this.itemRepo.find({ where: { orderId: order.id } }),
      this.batchRepo.find({ where: { orderId: order.id } }),
    ])
    return this.mapOrder(order, items, batches)
  }

  /** 查询客户历史已交付订单（推荐候选与补货扫描候选源，已取消订单排除） */
  async listDeliveredOrdersByAccount(accountId: string): Promise<CrmDeliveredOrderInfo[]> {
    if (!accountId) {
      return []
    }
    const orders = await this.orderRepo.find({ where: { accountId } })
    const delivered = orders.filter(order =>
      order.fulfillmentStatus === ORDER_FULFILLMENT_STATUS.DELIVERED
      && order.orderStatus !== ORDER_MAIN_STATUS.CANCELLED,
    )
    if (delivered.length === 0) {
      return []
    }

    const [itemsByOrder, batchesByOrder] = await Promise.all([
      this.itemRepo.find({ where: { orderId: In(delivered.map(order => order.id)) } }),
      this.batchRepo.find({ where: { orderId: In(delivered.map(order => order.id)) } }),
    ])
    return delivered.map(order => this.mapOrder(
      order,
      itemsByOrder.filter(item => item.orderId === order.id),
      batchesByOrder.filter(batch => batch.orderId === order.id),
    ))
  }

  /** 投影为 CRM 端口契约：已购 SKU 去重汇总（仅标准行）与最近交付时刻 */
  private mapOrder(
    order: OrderSalesOrderEntity,
    items: OrderSalesOrderItemEntity[],
    batches: OrderFulfillmentBatchEntity[],
  ): CrmDeliveredOrderInfo {
    const summaryBySku = new Map<string, AfterSalesSkuSummaryItem>()
    for (const item of items) {
      if (item.isCustom || !item.skuId) {
        continue
      }
      const qty = toNumber(item.deliveredQty) > 0 ? toNumber(item.deliveredQty) : toNumber(item.orderedQty)
      const existing = summaryBySku.get(item.skuId)
      if (existing) {
        existing.quantity += qty
      }
      else {
        summaryBySku.set(item.skuId, {
          skuId: item.skuId,
          skuCode: item.skuCodeSnapshot ?? undefined,
          productName: item.itemName,
          quantity: qty,
          unit: item.unit,
        })
      }
    }

    const deliveredDates = batches
      .map(batch => batch.deliveredAt)
      .filter((date): date is Date => date instanceof Date)
    const deliveredAt = deliveredDates.length > 0
      ? new Date(Math.max(...deliveredDates.map(date => date.getTime())))
      : null

    return {
      orderId: order.id,
      siteId: order.siteId,
      accountId: order.accountId ?? '',
      contactId: order.contactId,
      ownerId: order.ownerId,
      isDelivered: order.fulfillmentStatus === ORDER_FULFILLMENT_STATUS.DELIVERED,
      deliveredAt,
      purchasedSkuIds: [...summaryBySku.keys()],
      purchasedSkuSummary: [...summaryBySku.values()],
    }
  }
}
