/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 一对一定向推荐任务实体（crm_recommendation_task）：记录人工审校、排队发送、撤销、抑制拦截与回复状态
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_RECOMMENDATION_STATUS, type RecommendedSkuSnapshot } from '../crm.constants'

@Entity('crm_recommendation_task')
@Index('idx_crm_rec_task_account_status', ['accountId', 'status'])
@Index('idx_crm_rec_task_contact_sent', ['contactId', 'status', 'sentAt'])
export class CrmRecommendationTaskEntity extends BaseEntity {
  /** 客户公司 ID */
  @Column({ type: 'uuid' })
  accountId: string

  /** 收件联系人 ID */
  @Column({ type: 'uuid' })
  contactId: string

  /** 推荐使用的品牌独立站 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 依据的历史订单 ID */
  @Column({ type: 'uuid', nullable: true })
  originOrderId: string | null

  /** 命中的推荐规则 ID（人工选品为 null） */
  @Column({ type: 'uuid', nullable: true })
  ruleId: string | null

  /** 人工审校确认的推荐 SKU 快照列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  recommendedSkus: RecommendedSkuSnapshot[]

  /** 推荐理由 */
  @Column({ type: 'varchar', length: 500 })
  reasonText: string

  /** 选择的品牌发信身份 ID */
  @Column({ type: 'uuid', nullable: true })
  senderIdentityId: string | null

  /** 审校确认后的邮件主题 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  emailSubject: string | null

  /** 审校确认后的邮件 HTML 正文 */
  @Column({ type: 'text', nullable: true })
  emailBodyHtml: string | null

  /** 负责销售 ID */
  @Column({ type: 'uuid' })
  ownerId: string

  /** 计划发送时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  scheduledAt: Date | null

  /** 实际关联的 Mail 发信记录 ID */
  @Column({ type: 'uuid', nullable: true })
  mailMessageId: string | null

  /** 推荐状态：0候选 1已排队 2已发送 3已回复 4暂缓 5已拒绝 6抑制跳过 7已撤销 8转复购商机 */
  @Column({ type: 'smallint', default: CRM_RECOMMENDATION_STATUS.CANDIDATE })
  status: number

  /** 被抑制拦截时的具体原因 */
  @Column({ type: 'varchar', length: 200, nullable: true })
  suppressionReason: string | null

  /** 实际发出时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null

  /** 买家回复时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  repliedAt: Date | null
}
