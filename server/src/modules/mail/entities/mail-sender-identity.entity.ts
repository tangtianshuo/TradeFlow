/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点品牌发信身份实体（mail_sender_identity）：对外可见的 From 与 Reply-To 可信发信身份
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_sender_identity')
@Index('uk_mail_sender_site_from', ['siteId', 'fromEmail'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_mail_sender_mailbox', ['mailboxId'])
export class MailSenderIdentityEntity extends BaseEntity {
  /** 归属站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 经手物理邮箱 ID（实际出站 SMTP 通道） */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** 对外展示名称（如「Brand-A 外贸销售部」） */
  @Column({ type: 'varchar', length: 100 })
  displayName: string

  /** From 地址（存储规范化小写形态） */
  @Column({ type: 'varchar', length: 160 })
  fromEmail: string

  /** Reply-To 地址（买家回信路由到该可信业务邮箱） */
  @Column({ type: 'varchar', length: 160 })
  replyToEmail: string

  /** 是否站点默认发信身份 */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean

  /** 是否已完成连通性验证（未验证身份不用于品牌发信） */
  @Column({ type: 'boolean', default: false })
  isVerified: boolean
}
