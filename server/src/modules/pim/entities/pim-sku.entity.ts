/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SKU 主表实体（pim_sku）：维护现行编码、规格参数与当前生效不可变版本引用
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_SKU_STATUS, type I18nText } from '../pim.constants'

@Entity('pim_sku')
@Index('uk_pim_sku_code', ['skuCode'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_pim_sku_product_id', ['productId'])
export class PimSkuEntity extends BaseEntity {
  /** 所属产品（逻辑外键 pim_product.id） */
  @Column({ type: 'uuid' })
  productId: string

  /** 企业唯一 SKU 编码 */
  @Column({ type: 'varchar', length: 64 })
  skuCode: string

  /** 双语 SKU 名称/规格标题 */
  @Column({ type: 'jsonb' })
  nameI18n: I18nText

  /** 计量单位（如 PCS、SET、KG） */
  @Column({ type: 'varchar', length: 32 })
  unit: string

  /** 默认最小起订量 */
  @Column({ type: 'integer', default: 1 })
  moq: number

  /** 参考 FOB 单价（禁止 float，PG 读出为 string） */
  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true })
  referencePrice: string | null

  /** 参考币种 */
  @Column({ type: 'varchar', length: 8, default: 'USD' })
  currency: string

  /** 海关编码（HS Code） */
  @Column({ type: 'varchar', length: 32, nullable: true })
  hsCode: string | null

  /** 规格属性键值对（材质、尺寸、认证等） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  specs: Record<string, unknown>

  /** 图集存储键数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  images: string[]

  /** 当前生效快照（逻辑外键 pim_sku_version.id） */
  @Column({ type: 'uuid', nullable: true })
  currentVersionId: string | null

  /** 当前最新版本号 */
  @Column({ type: 'integer', default: 1 })
  currentVersionNo: number

  /** 状态：0=草稿，1=在售，2=停用 */
  @Column({ type: 'smallint', default: PIM_SKU_STATUS.DRAFT })
  status: number
}
