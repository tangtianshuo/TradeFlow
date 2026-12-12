/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 应收计划实体（order_receivable_plan）：按条款拆分的定金/发货款/尾款节点与到期日
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_RECEIVABLE_STATUS } from '../order.constants'

@Entity('order_receivable_plan')
@Index('idx_order_receivable_plan_order', ['orderId', 'status'])
@Index('idx_order_receivable_plan_batch', ['batchId'])
export class OrderReceivablePlanEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 节点名称（如「30% 定金」「发货款」「尾款」） */
  @Column({ type: 'varchar', length: 64 })
  phaseName: string

  /** 关联履约批次 ID（按批到账门槛时关联，可空） */
  @Column({ type: 'uuid', nullable: true })
  batchId: string | null

  /** 到期日（date） */
  @Column({ type: 'date' })
  dueDate: string

  /** 应收币种 */
  @Column({ type: 'varchar', length: 8 })
  currency: string

  /** 应收金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2 })
  expectedAmount: string

  /** 已核销金额 */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  allocatedAmount: string

  /** 节点状态：0=待收，1=部分核销，2=已结清，3=已逾期 */
  @Column({ type: 'smallint', default: ORDER_RECEIVABLE_STATUS.PENDING })
  status: number
}
