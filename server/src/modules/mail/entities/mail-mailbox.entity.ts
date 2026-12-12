/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 物理邮箱配置实体（mail_mailbox）：IMAP/SMTP 连接参数与 AES-256-GCM 加密凭据、健康状态与同步游标概览
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { MAIL_HEALTH_STATUS } from '../mail.constants'

@Entity('mail_mailbox')
@Index('uk_mail_mailbox_address', ['emailAddress'], { unique: true, where: 'deleted_at IS NULL' })
export class MailMailboxEntity extends BaseEntity {
  /** 邮箱展示名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** 邮箱地址（存储规范化小写形态，启用中软删不占位） */
  @Column({ type: 'varchar', length: 160 })
  emailAddress: string

  /** IMAP 服务器地址 */
  @Column({ type: 'varchar', length: 160 })
  imapHost: string

  /** IMAP 端口 */
  @Column({ type: 'int', default: 993 })
  imapPort: number

  /** IMAP 是否启用 TLS */
  @Column({ type: 'boolean', default: true })
  imapTls: boolean

  /** SMTP 服务器地址 */
  @Column({ type: 'varchar', length: 160 })
  smtpHost: string

  /** SMTP 端口 */
  @Column({ type: 'int', default: 465 })
  smtpPort: number

  /** SMTP 是否启用 TLS */
  @Column({ type: 'boolean', default: true })
  smtpTls: boolean

  /** 登录账号（通常为完整邮箱地址） */
  @Column({ type: 'varchar', length: 160 })
  username: string

  /** 登录密码或 OAuth Token 的 AES-256-GCM 密文（任何接口与日志绝不明文输出） */
  @Column({ type: 'text' })
  credentialsEncrypted: string

  /** 是否同步外部客户端 Sent 文件夹（ADR-06 有限归档） */
  @Column({ type: 'boolean', default: true })
  syncSentEnabled: boolean

  /** 首次接入或 UIDVALIDITY 变更后的回溯窗口天数 */
  @Column({ type: 'int', default: 7 })
  initialLookbackDays: number

  /** 健康状态：0=待检，1=正常，2=凭据错，3=限额或超时 */
  @Column({ type: 'smallint', default: MAIL_HEALTH_STATUS.PENDING })
  healthStatus: number

  /** 连续失败次数（凭据隔离判定依据） */
  @Column({ type: 'int', default: 0 })
  consecutiveErrors: number

  /** 最近一次成功增量同步时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null

  /** 最近一次错误详情 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 启用开关（停用后不参与收发与同步） */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
