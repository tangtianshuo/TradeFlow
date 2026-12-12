/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: ESP Webhook 事件日志实体（mail_esp_webhook_event）：验签后的事件流全量记录与乱序幂等键
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_esp_webhook_event')
@Index('uk_mail_esp_event_external', ['providerCode', 'externalEventId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_mail_esp_event_email', ['email'])
export class MailEspWebhookEventEntity extends BaseEntity {
  /** ESP 提供商代码 */
  @Column({ type: 'varchar', length: 40 })
  providerCode: string

  /** ESP 事件唯一 ID（提供商侧保证，缺失时以内容摘要兜底） */
  @Column({ type: 'varchar', length: 160 })
  externalEventId: string

  /** 事件类型（PROCESSED / DELIVERED / BOUNCE / UNSUBSCRIBE / SPAM_COMPLAINT 等） */
  @Column({ type: 'varchar', length: 40 })
  eventType: string

  /** 关联邮箱地址（规范化小写） */
  @Column({ type: 'varchar', length: 180, default: '' })
  email: string

  /** 原始事件载荷 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  rawPayload: Record<string, unknown>

  /** ESP 侧事件发生时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  occurredAt: Date | null
}
