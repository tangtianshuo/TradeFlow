/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 群发收件人明细实体（mail_campaign_recipient）：逐收件人投递状态与 ESP 事件投影
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { MAIL_CAMPAIGN_RECIPIENT_STATUS } from '../mail.constants'

@Entity('mail_campaign_recipient')
@Index('idx_mail_campaign_recipient_send', ['sendId'])
@Index('idx_mail_campaign_recipient_esp_msg', ['espMessageId'])
export class MailCampaignRecipientEntity extends BaseEntity {
  /** 所属群发批次 ID */
  @Column({ type: 'uuid' })
  sendId: string

  /** 关联联系人 ID（可选，便于 Webhook 反查 CRM 归属） */
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null

  /** 收件邮箱地址（存储规范化小写形态） */
  @Column({ type: 'varchar', length: 180 })
  email: string

  /** 状态：0=待发，1=已交 ESP，2=已送达，3=硬退信，4=退订，5=抑制跳过，6=已取消 */
  @Column({ type: 'smallint', default: MAIL_CAMPAIGN_RECIPIENT_STATUS.PENDING })
  status: number

  /** ESP 返回的消息 ID（Webhook 事件反查键） */
  @Column({ type: 'varchar', length: 160, nullable: true })
  espMessageId: string | null

  /** 最近一次事件时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastEventAt: Date | null
}
