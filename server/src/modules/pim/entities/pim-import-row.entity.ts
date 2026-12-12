/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量导入行明细实体（pim_import_row）：持久化预检动作、别名命中标示与逐行错误原因
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_IMPORT_RESULT_STATUS } from '../pim.constants'

@Entity('pim_import_row')
@Index('uk_pim_import_row_batch_no', ['batchId', 'rowNo'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_pim_import_row_action', ['batchId', 'action'])
export class PimImportRowEntity extends BaseEntity {
  /** 所属批次（逻辑外键 pim_import_batch.id） */
  @Column({ type: 'uuid' })
  batchId: string

  /** 原始表格行号（含表头偏移） */
  @Column({ type: 'integer' })
  rowNo: number

  /** 解析出的 SKU 编码 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  skuCode: string | null

  /** 预检匹配到的既有 SKU ID */
  @Column({ type: 'uuid', nullable: true })
  matchedSkuId: string | null

  /** 是否通过历史编码别名命中 */
  @Column({ type: 'boolean', default: false })
  matchedByAlias: boolean

  /** 预检动作：1=CREATE，2=UPDATE，3=SKIP，4=ERROR */
  @Column({ type: 'smallint' })
  action: number

  /** 原始行数据 */
  @Column({ type: 'jsonb' })
  rawData: Record<string, unknown>

  /** 标准化后的业务载荷 */
  @Column({ type: 'jsonb', nullable: true })
  normalizedData: Record<string, unknown> | null

  /** 校验错误原因数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  errorMessages: string[]

  /** 执行结果状态：0=未执行，1=成功，2=失败 */
  @Column({ type: 'smallint', default: PIM_IMPORT_RESULT_STATUS.PENDING })
  resultStatus: number
}
