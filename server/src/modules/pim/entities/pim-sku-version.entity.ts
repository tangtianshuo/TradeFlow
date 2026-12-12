/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 不可变 SKU 版本快照实体（pim_sku_version）：只增不改，保证历史询盘/报价/订单规格可追溯
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { I18nText } from '../pim.constants'

@Entity('pim_sku_version')
@Index('uk_pim_sku_version_no', ['skuId', 'versionNo'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class PimSkuVersionEntity extends BaseEntity {
  /** 所属 SKU（逻辑外键 pim_sku.id） */
  @Column({ type: 'uuid' })
  skuId: string

  /** 版本号（从 1 单调递增） */
  @Column({ type: 'integer' })
  versionNo: number

  /** 当时的 SKU 编码 */
  @Column({ type: 'varchar', length: 64 })
  skuCodeSnapshot: string

  /** 当时的双语名称 */
  @Column({ type: 'jsonb' })
  nameI18nSnapshot: I18nText

  /** 当时的计量单位 */
  @Column({ type: 'varchar', length: 32 })
  unitSnapshot: string

  /** 当时的 MOQ */
  @Column({ type: 'integer' })
  moqSnapshot: number

  /** 当时的参考价 */
  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true })
  referencePriceSnapshot: string | null

  /** 当时的币种 */
  @Column({ type: 'varchar', length: 8 })
  currencySnapshot: string

  /** 当时的 HS Code */
  @Column({ type: 'varchar', length: 32, nullable: true })
  hsCodeSnapshot: string | null

  /** 完整规格与包装快照 */
  @Column({ type: 'jsonb' })
  specSnapshot: Record<string, unknown>

  /** 当时的图集键快照 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  imagesSnapshot: string[]

  /** 快照内容 SHA-256，用于增量对比 */
  @Column({ type: 'varchar', length: 64 })
  contentHash: string

  /** 变更原因或来源批次备注 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  changeNote: string | null
}
