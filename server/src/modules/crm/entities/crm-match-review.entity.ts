/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 去重匹配与跨站争议审核队列实体（crm_match_review）：隔离共享邮箱歧义与跨站撞单明细
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_MATCH_REVIEW_STATUS } from '../crm.constants'

@Entity('crm_match_review')
@Index('idx_crm_match_review_status', ['status', 'inquiryId'])
export class CrmMatchReviewEntity extends BaseEntity {
  /** 待裁决询盘 ID */
  @Column({ type: 'uuid' })
  inquiryId: string

  /** 审核类型：1=共享邮箱/身份歧义，2=跨站撞单争议 */
  @Column({ type: 'smallint' })
  reviewType: number

  /** 候选客户 ID 列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  candidateAccountIds: string[]

  /** 候选联系人 ID 列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  candidateContactIds: string[]

  /** 状态：0=待裁决，1=已归并，2=已建新 */
  @Column({ type: 'smallint', default: CRM_MATCH_REVIEW_STATUS.PENDING })
  status: number

  /** 裁决人 ID */
  @Column({ type: 'uuid', nullable: true })
  resolvedBy: string | null

  /** 裁决时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null

  /** 裁决理由备注 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  decisionNote: string | null
}
