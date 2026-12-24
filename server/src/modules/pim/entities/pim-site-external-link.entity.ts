/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点商品外链实体（pim_site_external_link）：承接 Alibaba 等受信任外站商品/店铺跳转链接
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { PimExternalLinkKind } from '../pim.constants'

@Entity('pim_site_external_link')
@Index('idx_pim_site_external_link_lookup', ['siteId', 'productId', 'enabled'])
export class PimSiteExternalLinkEntity extends BaseEntity {
  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 关联产品 ID（逻辑外键 pim_product.id） */
  @Column({ type: 'uuid' })
  productId: string

  /** 关联 SKU ID（可选，逻辑外键 pim_sku.id） */
  @Column({ type: 'uuid', nullable: true })
  skuId: string | null

  /** 外站平台名（如 alibaba / tiktok） */
  @Column({ type: 'varchar', length: 64 })
  platform: string

  /** 外链类型：product / store */
  @Column({ type: 'varchar', length: 16 })
  kind: PimExternalLinkKind

  /** 经站点信任域名白名单校验后的 HTTPS 地址 */
  @Column({ type: 'varchar', length: 1000 })
  url: string

  /** 是否启用 */
  @Column({ type: 'boolean', default: false })
  enabled: boolean

  /** 展示顺序 */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
