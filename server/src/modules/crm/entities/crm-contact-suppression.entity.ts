/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 联系人营销偏好与拒绝抑制实体（crm_contact_suppression）：承载明确拒绝推荐与冷静期抑制规则
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_CONTACT_SUPPRESSION_TYPE } from '../crm.constants'

@Entity('crm_contact_suppression')
@Index('idx_crm_contact_suppression_contact', ['contactId', 'suppressionType'])
@Index('idx_crm_contact_suppression_email', ['email'])
export class CrmContactSuppressionEntity extends BaseEntity {
  /** 联系人 ID */
  @Column({ type: 'uuid' })
  contactId: string

  /** 归一化联系人邮箱 */
  @Column({ type: 'varchar', length: 180 })
  email: string

  /** 抑制类型：1=明确拒绝推荐，2=频次冷静期 */
  @Column({ type: 'smallint', default: CRM_CONTACT_SUPPRESSION_TYPE.REJECTED })
  suppressionType: number

  /** 抑制作用范围（如 ALL 或品类编码） */
  @Column({ type: 'varchar', length: 64, default: 'ALL' })
  scope: string

  /** 抑制到期时刻（永久拒绝为 null） */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null

  /** 抑制原因 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  reason: string | null
}
