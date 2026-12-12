/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 订单冻结成交行实体（order_sales_order_item）：转单事务内从报价行冻结的成交快照
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('order_sales_order_item')
@Index('idx_order_sales_item_order', ['orderId'])
@Index('idx_order_sales_item_quote_item', ['quoteItemId'])
export class OrderSalesOrderItemEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 源报价明细行 ID（逻辑外键 order_quote_item.id） */
  @Column({ type: 'uuid' })
  quoteItemId: string

  /** 是否非标 OEM 行 */
  @Column({ type: 'boolean' })
  isCustom: boolean

  /** 标准 SKU ID（仅标准行） */
  @Column({ type: 'uuid', nullable: true })
  skuId: string | null

  /** 锁定的 SKU 版本快照 ID（仅标准行） */
  @Column({ type: 'uuid', nullable: true })
  skuVersionId: string | null

  /** 成交时 SKU 编码快照 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  skuCodeSnapshot: string | null

  /** 成交品名 */
  @Column({ type: 'varchar', length: 200 })
  itemName: string

  /** 成交规格快照 */
  @Column({ type: 'jsonb', nullable: true })
  specSnapshot: Record<string, unknown> | null

  /** 计量单位 */
  @Column({ type: 'varchar', length: 32 })
  unit: string

  /** 订单数量 */
  @Column({ type: 'numeric', precision: 14, scale: 4 })
  orderedQty: string

  /** 累计已交付数量（分批出货汇总投影） */
  @Column({ type: 'numeric', precision: 14, scale: 4, default: 0 })
  deliveredQty: string

  /** 成交单价 */
  @Column({ type: 'numeric', precision: 14, scale: 4 })
  unitPrice: string

  /** 成交行金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  lineAmount: string
}
