/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点上架与内容覆写实体（pim_site_product）：实现企业共享产品主档按站点独立上架与双语/SEO覆写
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { I18nText, SiteSeoI18n } from '../pim.constants'

@Entity('pim_site_product')
@Index('uk_pim_site_product', ['siteId', 'productId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('uk_pim_site_product_slug', ['siteId', 'siteSlug'], {
  unique: true,
  where: 'deleted_at IS NULL AND site_slug IS NOT NULL',
})
export class PimSiteProductEntity extends BaseEntity {
  /** 目标站点 ID（逻辑外键 cms_sites.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 共享产品 ID（逻辑外键 pim_product.id） */
  @Column({ type: 'uuid' })
  productId: string

  /** 该站点是否上架展示 */
  @Column({ type: 'boolean', default: false })
  isPublished: boolean

  /** 最近一次站点上架时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null

  /** 站内覆写标题 */
  @Column({ type: 'jsonb', nullable: true })
  overrideTitleI18n: I18nText | null

  /** 站内覆写卖点 */
  @Column({ type: 'jsonb', nullable: true })
  overrideSummaryI18n: I18nText | null

  /** 站内覆写详情 */
  @Column({ type: 'jsonb', nullable: true })
  overrideDescriptionI18n: I18nText | null

  /** 站内 SEO 覆写（title/description/keywords/slug） */
  @Column({ type: 'jsonb', nullable: true })
  overrideSeoI18n: SiteSeoI18n | null

  /** 站内产品详情页 URL slug */
  @Column({ type: 'varchar', length: 120, nullable: true })
  siteSlug: string | null

  /** 站内排序权重 */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
