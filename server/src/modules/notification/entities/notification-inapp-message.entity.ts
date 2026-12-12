/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站内待办与提醒消息实体（notification_inapp_message）：内部提醒第一真相源
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('notification_inapp_message')
@Index('idx_notify_inapp_user_read', ['recipientUserId', 'isRead', 'createTime'])
export class NotificationInappMessageEntity extends BaseEntity {
  /** 接收人用户 ID（逻辑外键 -> system_users.id） */
  @Column({ type: 'uuid' })
  recipientUserId: string

  /** 关联站点 ID（逻辑外键 -> cms_site.id，可空） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** 事件类型（如 INQUIRY_ASSIGNED / INQUIRY_REASSIGNED / SLA_ACCEPT_WARN / SLA_REPLY_OVERDUE） */
  @Column({ type: 'varchar', length: 48 })
  eventType: string

  /** 业务对象类型（CRM_INQUIRY / CRM_OPPORTUNITY / ORDER） */
  @Column({ type: 'varchar', length: 32 })
  bizType: string

  /** 业务主键 ID */
  @Column({ type: 'uuid' })
  bizId: string

  /** 脱敏标题（禁止含敏感详情） */
  @Column({ type: 'varchar', length: 200 })
  title: string

  /** 简要说明（禁止含客户邮箱/电话/报价金额） */
  @Column({ type: 'varchar', length: 500 })
  summary: string

  /** 前端路由相对路径（如 /crm/inquiries/{id}） */
  @Column({ type: 'varchar', length: 255 })
  deepLinkPath: string

  /** 关联截止时间 */
  @Column({ type: 'timestamptz', nullable: true })
  dueAt: Date | null

  /** 已读标记 */
  @Column({ type: 'boolean', default: false })
  isRead: boolean

  /** 阅读时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null
}
