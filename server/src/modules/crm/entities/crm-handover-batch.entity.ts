/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 离职交接批次实体（crm_handover_batch）：记录移交双方、统计汇总与交接原因
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_HANDOVER_STATUS } from '../crm.constants'

@Entity('crm_handover_batch')
@Index('uk_crm_handover_batch_no', ['batchNo'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_crm_handover_from_user', ['fromUserId'])
export class CrmHandoverBatchEntity extends BaseEntity {
  /** 交接批次编号 */
  @Column({ type: 'varchar', length: 36 })
  batchNo: string

  /** 离职/移交人 ID */
  @Column({ type: 'uuid' })
  fromUserId: string

  /** 接手人 ID */
  @Column({ type: 'uuid' })
  toUserId: string

  /** 执行管理员 ID */
  @Column({ type: 'uuid' })
  operatorId: string

  /** 状态：0=处理中，1=成功，2=失败 */
  @Column({ type: 'smallint', default: CRM_HANDOVER_STATUS.SUCCEEDED })
  status: number

  /** 各类对象移交数量汇总 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  summaryCounts: Record<string, number>

  /** 交接说明 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  handoverReason: string | null

  /** 执行完成时刻 */
  @Column({ type: 'timestamptz' })
  executedAt: Date
}
