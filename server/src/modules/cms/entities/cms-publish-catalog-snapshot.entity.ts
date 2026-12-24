/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点发布目录公开投影实体（cms_publish_catalog_snapshot）：与发布版本一对一冻结商品、白名单 SKU、分类与授权素材
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { PublishCatalogSnapshotPayload } from '../cms.constants'

@Entity('cms_publish_catalog_snapshot')
@Index('uk_cms_catalog_snapshot_release', ['releaseId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_cms_catalog_snapshot_site_ver', ['siteId', 'versionNo'])
export class CmsPublishCatalogSnapshotEntity extends BaseEntity {
  /** 对应的发布版本 ID（逻辑外键 cms_publish_release.id） */
  @Column({ type: 'uuid' })
  releaseId: string

  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 站内发布版本号 */
  @Column({ type: 'integer' })
  versionNo: number

  /** 若由回滚复用历史目录投影，指向来源 releaseId（可减少大 JSON 重复写入） */
  @Column({ type: 'uuid', nullable: true })
  sourceCatalogReleaseId: string | null

  /** 不可变目录公开投影载荷（非预览态 Storefront 唯一只读来源） */
  @Column({ type: 'jsonb', nullable: true })
  catalogPayload: PublishCatalogSnapshotPayload | null

  /** 冻结的公开商品数 */
  @Column({ type: 'integer', default: 0 })
  productCount: number

  /** 冻结的白名单 SKU 总数 */
  @Column({ type: 'integer', default: 0 })
  skuCount: number

  /** 目录投影内容 SHA-256 校验摘要 */
  @Column({ type: 'varchar', length: 64 })
  contentHash: string
}
