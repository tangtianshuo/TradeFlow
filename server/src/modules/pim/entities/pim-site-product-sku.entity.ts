/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点上架 SKU 白名单实体（pim_site_product_sku）：控制每个站点展示该 SPU 下的哪些 SKU 及顺序
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('pim_site_product_sku')
@Index('uk_pim_site_product_sku', ['siteProductId', 'skuId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_pim_site_product_sku_site_sku', ['siteId', 'skuId'])
export class PimSiteProductSkuEntity extends BaseEntity {
  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 所属站点上架项 ID（逻辑外键 pim_site_product.id） */
  @Column({ type: 'uuid' })
  siteProductId: string

  /** 所属产品 ID（冗余便于一致性校验，逻辑外键 pim_product.id） */
  @Column({ type: 'uuid' })
  productId: string

  /** 允许展示的 SKU ID（逻辑外键 pim_sku.id） */
  @Column({ type: 'uuid' })
  skuId: string

  /** 站内规格展示顺序 */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
