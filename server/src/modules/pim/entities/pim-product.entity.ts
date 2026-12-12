/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品主档 SPU 实体（pim_product）：企业级共享产品目录主表
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_PRODUCT_STATUS, type I18nText } from '../pim.constants'

@Entity('pim_product')
@Index('uk_pim_product_spu_code', ['spuCode'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_pim_product_category_status', ['categoryId', 'status'])
export class PimProductEntity extends BaseEntity {
  /** 产品组编码（未删行唯一） */
  @Column({ type: 'varchar', length: 64 })
  spuCode: string

  /** 所属类目（逻辑外键 pim_category.id） */
  @Column({ type: 'uuid', nullable: true })
  categoryId: string | null

  /** 双语产品名称 */
  @Column({ type: 'jsonb' })
  nameI18n: I18nText

  /** 双语核心卖点摘要 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  summaryI18n: I18nText

  /** 双语详情描述 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  descriptionI18n: I18nText

  /** 品牌/系列名称 */
  @Column({ type: 'varchar', length: 80, nullable: true })
  brandName: string | null

  /** 主图存储键（public/...） */
  @Column({ type: 'varchar', length: 300, nullable: true })
  coverImageKey: string | null

  /** 状态：0=草稿，1=在售，2=停用 */
  @Column({ type: 'smallint', default: PIM_PRODUCT_STATUS.DRAFT })
  status: number
}
