/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件私有附件实体（mail_attachment）：落私有存储并经异步扫描通过后方可受控下载
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { MAIL_ATTACHMENT_SCAN_STATUS } from '../mail.constants'

@Entity('mail_attachment')
@Index('idx_mail_attachment_message', ['messageId'])
@Index('idx_mail_attachment_key', ['storageKey'])
export class MailAttachmentEntity extends BaseEntity {
  /** 所属邮件消息 ID */
  @Column({ type: 'uuid' })
  messageId: string

  /** 所属站点 ID（待归站时暂为空） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** 原始文件名 */
  @Column({ type: 'varchar', length: 200 })
  fileName: string

  /** 私有对象存储键（private/mail/attachments/{siteId}/{messageId}/{attId}） */
  @Column({ type: 'varchar', length: 300 })
  storageKey: string

  /** MIME 类型 */
  @Column({ type: 'varchar', length: 100, nullable: true })
  mimeType: string | null

  /** 文件大小（字节，bigint 经驱动读出为 string） */
  @Column({ type: 'bigint' })
  fileSize: string

  /** 安全扫描状态：0=待扫描，1=安全，2=隔离 */
  @Column({ type: 'smallint', default: MAIL_ATTACHMENT_SCAN_STATUS.PENDING })
  scanStatus: number
}
