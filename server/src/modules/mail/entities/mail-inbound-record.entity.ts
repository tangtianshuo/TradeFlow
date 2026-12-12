/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 跨箱副本收件记录实体（mail_inbound_record）：同一邮件在多个物理邮箱/文件夹出现时的副本登记
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_inbound_record')
@Index('idx_mail_inbound_mailbox_uid', ['mailboxId', 'uid'])
@Index('idx_mail_inbound_message', ['messageId'])
export class MailInboundRecordEntity extends BaseEntity {
  /** 指向已落库的邮件消息 ID */
  @Column({ type: 'uuid' })
  messageId: string

  /** 出现该副本的物理邮箱 ID */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** 出现该副本的 IMAP 文件夹名 */
  @Column({ type: 'varchar', length: 80 })
  folderName: string

  /** 该副本在文件夹中的 UID（bigint 经驱动读出为 string） */
  @Column({ type: 'bigint' })
  uid: string

  /** 信封收件地址数组（Delivered-To / To / Cc 快照） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  envelopeTo: string[]

  /** 副本收件时刻 */
  @Column({ type: 'timestamptz' })
  receivedAt: Date
}
