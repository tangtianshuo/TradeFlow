/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分单规则实体（crm_routing_rule）：按优先级匹配站点、语种、国家并指定/轮转/公海分配
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_ROUTING_MODE } from '../crm.constants'

@Entity('crm_routing_rule')
@Index('idx_crm_routing_rule_priority', ['isEnabled', 'priority'])
export class CrmRoutingRuleEntity extends BaseEntity {
  /** 规则名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** 匹配优先级（升序，数值越小越优先） */
  @Column({ type: 'integer', default: 100 })
  priority: number

  /** 适用站点 ID 列表（空数组表示全站通用） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  siteIds: string[]

  /** 适用语种列表（空数组表示全语种通用） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  locales: string[]

  /** 适用买家国家 ISO 码列表（空数组表示全国家通用） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  countries: string[]

  /** 分单模式：1=指定人员，2=轮转分配，3=入公海 */
  @Column({ type: 'smallint', default: CRM_ROUTING_MODE.PUBLIC_POOL })
  routingMode: number

  /** 目标候选销售用户 ID 列表 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  targetUserIds: string[]

  /** 是否启用 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
