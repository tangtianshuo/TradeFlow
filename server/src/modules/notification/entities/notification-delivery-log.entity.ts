/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 外部推送投递与异常记录实体（notification_delivery_log）：记录发送成功、跳过、未映射与失败详情
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { NOTIFICATION_DELIVERY_STATUS } from '../notification.constants'

@Entity('notification_delivery_log')
@Index('idx_notify_log_status_time', ['status', 'createTime'])
@Index('idx_notify_log_biz', ['bizType', 'bizId'])
export class NotificationDeliveryLogEntity extends BaseEntity {
  /** 关联站内通知 ID（逻辑外键 -> notification_inapp_message.id，测试推送时为空） */
  @Column({ type: 'uuid', nullable: true })
  inappMessageId: string | null

  /** 目标系统用户 ID（逻辑外键 -> system_users.id） */
  @Column({ type: 'uuid' })
  recipientUserId: string

  /** 当时解析出的企微 UserID */
  @Column({ type: 'varchar', length: 64, nullable: true })
  wecomUserId: string | null

  /** 提醒事件类型 */
  @Column({ type: 'varchar', length: 48 })
  eventType: string

  /** 业务类型 */
  @Column({ type: 'varchar', length: 32 })
  bizType: string

  /** 业务对象 ID */
  @Column({ type: 'uuid' })
  bizId: string

  /** 推送幂等键 */
  @Column({ type: 'varchar', length: 160 })
  idempotencyKey: string

  /** 投递状态：0=排队，1=发送成功，2=失效跳过，3=未映射停用，4=发送失败 */
  @Column({ type: 'smallint', default: NOTIFICATION_DELIVERY_STATUS.QUEUED })
  status: number

  /** 企微错误码 */
  @Column({ type: 'varchar', length: 32, nullable: true })
  errorCode: string | null

  /** 失败或跳过原因 */
  @Column({ type: 'text', nullable: true })
  errorMessage: string | null

  /** 成功送达时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null
}
