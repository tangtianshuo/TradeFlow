/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点 SLA 策略实体（crm_sla_policy）：按站配置接单时限、首复时限、临期预警与超时自动改派策略
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_sla_policy')
@Index('uk_crm_sla_policy_site', ['siteId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CrmSlaPolicyEntity extends BaseEntity {
  /** 站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 接单 SLA 时长（工作分钟） */
  @Column({ type: 'integer', default: 60 })
  acceptTimeoutMinutes: number

  /** 首次人工回复 SLA 时长（工作分钟） */
  @Column({ type: 'integer', default: 240 })
  firstReplyTimeoutMinutes: number

  /** 临期提前预警分钟数 */
  @Column({ type: 'integer', default: 15 })
  warnBeforeMinutes: number

  /** 接单超时是否自动改派或释放公海 */
  @Column({ type: 'boolean', default: false })
  autoReassignOnAcceptTimeout: boolean

  /** 超时升级通知的主管用户 ID */
  @Column({ type: 'uuid', nullable: true })
  escalateUserId: string | null

  /** 是否启用 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
