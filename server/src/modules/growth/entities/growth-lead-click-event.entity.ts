/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 非表单引导入口点击事件实体（growth_lead_click_event）：记录独立站 WhatsApp/邮箱等引导点击与 UTM 快照
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('growth_lead_click_event')
@Index('idx_growth_lead_click_site_time', ['siteId', 'occurredAt'])
export class GrowthLeadClickEventEntity extends BaseEntity {
  /** 所在独立站（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 引导类型（whatsapp / mailto / wechat_qr） */
  @Column({ type: 'varchar', length: 32 })
  channelType: string

  /** 点击发生页面 */
  @Column({ type: 'varchar', length: 500 })
  pageUrl: string

  /** 命中的追踪链接编码 */
  @Column({ type: 'varchar', length: 32, nullable: true })
  tfCid: string | null

  /** 首次与提交触点 UTM 及点击 ID 快照 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  utmSnapshot: Record<string, unknown>

  /** 匿名访客指纹哈希（用于去重统计） */
  @Column({ type: 'varchar', length: 64, nullable: true })
  visitorHash: string | null

  /** 事件发生时刻 */
  @Column({ type: 'timestamptz' })
  occurredAt: Date
}
