/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: IMAP 增量同步游标实体（mail_folder_cursor）：按物理邮箱与文件夹记录 UIDVALIDITY 与 last_uid
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_folder_cursor')
@Index('uk_mail_cursor_mailbox_folder', ['mailboxId', 'folderName'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class MailFolderCursorEntity extends BaseEntity {
  /** 所属物理邮箱 ID */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** IMAP 文件夹名（INBOX / Sent 等） */
  @Column({ type: 'varchar', length: 80 })
  folderName: string

  /** 服务端 UIDVALIDITY（bigint 经驱动读出为 string） */
  @Column({ type: 'bigint' })
  uidValidity: string

  /** 已持久化推进的最大 UID（先落库后推进，下轮同步自 last_uid + 1 拉取） */
  @Column({ type: 'bigint', default: '0' })
  lastUid: string

  /** 最近一次轮询时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastPolledAt: Date | null
}
