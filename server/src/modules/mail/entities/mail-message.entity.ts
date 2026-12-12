/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 邮件消息实体（mail_message）：入站与出站业务邮件的正文、方向、性质、投递状态与路由依据
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  MAIL_DELIVERY_STATUS,
  MAIL_DIRECTION,
  MAIL_MESSAGE_KIND,
} from '../mail.constants'

@Entity('mail_message')
@Index('uk_mail_msg_dedup', ['dedupFingerprint'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_mail_msg_rfc_id', ['rfcMessageId'])
@Index('idx_mail_msg_thread_time', ['threadId', 'sentOrReceivedAt'])
@Index('idx_mail_msg_site_status', ['siteId', 'deliveryStatus'])
export class MailMessageEntity extends BaseEntity {
  /** 所属业务线程 ID */
  @Column({ type: 'uuid' })
  threadId: string

  /** 经手物理邮箱 ID */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** 归属站点 ID（待归站时暂为空） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** RFC 5322 Message-ID */
  @Column({ type: 'varchar', length: 255, nullable: true })
  rfcMessageId: string | null

  /** 回复指向的 Message-ID */
  @Column({ type: 'varchar', length: 255, nullable: true })
  inReplyTo: string | null

  /** 完整 References 链路 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  referencesIds: string[]

  /** 全局去重指纹（Message-ID 或信封+内容哈希） */
  @Column({ type: 'varchar', length: 128 })
  dedupFingerprint: string

  /** 方向：1=入站，2=CRM 出站，3=外部客户端 Sent 归档 */
  @Column({ type: 'smallint', default: MAIL_DIRECTION.INBOUND })
  direction: number

  /** 性质：0=正常业务，1=自动回复，2=NDR 退信，3=自发回流 */
  @Column({ type: 'smallint', default: MAIL_MESSAGE_KIND.BUSINESS })
  messageKind: number

  /** 发件人地址（规范化小写） */
  @Column({ type: 'varchar', length: 180 })
  fromAddress: string

  /** 收件人地址数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  toAddresses: string[]

  /** 抄送人地址数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  ccAddresses: string[]

  /** 邮件主题 */
  @Column({ type: 'varchar', length: 500 })
  subject: string

  /** 纯文本正文 */
  @Column({ type: 'text', nullable: true })
  bodyText: string | null

  /** 安全清洗后 HTML 正文 */
  @Column({ type: 'text', nullable: true })
  bodyHtmlSanitized: string | null

  /** 信封匹配与投递核查依据（Delivered-To、UNKNOWN 处置记录等） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  routingEvidence: Record<string, unknown>

  /** 投递状态：0=已入站/草稿，1=排队中，2=SMTP 已接受，3=已退信，4=失败，5=UNKNOWN，6=已取消 */
  @Column({ type: 'smallint', default: MAIL_DELIVERY_STATUS.RECEIVED_OR_DRAFT })
  deliveryStatus: number

  /** 发生时刻（入站为收信时刻，出站为排定发送时刻） */
  @Column({ type: 'timestamptz' })
  sentOrReceivedAt: Date
}
