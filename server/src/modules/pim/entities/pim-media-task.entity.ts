/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 单图转存与重试任务实体（pim_media_task）：解耦远程图片拉取与 SKU 主数据落库
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_MEDIA_TASK_STATUS } from '../pim.constants'

@Entity('pim_media_task')
@Index('idx_pim_media_task_status', ['status', 'batchId'])
@Index('idx_pim_media_task_sku_id', ['skuId'])
export class PimMediaTaskEntity extends BaseEntity {
  /** 来源导入批次（可选） */
  @Column({ type: 'uuid', nullable: true })
  batchId: string | null

  /** 目标 SKU（逻辑外键 pim_sku.id） */
  @Column({ type: 'uuid' })
  skuId: string

  /** 原始远程图片 URL */
  @Column({ type: 'text' })
  sourceUrl: string

  /** 成功后写入的对象键 public/shared/pim/... */
  @Column({ type: 'varchar', length: 300, nullable: true })
  targetStorageKey: string | null

  /** 状态：0=待处理，1=处理中，2=成功，3=失败 */
  @Column({ type: 'smallint', default: PIM_MEDIA_TASK_STATUS.PENDING })
  status: number

  /** 人工+自动重试计数 */
  @Column({ type: 'integer', default: 0 })
  retryCount: number

  /** 最近一次失败原因 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 关联的 Outbox 任务 ID */
  @Column({ type: 'uuid', nullable: true })
  outboxTaskId: string | null
}
