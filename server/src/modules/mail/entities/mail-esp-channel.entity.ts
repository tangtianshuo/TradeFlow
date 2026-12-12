/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立子域名 ESP 通道配置实体（mail_esp_channel）：群发专用第三方通道与 AES-256-GCM 加密密钥
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_esp_channel')
@Index('uk_mail_esp_channel_provider', ['providerCode'], { unique: true, where: 'deleted_at IS NULL' })
export class MailEspChannelEntity extends BaseEntity {
  /** 通道名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** ESP 提供商代码（如 sendgrid / mailgun，同时用于 Webhook 回调路由） */
  @Column({ type: 'varchar', length: 40 })
  providerCode: string

  /** 独立发信子域名（如 news.brand.com，须已配置 SPF/DKIM/DMARC） */
  @Column({ type: 'varchar', length: 160 })
  sendingDomain: string

  /** 群发 From 地址 */
  @Column({ type: 'varchar', length: 160 })
  fromEmail: string

  /** 受控业务 Reply-To 地址（买家回信进入 IMAP 受理流程） */
  @Column({ type: 'varchar', length: 160 })
  replyToEmail: string

  /** ESP API Key 的 AES-256-GCM 密文 */
  @Column({ type: 'text' })
  apiKeyEncrypted: string

  /** Webhook 验签密钥的 AES-256-GCM 密文 */
  @Column({ type: 'text' })
  webhookSecretEncrypted: string

  /** 单日投递上限（0=不限制） */
  @Column({ type: 'int', default: 0 })
  dailyLimit: number

  /** 启用开关 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
