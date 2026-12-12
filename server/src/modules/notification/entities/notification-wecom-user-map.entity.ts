/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 员工企微 UserID 映射实体（notification_wecom_user_map）：双向唯一绑定系统用户与企微成员
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { NOTIFICATION_WECOM_VERIFY_STATUS } from '../notification.constants'

@Entity('notification_wecom_user_map')
@Index('uk_notify_wecom_sys_user', ['userId'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uk_notify_wecom_wx_user', ['wecomUserId'], { unique: true, where: 'deleted_at IS NULL' })
export class NotificationWecomUserMapEntity extends BaseEntity {
  /** 系统用户 ID（逻辑外键 -> system_users.id） */
  @Column({ type: 'uuid' })
  userId: string

  /** 企微通讯录成员 UserID */
  @Column({ type: 'varchar', length: 64 })
  wecomUserId: string

  /** 验证状态：0=未测试，1=测试通过，2=推送失败/不在可见范围 */
  @Column({ type: 'smallint', default: NOTIFICATION_WECOM_VERIFY_STATUS.UNVERIFIED })
  verifyStatus: number

  /** 最近验证时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastVerifiedAt: Date | null
}
