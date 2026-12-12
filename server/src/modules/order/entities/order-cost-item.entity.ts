/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 订单成本明细实体（order_cost_item）：预估成本与财务确认成本分离，逐笔锁汇折算
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_COST_CATEGORY, ORDER_COST_STAGE } from '../order.constants'

@Entity('order_cost_item')
@Index('idx_order_cost_item_order_stage', ['orderId', 'costStage'])
export class OrderCostItemEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 成本阶段：1=预估成本，2=财务确认成本 */
  @Column({ type: 'smallint', default: ORDER_COST_STAGE.ESTIMATED })
  costStage: number

  /** 成本分类：1=工厂采购，2=头程物流，3=报关单证，4=业务佣金，5=其他 */
  @Column({ type: 'smallint', default: ORDER_COST_CATEGORY.PROCUREMENT })
  costCategory: number

  /** 供应商/承运商名称 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  vendorName: string | null

  /** 成本原币币种 */
  @Column({ type: 'varchar', length: 8 })
  currency: string

  /** 原币金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2 })
  originalAmount: string

  /** 本位币 */
  @Column({ type: 'varchar', length: 8 })
  baseCurrency: string

  /** 锁定汇率 */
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

  /** 备注 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  remark: string | null
}
