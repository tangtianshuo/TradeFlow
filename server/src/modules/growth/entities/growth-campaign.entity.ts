/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 推广活动实体（growth_campaign）：支持单站或跨站全局推广活动与渠道预算记录
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { GROWTH_CAMPAIGN_STATUS } from '../growth.constants'

@Entity('growth_campaign')
@Index('uk_growth_campaign_code', ['code'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_growth_campaign_site', ['siteId', 'status'])
export class GrowthCampaignEntity extends BaseEntity {
  /** 所属站点（null 表示跨站通用活动，需 ALL 权限创建） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** 活动唯一编码 */
  @Column({ type: 'varchar', length: 64 })
  code: string

  /** 活动名称 */
  @Column({ type: 'varchar', length: 120 })
  name: string

  /** 渠道类型（google_ads / meta / linkedin / seo / edm / other） */
  @Column({ type: 'varchar', length: 32 })
  channel: string

  /** 预算金额（参考记录，PG 读出为 string） */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true })
  budgetAmount: string | null

  /** 预算币种 */
  @Column({ type: 'varchar', length: 8, default: 'USD' })
  budgetCurrency: string

  /** 活动开始时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  startAt: Date | null

  /** 活动结束时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  endAt: Date | null

  /** 状态：0=草稿，1=进行中，2=已暂停，3=已结束 */
  @Column({ type: 'smallint', default: GROWTH_CAMPAIGN_STATUS.ACTIVE })
  status: number

  /** 活动说明 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  remark: string | null
}
