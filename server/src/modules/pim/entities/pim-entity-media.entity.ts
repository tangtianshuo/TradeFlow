/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 实体有序素材关联表（pim_entity_media）：维护产品/SKU/站点商品/分类的多图排序与公开 PDF 挂接
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { PimMediaEntityType, PimMediaRole } from '../pim.constants'

@Entity('pim_entity_media')
@Index('uk_pim_entity_media', ['entityType', 'entityId', 'assetId', 'mediaRole'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_pim_entity_media_lookup', ['entityType', 'entityId', 'mediaRole', 'sort'])
export class PimEntityMediaEntity extends BaseEntity {
  /** 业务实体类型：product / sku / site_product / site_category */
  @Column({ type: 'varchar', length: 32 })
  entityType: PimMediaEntityType

  /** 业务实体 ID */
  @Column({ type: 'uuid' })
  entityId: string

  /** 素材资产 ID（逻辑外键 pim_media_asset.id） */
  @Column({ type: 'uuid' })
  assetId: string

  /** 素材角色：cover / gallery / document */
  @Column({ type: 'varchar', length: 24 })
  mediaRole: PimMediaRole

  /** 展示顺序（越小越靠前） */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
