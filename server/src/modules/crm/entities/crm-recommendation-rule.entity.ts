/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 定向推荐规则配置实体（crm_recommendation_rule）：维护配件配套、耗材补货周期与关联新品规则
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_RECOMMENDATION_TRIGGER } from '../crm.constants'

@Entity('crm_recommendation_rule')
@Index('idx_crm_rec_rule_enabled', ['isEnabled', 'triggerType'])
export class CrmRecommendationRuleEntity extends BaseEntity {
  /** 规则名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** 触发类型：1=已购 SKU 配套配件，2=耗材补货周期，3=关联新品 */
  @Column({ type: 'smallint', default: CRM_RECOMMENDATION_TRIGGER.ACCESSORY })
  triggerType: number

  /** 源已购 SKU ID 列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  sourceSkuIds: string[]

  /** 推荐目标 SKU ID 列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  targetSkuIds: string[]

  /** 补货周期天数（仅周期触发使用，可空） */
  @Column({ type: 'integer', nullable: true })
  cycleDays: number | null

  /** 推荐理由模板 */
  @Column({ type: 'varchar', length: 500 })
  reasonTemplate: string

  /** 是否启用 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
