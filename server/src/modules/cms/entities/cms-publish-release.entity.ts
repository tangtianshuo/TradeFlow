/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点发布版本快照实体（cms_publish_release）：冻结不可变整站快照并支持版本回滚追溯
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_RELEASE_STATUS } from '../cms.constants'
import type { PublishSnapshotPayload } from '../cms.constants'

@Entity('cms_publish_release')
@Index('uk_cms_release_site_version', ['siteId', 'versionNo'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CmsPublishReleaseEntity extends BaseEntity {
  /** 所属站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 站内单调递增发布版本号 */
  @Column({ type: 'integer' })
  versionNo: number

  /** 不可变整站发布快照（含配置/导航/页面/区块/SEO） */
  @Column({ type: 'jsonb' })
  snapshotPayload: PublishSnapshotPayload

  /** 发布或回滚说明 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  releaseNote: string | null

  /** 若为回滚生成，记录目标历史版本 ID */
  @Column({ type: 'uuid', nullable: true })
  rollbackFromReleaseId: string | null

  /** 状态：0=发布中，1=已生效，2=已被新版替代，3=发布失败 */
  @Column({ type: 'smallint', default: CMS_RELEASE_STATUS.PUBLISHING })
  status: number

  /** 缓存刷新或发布失败原因 */
  @Column({ type: 'text', nullable: true })
  errorMessage: string | null

  /** 生效时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null
}
