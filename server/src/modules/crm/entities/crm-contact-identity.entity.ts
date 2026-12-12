/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 联系人渠道身份映射实体（crm_contact_identity）：非共享邮箱在有效行内唯一防重
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_contact_identity')
@Index('uk_crm_identity_type_val', ['identityType', 'identityValue'], {
  unique: true,
  where: 'deleted_at IS NULL AND is_shared_mailbox = false',
})
@Index('idx_crm_identity_contact', ['contactId'])
export class CrmContactIdentityEntity extends BaseEntity {
  /** 所属联系人（逻辑外键 crm_contact.id） */
  @Column({ type: 'uuid' })
  contactId: string

  /** 身份类型：1=EMAIL，2=WHATSAPP，3=PHONE，4=SOCIAL */
  @Column({ type: 'smallint' })
  identityType: number

  /** 身份值（小写/紧凑归一化） */
  @Column({ type: 'varchar', length: 180 })
  identityValue: string

  /** 是否企业公共共享邮箱（如 info@ / purchasing@） */
  @Column({ type: 'boolean', default: false })
  isSharedMailbox: boolean

  /** 是否已核验 */
  @Column({ type: 'boolean', default: false })
  verified: boolean
}
