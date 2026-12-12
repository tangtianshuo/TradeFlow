/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 日维度业务聚合快照实体（analytics_daily_snapshot）：站级汇总的获客/履约/复购日投影，支撑大跨度趋势查询
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ANALYTICS_SNAPSHOT_DEFAULT_CHANNEL, ANALYTICS_SNAPSHOT_OWNER_SENTINEL } from '../analytics.constants'

@Entity('analytics_daily_snapshot')
@Index('uk_analytics_daily_dim', ['statDate', 'siteId', 'ownerId', 'sourceChannel'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_analytics_snapshot_site_date', ['siteId', 'statDate'])
export class AnalyticsDailySnapshotEntity extends BaseEntity {
  /** 统计日期（按企业看板基准时区切日，YYYY-MM-DD） */
  @Column({ type: 'date' })
  statDate: string

  /** 站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /**
   * 负责人维度键（逻辑外键 system_users.id）。
   * 无归属（未分配/站级汇总）统一落零哨兵 00000000-0000-0000-0000-000000000000，
   * 保证唯一索引简洁跨平台（设计 §4.1 实现层建议；一期快照仅落站级汇总行）。
   */
  @Column({ type: 'uuid', default: ANALYTICS_SNAPSHOT_OWNER_SENTINEL })
  ownerId: string

  /** 归因来源渠道（默认 unknown，站级汇总不区分渠道） */
  @Column({ type: 'varchar', length: 64, default: ANALYTICS_SNAPSHOT_DEFAULT_CHANNEL })
  sourceChannel: string

  /** 受理总询盘数 */
  @Column({ type: 'integer', default: 0 })
  inquiryTotalCount: number

  /** 有效询盘数 */
  @Column({ type: 'integer', default: 0 })
  inquiryValidCount: number

  /** 已完成可核实首复数 */
  @Column({ type: 'integer', default: 0 })
  repliedCount: number

  /** 已正式报价商机数 */
  @Column({ type: 'integer', default: 0 })
  quotedOppCount: number

  /** 成交订单数 */
  @Column({ type: 'integer', default: 0 })
  wonOrderCount: number

  /** 成交本位币总额（order 模块接入前恒为 0；PG numeric 读出为 string） */
  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  orderBaseAmount: string

  /** 已交付本位币金额（order 模块接入前恒为 0） */
  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  deliveredBaseAmount: string

  /** 实收本位币总额（order 模块接入前恒为 0） */
  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  receivedBaseAmount: string

  /** 已录入本位币成本总额（order 模块接入前恒为 0） */
  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  costBaseAmount: string

  /** 推荐直接复购商机数（attribution_kind = 1） */
  @Column({ type: 'integer', default: 0 })
  repurchaseDirectCount: number

  /** 同期自然复购商机数（attribution_kind IN (2, 3)） */
  @Column({ type: 'integer', default: 0 })
  repurchaseOrganicCount: number

  /** 快照计算时刻 */
  @Column({ type: 'timestamptz' })
  snapshotComputedAt: Date
}
