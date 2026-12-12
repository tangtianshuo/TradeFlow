/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 买家确认记录实体（order_buyer_confirmation）：邮件回复/回签 PI/线下凭证登记与旧版复核状态
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  ORDER_CONFIRMATION_EVIDENCE_TYPE,
  ORDER_CONFIRMATION_REVIEW_STATUS,
} from '../order.constants'

@Entity('order_buyer_confirmation')
@Index('idx_order_buyer_confirmation_quote', ['quoteId', 'reviewStatus'])
export class OrderBuyerConfirmationEntity extends BaseEntity {
  /** 确认目标报价版本 ID（逻辑外键 order_quote.id） */
  @Column({ type: 'uuid' })
  quoteId: string

  /** 凭证类型：1=邮件回复，2=回签 PI 附件，3=线下凭证 */
  @Column({ type: 'smallint', default: ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY })
  evidenceType: number

  /** 关联邮件消息 ID（邮件回复凭证，可空） */
  @Column({ type: 'uuid', nullable: true })
  mailMessageId: string | null

  /** 凭证附件私有存储键（回签 PI / 线下凭证扫描件，可空） */
  @Column({ type: 'varchar', length: 300, nullable: true })
  evidenceStorageKey: string | null

  /** 是否需主管复核（旧版/过期/撤回版本确认时为 true） */
  @Column({ type: 'boolean', default: false })
  requiresManagerReview: boolean

  /** 复核主管用户 ID（无需复核时为 null） */
  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string | null

  /** 复核状态：0=无需/已通过，1=待复核，2=复核通过，3=复核驳回 */
  @Column({ type: 'smallint', default: ORDER_CONFIRMATION_REVIEW_STATUS.PASSED })
  reviewStatus: number

  /** 复核意见 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  reviewComment: string | null

  /** 买家确认时刻 */
  @Column({ type: 'timestamptz' })
  confirmedAt: Date
}
