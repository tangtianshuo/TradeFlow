/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点独立分类树实体（cms_site_category）：按站点隔离分类 slug、层级、SEO、选购指南与对比参数
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { CmsI18nText } from '../cms.constants'

@Entity('cms_site_category')
@Index('uk_cms_site_category_slug', ['siteId', 'slug'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_cms_site_category_parent', ['siteId', 'parentId', 'sort'])
export class CmsSiteCategoryEntity extends BaseEntity {
  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 上级分类 ID（同站内逻辑外键 cms_site_category.id，顶级为 NULL） */
  @Column({ type: 'uuid', nullable: true })
  parentId: string | null

  /** 站内唯一 URL slug */
  @Column({ type: 'varchar', length: 120 })
  slug: string

  /** 双语分类名称 */
  @Column({ type: 'jsonb' })
  nameI18n: CmsI18nText

  /** 双语分类描述 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  descriptionI18n: CmsI18nText

  /** 分类封面素材资产 ID（逻辑外键 pim_media_asset.id） */
  @Column({ type: 'uuid', nullable: true })
  imageAssetId: string | null

  /** 双语 SEO 覆写（title / description） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  seoI18n: Record<string, unknown>

  /** 双语选购指南正文 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  buyingGuideI18n: CmsI18nText

  /** 双语型号对比参数名称清单 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  comparisonParametersI18n: CmsI18nText

  /** 同级展示排序权重 */
  @Column({ type: 'integer', default: 0 })
  sort: number

  /** 是否启用 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
