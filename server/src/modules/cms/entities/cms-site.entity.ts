/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站主表实体（cms_site）：维护站点业务编码、模板同步版本、语种、品牌配置与线上生效版本
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_SITE_STATUS, CMS_URL_LOCALE_MODE } from '../cms.constants'
import type { CmsUrlLocaleMode, SiteExtendedConfig } from '../cms.constants'

@Entity('cms_site')
@Index('uk_cms_site_code', ['code'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_cms_site_status', ['status'])
export class CmsSiteEntity extends BaseEntity {
  /** 站点稳定业务编码 */
  @Column({ type: 'varchar', length: 64 })
  code: string

  /** 站点/品牌显示名称 */
  @Column({ type: 'varchar', length: 120 })
  name: string

  /** 源模板 ID（逻辑外键 cms_template.id） */
  @Column({ type: 'uuid', nullable: true })
  templateId: string | null

  /** 已同步模板版本 */
  @Column({ type: 'integer', default: 1 })
  syncedTemplateVersion: number

  /** 默认产品集合 ID（逻辑外键 cms_collection.id） */
  @Column({ type: 'uuid', nullable: true })
  defaultCollectionId: string | null

  /** 支持语种数组（非 DB ENUM） */
  @Column({ type: 'jsonb', default: () => '\'["en"]\'::jsonb' })
  locales: string[]

  /** 默认主语种 */
  @Column({ type: 'varchar', length: 16, default: 'en' })
  defaultLocale: string

  /** URL 多语言模式：prefix=/{locale}/...，query=?lang=... */
  @Column({ type: 'varchar', length: 16, default: CMS_URL_LOCALE_MODE.PREFIX })
  urlLocaleMode: CmsUrlLocaleMode

  /** 站点扩展业务配置（品牌双语名、WhatsApp、外链白名单、Poenyhome 转化配置等） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  siteConfig: SiteExtendedConfig

  /** 站点品牌 Logo、Favicon、Token 覆写 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  themeConfig: Record<string, unknown>

  /** WhatsApp 入口、社媒链接、对外展示邮箱 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  contactConfig: Record<string, unknown>

  /** 顶部/页脚双语导航配置 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  navigationI18n: Record<string, unknown>

  /** 站级默认 SEO 标题后缀/描述/Analytics ID */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  seoDefaultsI18n: Record<string, unknown>

  /** 当前线上生效发布版本（逻辑外键 cms_publish_release.id） */
  @Column({ type: 'uuid', nullable: true })
  publishedReleaseId: string | null

  /** 最近发布生效时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null

  /** 状态：0=草稿，1=启用已发布，2=已停用 */
  @Column({ type: 'smallint', default: CMS_SITE_STATUS.DRAFT })
  status: number
}
