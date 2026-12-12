/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批次行明细实体（order_fulfillment_item）：批次对订单行的实际出货数量拆分
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('order_fulfillment_item')
@Index('idx_order_fulfill_item_batch', ['batchId'])
@Index('idx_order_fulfill_item_order_item', ['orderItemId'])
export class OrderFulfillmentItemEntity extends BaseEntity {
  /** 所属履约批次 ID（逻辑外键 order_fulfillment_batch.id） */
  @Column({ type: 'uuid' })
  batchId: string

  /** 目标订单行 ID（逻辑外键 order_sales_order_item.id） */
  @Column({ type: 'uuid' })
  orderItemId: string

  /** 本批出货数量 */
  @Column({ type: 'numeric', precision: 14, scale: 4 })
  shippedQty: string
}
