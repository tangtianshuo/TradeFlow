/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 报价明细行实体（order_quote_item）：标准 SKU 版本快照行与 OEM 非标行混排（ADR-07）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('order_quote_item')
@Index('idx_order_quote_item_quote', ['quoteId'])
@Index('idx_order_quote_item_sku', ['skuId'])
export class OrderQuoteItemEntity extends BaseEntity {
  /** 所属报价版本 ID（逻辑外键 order_quote.id） */
  @Column({ type: 'uuid' })
  quoteId: string

  /** 行号（从 1 起） */
  @Column({ type: 'integer' })
  lineNo: number

  /** 是否非标 OEM 行：false = 标准 SKU 行（强制绑定 sku_id + sku_version_id） */
  @Column({ type: 'boolean' })
  isCustom: boolean

  /** 标准 SKU ID（逻辑外键 pim_sku.id，仅标准行） */
  @Column({ type: 'uuid', nullable: true })
  skuId: string | null

  /** 锁定的 SKU 版本快照 ID（逻辑外键 pim_sku_version.id，仅标准行） */
  @Column({ type: 'uuid', nullable: true })
  skuVersionId: string | null

  /** 当时 SKU 编码快照 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  skuCodeSnapshot: string | null

  /** 品名（OEM 行由销售填写） */
  @Column({ type: 'varchar', length: 200 })
  itemName: string

  /** 规格快照（标准行冻结自 pim_sku_version.spec_snapshot） */
  @Column({ type: 'jsonb', nullable: true })
  specSnapshot: Record<string, unknown> | null

  /** 计量单位 */
  @Column({ type: 'varchar', length: 32 })
  unit: string

  /** 最小起订量 */
  @Column({ type: 'integer', default: 1 })
  moq: number

  /** 数量 */
  @Column({ type: 'numeric', precision: 14, scale: 4 })
  quantity: string

  /** 单价 */
  @Column({ type: 'numeric', precision: 14, scale: 4 })
  unitPrice: string

  /** 行金额（数量 × 单价） */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  lineAmount: string

  /** 阶梯价（[{minQty, unitPrice, note}]） */
  @Column({ type: 'jsonb', nullable: true })
  tierPricing: { minQty: number, unitPrice: number, note?: string }[] | null

  /** 包装说明 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  packingNote: string | null
}
