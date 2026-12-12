/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户联系人实体（crm_contact）：支持先有联系人后补齐公司档案的 B2B 客户关系
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_contact')
@Index('idx_crm_contact_account', ['accountId'])
@Index('idx_crm_contact_email', ['primaryEmail'])
export class CrmContactEntity extends BaseEntity {
  /** 所属客户公司 ID（可空，先建联系人后补公司） */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 联系人全名 */
  @Column({ type: 'varchar', length: 120 })
  fullName: string

  /** 职位 */
  @Column({ type: 'varchar', length: 80, nullable: true })
  jobTitle: string | null

  /** 主邮箱（小写归一化） */
  @Column({ type: 'varchar', length: 160, nullable: true })
  primaryEmail: string | null

  /** 联系电话 */
  @Column({ type: 'varchar', length: 40, nullable: true })
  phone: string | null

  /** 偏好语种 */
  @Column({ type: 'varchar', length: 16, nullable: true })
  locale: string | null

  /** 联系人负责人 */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 是否企业主联系人 */
  @Column({ type: 'boolean', default: false })
  isPrimary: boolean
}
