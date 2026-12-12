/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: UTM 追踪链接实体（growth_tracking_link）：绑定站点主域、合法相对路径与标准 tf_cid 追踪 URL
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('growth_tracking_link')
@Index('uk_growth_tracking_link_code', ['linkCode'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_growth_tracking_link_campaign', ['campaignId'])
export class GrowthTrackingLinkEntity extends BaseEntity {
  /** 所属活动（逻辑外键 growth_campaign.id） */
  @Column({ type: 'uuid' })
  campaignId: string

  /** 目标落地站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 唯一追踪标识（tf_cid） */
  @Column({ type: 'varchar', length: 32 })
  linkCode: string

  /** 链接用途备注 */
  @Column({ type: 'varchar', length: 120 })
  label: string

  /** 站内相对路径 */
  @Column({ type: 'varchar', length: 255, default: '/' })
  landingPath: string

  /** 来源（如 linkedin） */
  @Column({ type: 'varchar', length: 80 })
  utmSource: string

  /** 媒介（如 paid_social） */
  @Column({ type: 'varchar', length: 80 })
  utmMedium: string

  /** 活动名 */
  @Column({ type: 'varchar', length: 120 })
  utmCampaign: string

  /** 广告创意/位置区分 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  utmContent: string | null

  /** 拼装后的完整标准追踪 URL */
  @Column({ type: 'text' })
  fullUrl: string
}
