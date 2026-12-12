/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 页面日聚合指标实体（growth_gsc_page_metric）：按站点+日期+页面 URL 聚合存储展现/点击/CTR/排名
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('growth_gsc_page_metric')
@Index('uk_growth_gsc_metric_day_url', ['siteId', 'metricDate', 'pageUrl'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class GrowthGscPageMetricEntity extends BaseEntity {
  /** 所属站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 所属连接（逻辑外键 growth_gsc_connection.id） */
  @Column({ type: 'uuid' })
  connectionId: string

  /** 聚合日期（YYYY-MM-DD） */
  @Column({ type: 'date' })
  metricDate: string

  /** 页面规范 URL */
  @Column({ type: 'varchar', length: 500 })
  pageUrl: string

  /** 展示次数 */
  @Column({ type: 'integer', default: 0 })
  impressions: number

  /** 点击次数 */
  @Column({ type: 'integer', default: 0 })
  clicks: number

  /** 点击率（0~1 精确小数，PG 读出为 string） */
  @Column({ type: 'numeric', precision: 8, scale: 6, default: '0' })
  ctr: string

  /** 平均排名（PG 读出为 string） */
  @Column({ type: 'numeric', precision: 8, scale: 2, default: '0' })
  avgPosition: string

  /** 索引覆盖摘要 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  indexStatus: string | null
}
