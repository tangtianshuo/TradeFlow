/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品类目实体（pim_category）：支持树形层级与编码未删行部分唯一索引
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { PIM_CATEGORY_STATUS, type I18nText } from '../pim.constants'

@Entity('pim_category')
@Index('uk_pim_category_code', ['code'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_pim_category_parent_id', ['parentId'])
export class PimCategoryEntity extends BaseEntity {
  /** 上级类目 ID，null 为根类目 */
  @Column({ type: 'uuid', nullable: true })
  parentId: string | null

  /** 类目唯一编码 */
  @Column({ type: 'varchar', length: 64 })
  code: string

  /** 双语类目名 {"en": "...", "zh-CN": "..."} */
  @Column({ type: 'jsonb' })
  nameI18n: I18nText

  /** 排序值 */
  @Column({ type: 'integer', default: 0 })
  sort: number

  /** 状态：1=启用，0=停用 */
  @Column({ type: 'smallint', default: PIM_CATEGORY_STATUS.ENABLED })
  status: number
}
