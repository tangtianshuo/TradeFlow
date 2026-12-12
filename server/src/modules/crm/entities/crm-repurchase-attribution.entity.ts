/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 复购归因记录实体（crm_repurchase_attribution）：独立记录双口径复购归因并保护原订单来源只读不变
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_repurchase_attribution')
@Index('uk_crm_repurchase_opp', ['repurchaseOpportunityId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_crm_repurchase_origin_order', ['originOrderId'])
export class CrmRepurchaseAttributionEntity extends BaseEntity {
  /** 新建或关联的复购商机 ID（1:1 部分唯一） */
  @Column({ type: 'uuid' })
  repurchaseOpportunityId: string

  /** 客户公司 ID */
  @Column({ type: 'uuid' })
  accountId: string

  /** 关联的上一笔已交付历史订单 ID */
  @Column({ type: 'uuid' })
  originOrderId: string

  /** 若由推荐直接触发，记录推荐任务 ID */
  @Column({ type: 'uuid', nullable: true })
  originRecommendationId: string | null

  /** 本次承接复购的独立站 ID */
  @Column({ type: 'uuid' })
  activeSiteId: string

  /** 归因口径：1=推荐直接促成，2=有推荐历史同期自然复购，3=纯自然复购 */
  @Column({ type: 'smallint' })
  attributionKind: number

  /** 归因确认时刻 */
  @Column({ type: 'timestamptz' })
  attributedAt: Date
}
