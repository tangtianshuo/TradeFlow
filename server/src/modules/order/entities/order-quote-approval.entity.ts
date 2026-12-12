/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 异常报价审批实体（order_quote_approval）：低毛利率/超额折扣等待主管审批记录
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_QUOTE_APPROVAL_STATUS } from '../order.constants'

@Entity('order_quote_approval')
@Index('idx_order_quote_approval_quote', ['quoteId', 'status'])
export class OrderQuoteApprovalEntity extends BaseEntity {
  /** 所属报价版本 ID（逻辑外键 order_quote.id） */
  @Column({ type: 'uuid' })
  quoteId: string

  /** 触发原因（如「预估毛利率 8% 低于阈值 15%」或销售主动说明） */
  @Column({ type: 'varchar', length: 255 })
  triggerReason: string

  /** 审批人（主管用户 ID，待批时为 null） */
  @Column({ type: 'uuid', nullable: true })
  approverId: string | null

  /** 审批状态：0=待批，1=通过，2=驳回 */
  @Column({ type: 'smallint', default: ORDER_QUOTE_APPROVAL_STATUS.PENDING })
  status: number

  /** 审批意见 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  comment: string | null

  /** 审批决定时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null
}
