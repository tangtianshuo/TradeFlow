/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点双语页面实体（cms_page）：按站点与 slug 唯一，承载页面元信息与 SEO 配置
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_PAGE_TYPE } from '../cms.constants'
import type { CmsI18nText } from '../cms.constants'

@Entity('cms_page')
@Index('uk_cms_page_site_slug', ['siteId', 'slug'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CmsPageEntity extends BaseEntity {
  /** 所属站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** URL 路径标识（首页为 '/'） */
  @Column({ type: 'varchar', length: 160 })
  slug: string

  /** 页面类型：1=首页，2=产品列表，3=关于我们，4=联系我们，5=专题落地页 */
  @Column({ type: 'smallint', default: CMS_PAGE_TYPE.HOME })
  pageType: number

  /** 双语页面标题 */
  @Column({ type: 'jsonb' })
  titleI18n: CmsI18nText

  /** 双语 Meta Title/Description/OG 图 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  seoI18n: Record<string, unknown>

  /** 是否参与发布 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean

  /** 排序 */
  @Column({ type: 'integer', default: 0 })
  sort: number
}
