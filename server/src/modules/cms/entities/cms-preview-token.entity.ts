/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 草稿预览令牌实体（cms_preview_token）：SHA-256 哈希存库，支持短期过期与手动撤销
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('cms_preview_token')
@Index('uk_cms_preview_token_hash', ['tokenHash'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_cms_preview_site', ['siteId'])
export class CmsPreviewTokenEntity extends BaseEntity {
  /** 目标站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 预览令牌 SHA-256 哈希 */
  @Column({ type: 'varchar', length: 64 })
  tokenHash: string

  /** 过期时刻（默认 +30 分钟） */
  @Column({ type: 'timestamptz' })
  expiresAt: Date

  /** 手动撤销时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null
}
