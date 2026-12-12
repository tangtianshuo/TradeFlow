/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分单轮转游标实体（crm_routing_cursor）：记录规则维度下一次轮转索引与最后分配人
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_routing_cursor')
@Index('uk_crm_routing_cursor_rule', ['ruleId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CrmRoutingCursorEntity extends BaseEntity {
  /** 所属分单规则 ID */
  @Column({ type: 'uuid' })
  ruleId: string

  /** 上一次分配的用户 ID */
  @Column({ type: 'uuid', nullable: true })
  lastUserId: string | null

  /** 上一次分配的数组索引 */
  @Column({ type: 'integer', default: -1 })
  lastIndex: number
}
