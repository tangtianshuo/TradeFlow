/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 实收与退款凭证实体（order_payment_receipt）：银行水单登记、逐笔锁汇快照与银行扣费
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_RECEIPT_TYPE } from '../order.constants'

@Entity('order_payment_receipt')
@Index('idx_order_payment_receipt_order', ['orderId', 'receiptType'])
export class OrderPaymentReceiptEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 凭证类型：1=客户汇入，2=退款支出 */
  @Column({ type: 'smallint', default: ORDER_RECEIPT_TYPE.INCOMING })
  receiptType: number

  /** 收款原币币种 */
  @Column({ type: 'varchar', length: 8 })
  currency: string

  /** 原币金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2 })
  originalAmount: string

  /** 银行扣费（原币） */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  bankFee: string

  /** 本位币 */
  @Column({ type: 'varchar', length: 8 })
  baseCurrency: string

  /** 锁定汇率（原币 → 本位币） */
  @Column({ type: 'numeric', precision: 16, scale: 6 })
  fxRate: string

  /** 锁汇方向串 */
  @Column({ type: 'varchar', length: 24 })
  rateDirection: string

  /** 折算本位币金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2 })
  baseAmount: string

  /** 汇率锁定时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  fxLockedAt: Date | null

  /** 到账时刻 */
  @Column({ type: 'timestamptz' })
  receivedAt: Date

  /** 银行水单/凭证私有存储键 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  voucherStorageKey: string | null

  /** 财务确认人 */
  @Column({ type: 'uuid' })
  verifiedBy: string
}
