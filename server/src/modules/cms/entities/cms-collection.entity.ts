/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品集合实体（cms_collection）：支持静态选品与按类目/品牌/关键词规则动态筛选
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_COLLECTION_MODE, CMS_ENABLE_STATUS } from '../cms.constants'
import type { CollectionFilterRule } from '../cms.constants'

@Entity('cms_collection')
@Index('uk_cms_collection_code', ['code'], { unique: true, where: 'deleted_at IS NULL' })
export class CmsCollectionEntity extends BaseEntity {
  /** 集合编码 */
  @Column({ type: 'varchar', length: 64 })
  code: string

  /** 集合名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** 选品模式：1=静态选品，2=规则筛选 */
  @Column({ type: 'smallint', default: CMS_COLLECTION_MODE.STATIC })
  selectionMode: number

  /** 静态选品产品 UUID 数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  productIds: string[]

  /** 规则筛选条件（类目/品牌/关键词） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  filterRule: CollectionFilterRule

  /** 状态：1=启用，0=停用 */
  @Column({ type: 'smallint', default: CMS_ENABLE_STATUS.ENABLED })
  status: number
}
