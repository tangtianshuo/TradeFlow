/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 授权群发批次实体（mail_campaign_send）：独立子域名 ESP 批次与投递计数投影
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { MAIL_CAMPAIGN_STATUS } from '../mail.constants'

@Entity('mail_campaign_send')
@Index('idx_mail_campaign_site_status', ['siteId', 'status'])
export class MailCampaignSendEntity extends BaseEntity {
  /** ESP 通道 ID */
  @Column({ type: 'uuid' })
  espChannelId: string

  /** 归属站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 群发主题 */
  @Column({ type: 'varchar', length: 500 })
  subject: string

  /** 群发 HTML 模板正文 */
  @Column({ type: 'text' })
  templateHtml: string

  /** 收件人筛选条件快照（创建时的授权范围依据） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  filterCriteria: Record<string, unknown>

  /** 状态：0=排队中，1=投递中，2=已完成，3=已取消 */
  @Column({ type: 'smallint', default: MAIL_CAMPAIGN_STATUS.QUEUED })
  status: number

  /** 收件人总数 */
  @Column({ type: 'int', default: 0 })
  totalCount: number

  /** 已交 ESP 计数 */
  @Column({ type: 'int', default: 0 })
  sentCount: number

  /** 抑制跳过计数 */
  @Column({ type: 'int', default: 0 })
  suppressedCount: number

  /** 硬退信计数 */
  @Column({ type: 'int', default: 0 })
  bouncedCount: number
}
