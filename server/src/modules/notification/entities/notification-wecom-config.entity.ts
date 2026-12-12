/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 企业微信自建应用配置实体（notification_wecom_config）：AES-256-GCM 密文存储 Secret
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { NOTIFICATION_WECOM_HEALTH_STATUS } from '../notification.constants'

@Entity('notification_wecom_config')
@Index('uk_notify_wecom_agent', ['corpId', 'agentId'], { unique: true, where: 'deleted_at IS NULL' })
export class NotificationWecomConfigEntity extends BaseEntity {
  /** 渠道名称 */
  @Column({ type: 'varchar', length: 80 })
  name: string

  /** 企业微信 CorpID */
  @Column({ type: 'varchar', length: 80 })
  corpId: string

  /** 自建应用 AgentId */
  @Column({ type: 'varchar', length: 32 })
  agentId: string

  /** 应用 Secret AES-256-GCM 密文 */
  @Column({ type: 'text' })
  secretEncrypted: string

  /** 后台访问域名（用于生成移动端鉴权深链） */
  @Column({ type: 'varchar', length: 255 })
  adminBaseUrl: string

  /** 应用可见范围配置说明 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  visibleScopeNote: string | null

  /** 启用开关 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean

  /** 健康状态：0=待验，1=正常，2=失败告警 */
  @Column({ type: 'smallint', default: NOTIFICATION_WECOM_HEALTH_STATUS.PENDING })
  healthStatus: number

  /** 最近一次推送失败详情 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null
}
