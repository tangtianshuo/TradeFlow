/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 销售主订单实体（order_sales_order）：履约/收款/单证三维状态分离 + 成交锁汇快照
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  ORDER_DOCUMENT_STATUS,
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_RELEASE_GATE_MODE,
} from '../order.constants'

@Entity('order_sales_order')
@Index('uk_order_sales_no', ['orderNo'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uk_order_sales_confirmed_quote', ['sourceQuoteId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_order_sales_site_status', ['siteId', 'orderStatus'])
@Index('idx_order_sales_account', ['accountId'])
export class OrderSalesOrderEntity extends BaseEntity {
  /** 销售订单编号（如 SO-20261211-XXXXXX） */
  @Column({ type: 'varchar', length: 36 })
  orderNo: string

  /** 源报价版本 ID（部分唯一：同一报价并发/重复转单仅生成一张主订单） */
  @Column({ type: 'uuid' })
  sourceQuoteId: string

  /** 所属站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 来源商机 ID（转单成功后商机置为成交） */
  @Column({ type: 'uuid' })
  opportunityId: string

  /** 买家客户 ID */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 收货联系人 ID */
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null

  /** 销售负责人 */
  @Column({ type: 'uuid' })
  ownerId: string

  /** 跟单负责人 */
  @Column({ type: 'uuid', nullable: true })
  merchandiserId: string | null

  /** 财务负责人 */
  @Column({ type: 'uuid', nullable: true })
  financeId: string | null

  /** 订单原币币种 */
  @Column({ type: 'varchar', length: 8 })
  currency: string

  /** 本位币（锁汇折算基准） */
  @Column({ type: 'varchar', length: 8 })
  baseCurrency: string

  /** 成交锁定汇率（原币 → 本位币） */
  @Column({ type: 'numeric', precision: 16, scale: 6, default: 1 })
  fxRate: string

  /** 锁汇方向串（如 `1 USD = 7.150000 CNY`） */
  @Column({ type: 'varchar', length: 24 })
  rateDirection: string

  /** 汇率锁定时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  fxLockedAt: Date | null

  /** 订单原币总额（成交行冻结快照合计） */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  totalAmount: string

  /** 订单本位币总额 */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  totalBaseAmount: string

  /** 累计实收本位币金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  paidAmount: string

  /** 累计退款本位币金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  refundedAmount: string

  /** 放单资金门槛：0=无门槛，1=全款核销后放单，2=按批到账后放单 */
  @Column({ type: 'smallint', default: ORDER_RELEASE_GATE_MODE.NONE })
  releaseGateMode: number

  /** 履约状态：0=待履约，1=部分履约，2=已交付 */
  @Column({ type: 'smallint', default: ORDER_FULFILLMENT_STATUS.PENDING })
  fulfillmentStatus: number

  /** 收款状态：0=未收，1=部分到账，2=已核销，3=有退款 */
  @Column({ type: 'smallint', default: ORDER_PAYMENT_STATUS.UNPAID })
  paymentStatus: number

  /** 单证状态：0=待补，1=待放单，2=已放单 */
  @Column({ type: 'smallint', default: ORDER_DOCUMENT_STATUS.PENDING_DOCS })
  documentStatus: number

  /** 订单主状态：0=进行中，1=已结案，2=已取消 */
  @Column({ type: 'smallint', default: ORDER_MAIN_STATUS.IN_PROGRESS })
  orderStatus: number

  /** 关单时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null
}
