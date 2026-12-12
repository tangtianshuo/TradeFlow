/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与商机活动时间线实体（crm_activity_log）：记录询盘、认领、改派、合并、裁决、售后与复购全轨迹
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_activity_log')
@Index('idx_crm_activity_account_time', ['accountId', 'occurredAt'])
@Index('idx_crm_activity_opp_time', ['opportunityId', 'occurredAt'])
export class CrmActivityLogEntity extends BaseEntity {
  /** 关联客户公司 ID */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 关联商机 ID */
  @Column({ type: 'uuid', nullable: true })
  opportunityId: string | null

  /** 关联询盘 ID */
  @Column({ type: 'uuid', nullable: true })
  inquiryId: string | null

  /** 操作人 ID（系统或公开动作可为 null） */
  @Column({ type: 'uuid', nullable: true })
  actorId: string | null

  /** 活动事件类型 */
  @Column({ type: 'varchar', length: 40 })
  activityType: string

  /** 活动摘要文本 */
  @Column({ type: 'text' })
  summary: string

  /** 结构化审计元数据 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  metadata: Record<string, unknown>

  /** 发生时刻 */
  @Column({ type: 'timestamptz' })
  occurredAt: Date
}
