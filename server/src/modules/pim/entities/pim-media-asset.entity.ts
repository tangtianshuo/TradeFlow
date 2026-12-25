/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 统一素材资产实体（pim_media_asset）：支持 SHA-256 去重、公开授权标记与旧站公开路径兼容映射
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { I18nText } from '../pim.constants'

@Entity('pim_media_asset')
@Index('uk_pim_media_asset_legacy_path', ['legacyPublicPath'], {
  unique: true,
  where: 'legacy_public_path IS NOT NULL AND deleted_at IS NULL',
})
@Index('idx_pim_media_asset_sha256', ['sha256'])
@Index('idx_pim_media_asset_site_public', ['siteId', 'isPublic'])
export class PimMediaAssetEntity extends BaseEntity {
  /** 所属站点 ID（NULL 表示企业中央公共素材库） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** 对象存储键（public/... 或 private/...） */
  @Column({ type: 'varchar', length: 400 })
  storageKey: string

  /** 文件二进制 SHA-256 十六进制摘要 */
  @Column({ type: 'varchar', length: 64 })
  sha256: string

  /** MIME 类型（image/jpeg、image/png、image/webp、application/pdf 等） */
  @Column({ type: 'varchar', length: 100 })
  mimeType: string

  /** 文件字节大小 */
  @Column({ type: 'bigint', default: 0 })
  fileSize: string

  /** 原始文件名 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  originalFilename: string | null

  /** 旧站公开路径（如 /api/media/file/xxx.jpg） */
  @Column({ type: 'varchar', length: 400, nullable: true })
  legacyPublicPath: string | null

  /** 双语替代文本 / 文档标题 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  altI18n: I18nText

  /** 是否已授权公开访问（false 严禁进入公开 API 或发布快照） */
  @Column({ type: 'boolean', default: false })
  isPublic: boolean

  /** 文档语种（PDF 等多语言资料） */
  @Column({ type: 'varchar', length: 16, nullable: true })
  locale: string | null

  /** 文档版本号 */
  @Column({ type: 'varchar', length: 32, nullable: true })
  version: string | null
}
