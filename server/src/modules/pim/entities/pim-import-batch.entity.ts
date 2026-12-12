/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量导入批次实体（pim_import_batch）：记录原始文件键、列映射与预检/执行统计状态
 */
import { Column, Entity } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_IMPORT_BATCH_STATUS } from '../pim.constants'

@Entity('pim_import_batch')
export class PimImportBatchEntity extends BaseEntity {
  /** 原始文件名 */
  @Column({ type: 'varchar', length: 200 })
  sourceFileName: string

  /** 私有存储键 private/pim/imports/... */
  @Column({ type: 'varchar', length: 300 })
  sourceFileKey: string

  /** 表格列到标准字段映射 */
  @Column({ type: 'jsonb' })
  columnMapping: Record<string, string>

  /** 状态：0=预检中，1=预检完成，2=导入中，3=已完成，4=部分成功，5=失败 */
  @Column({ type: 'smallint', default: PIM_IMPORT_BATCH_STATUS.PRECHECKING })
  status: number

  /** 总行数 */
  @Column({ type: 'integer', default: 0 })
  totalRows: number

  /** 预计/实际新增数 */
  @Column({ type: 'integer', default: 0 })
  createCount: number

  /** 预计/实际更新数 */
  @Column({ type: 'integer', default: 0 })
  updateCount: number

  /** 幂等跳过数 */
  @Column({ type: 'integer', default: 0 })
  skipCount: number

  /** 错误行数 */
  @Column({ type: 'integer', default: 0 })
  errorCount: number

  /** 执行导入完成时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  executedAt: Date | null
}
