/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工技能装载关系实体：worker × skill（单员工上限由 service 校验，防 prompt 膨胀）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_worker_skills')
@Index('uk_ai_worker_skill', ['workerId', 'skillId'], { where: 'deleted_at IS NULL' })
export class AiWorkerSkillEntity extends BaseEntity {
  /** 员工 id */
  @Column({ type: 'uuid' })
  workerId: string

  /** 技能 id */
  @Column({ type: 'uuid' })
  skillId: string

  /** 启用状态（停用即不注入） */
  @Column({ type: 'boolean', default: true })
  enabled: boolean
}
