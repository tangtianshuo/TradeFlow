/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点商品与站点分类多对多关联表（cms_site_product_category）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('cms_site_product_category')
@Index('uk_cms_site_product_category', ['siteProductId', 'categoryId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_cms_site_product_category_cat', ['siteId', 'categoryId'])
export class CmsSiteProductCategoryEntity extends BaseEntity {
  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 站点上架商品 ID（逻辑外键 pim_site_product.id） */
  @Column({ type: 'uuid' })
  siteProductId: string

  /** 站点分类 ID（逻辑外键 cms_site_category.id） */
  @Column({ type: 'uuid' })
  categoryId: string

  /** 分类内排序权重 */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
