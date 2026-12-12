/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 改单变更审批实体（order_change_record）：数量/交期/取消/退款变更差异留痕与审批结果
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  ORDER_CHANGE_APPROVAL_STATUS,
  ORDER_CHANGE_TYPE,
} from '../order.constants'

@Entity('order_change_record')
@Index('idx_order_change_record_order', ['orderId', 'approvalStatus'])
export class OrderChangeRecordEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 改单类型：1=数量金额，2=交期，3=取消，4=退款 */
  @Column({ type: 'smallint', default: ORDER_CHANGE_TYPE.AMOUNT_QTY })
  changeType: number

  /** 前后差异快照（变更字段、原值/新值、影响范围） */
  @Column({ type: 'jsonb' })
  diffSnapshot: Record<string, unknown>

  /** 变更原因 */
  @Column({ type: 'varchar', length: 500 })
  reason: string

  /** 审批状态：0=待批，1=已批准生效，2=已驳回 */
  @Column({ type: 'smallint', default: ORDER_CHANGE_APPROVAL_STATUS.PENDING })
  approvalStatus: number

  /** 审批人 */
  @Column({ type: 'uuid', nullable: true })
  approvedBy: string | null

  /** 审批意见 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  approvalComment: string | null
}
