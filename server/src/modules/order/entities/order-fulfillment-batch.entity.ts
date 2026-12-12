/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 履约批次实体（order_fulfillment_batch）：分批备货/验货/出货/交付与交付凭证
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_BATCH_STATUS } from '../order.constants'

@Entity('order_fulfillment_batch')
@Index('uk_order_fulfill_batch_no', ['orderId', 'batchNo'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_order_fulfill_batch_status', ['orderId', 'status'])
export class OrderFulfillmentBatchEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 批次号（订单内从 1 递增） */
  @Column({ type: 'integer' })
  batchNo: number

  /** 计划出货日期（date） */
  @Column({ type: 'date', nullable: true })
  plannedShipDate: string | null

  /** 实际出货日期（date） */
  @Column({ type: 'date', nullable: true })
  actualShipDate: string | null

  /** 实际交付时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null

  /** 承运人/物流商名称 */
  @Column({ type: 'varchar', length: 100, nullable: true })
  carrierName: string | null

  /** 运单号 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  trackingNo: string | null

  /** 批次状态：0=备货中，1=验货完成，2=已出货，3=已交付，4=异常延期 */
  @Column({ type: 'smallint', default: ORDER_BATCH_STATUS.PREPARING })
  status: number

  /** 交付凭证私有存储键 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  deliveryProofKey: string | null

  /** 异常延期原因 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  delayReason: string | null
}
