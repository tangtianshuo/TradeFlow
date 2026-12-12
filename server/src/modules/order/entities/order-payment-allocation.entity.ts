/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 收款核销分配实体（order_payment_allocation）：一笔收款分摊核销多个应收节点的分配明细
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('order_payment_allocation')
@Index('idx_order_payment_allocation_receipt', ['receiptId'])
@Index('idx_order_payment_allocation_plan', ['planId'])
export class OrderPaymentAllocationEntity extends BaseEntity {
  /** 所属实收凭证 ID（逻辑外键 order_payment_receipt.id） */
  @Column({ type: 'uuid' })
  receiptId: string

  /** 目标应收节点 ID（逻辑外键 order_receivable_plan.id） */
  @Column({ type: 'uuid' })
  planId: string

  /** 本次分配核销金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2 })
  allocatedAmount: string
}
