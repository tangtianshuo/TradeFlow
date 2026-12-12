/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 待归站歧义队列实体（mail_unassigned_queue）：多别名歧义/转发不明入站与客户端 Sent 待确认清单
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  MAIL_UNASSIGNED_QUEUE_TYPE,
  MAIL_UNASSIGNED_STATUS,
} from '../mail.constants'

@Entity('mail_unassigned_queue')
@Index('uk_mail_unassigned_message', ['messageId'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_mail_unassigned_status', ['status', 'createTime'])
export class MailUnassignedQueueEntity extends BaseEntity {
  /** 指向邮件消息 ID（Sent 待确认邮件先落元数据再入队，恒非空） */
  @Column({ type: 'uuid' })
  messageId: string

  /** 经手物理邮箱 ID */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** 队列类型：1=入站待归站，2=客户端 Sent 待确认（ADR-06） */
  @Column({ type: 'smallint', default: MAIL_UNASSIGNED_QUEUE_TYPE.UNASSIGNED_INBOUND })
  queueType: number

  /** 摘要发件人地址（规范化小写） */
  @Column({ type: 'varchar', length: 180, default: '' })
  fromAddress: string

  /** 摘要收件地址数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  toAddresses: string[]

  /** 摘要主题 */
  @Column({ type: 'varchar', length: 500, default: '' })
  subject: string

  /** 待归站原因（歧义 / 转发不明 / Sent 待确认等） */
  @Column({ type: 'varchar', length: 200 })
  reason: string

  /** 候选站点 ID 数组（歧义时供人工裁决） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  candidateSiteIds: string[]

  /** 状态：0=待认领，1=已归站转 CRM，2=已忽略 */
  @Column({ type: 'smallint', default: MAIL_UNASSIGNED_STATUS.PENDING })
  status: number

  /** 人工归站后的站点 ID */
  @Column({ type: 'uuid', nullable: true })
  resolvedSiteId: string | null

  /** 处理人用户 ID */
  @Column({ type: 'uuid', nullable: true })
  resolvedBy: string | null

  /** 处理时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null

  /** 原始收信时刻（列表展示） */
  @Column({ type: 'timestamptz', nullable: true })
  receivedAt: Date | null
}
