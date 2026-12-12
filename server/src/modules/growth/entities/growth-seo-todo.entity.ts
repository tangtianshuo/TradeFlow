/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SEO 优化待办实体（growth_seo_todo）：自动异常规则触发，对同站点/URL/问题类型的未关闭待办部分唯一去重
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { GROWTH_SEO_SEVERITY, GROWTH_SEO_TODO_STATUS } from '../growth.constants'

@Entity('growth_seo_todo')
@Index('uk_growth_seo_todo_open', ['siteId', 'pageUrl', 'issueType'], {
  unique: true,
  where: 'status IN (0, 1) AND deleted_at IS NULL',
})
export class GrowthSeoTodoEntity extends BaseEntity {
  /** 所属站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 来源 GSC 连接（逻辑外键 growth_gsc_connection.id） */
  @Column({ type: 'uuid' })
  connectionId: string

  /** 问题页面 URL */
  @Column({ type: 'varchar', length: 500 })
  pageUrl: string

  /** 问题类型：1=高展现低CTR，2=排名下滑，3=索引异常 */
  @Column({ type: 'smallint' })
  issueType: number

  /** 严重程度：1=高，2=中，3=低 */
  @Column({ type: 'smallint', default: GROWTH_SEO_SEVERITY.MEDIUM })
  severity: number

  /** 问题描述与触发指标摘要 */
  @Column({ type: 'varchar', length: 500 })
  summary: string

  /** 触发时的指标快照 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  metricsSnapshot: Record<string, unknown>

  /** 责任人 ID（逻辑外键 system_users.id） */
  @Column({ type: 'uuid', nullable: true })
  assigneeId: string | null

  /** 状态：0=待处理，1=处理中，2=已完成，3=已忽略 */
  @Column({ type: 'smallint', default: GROWTH_SEO_TODO_STATUS.OPEN })
  status: number

  /** 关闭时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null
}
