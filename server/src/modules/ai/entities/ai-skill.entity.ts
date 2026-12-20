/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 技能包实体：结构化指令包（Prompt 型技能），员工装载后注入 system prompt（设计见 AI助手悬浮球与群聊深化设计.md §6）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_skills')
@Index('uk_ai_skills_name', ['name'], { where: 'deleted_at IS NULL' })
export class AiSkillEntity extends BaseEntity {
  /** 技能名（唯一标识，小写下划线） */
  @Column({ type: 'varchar', length: 60 })
  name: string

  /** 展示标题 */
  @Column({ type: 'varchar', length: 80 })
  title: string

  /** 一句话描述（列表与分配页展示） */
  @Column({ type: 'varchar', length: 300, default: '' })
  description: string

  /** 技能说明书（Markdown，注入 system prompt 的核心内容） */
  @Column({ type: 'text' })
  instructions: string

  /** 随技能挂载的站内工具名（白名单见 AiToolRegistry.catalog，仅声明不提权） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  tools: string[]

  /** 版本号（编辑已分配技能时递增） */
  @Column({ type: 'int', default: 1 })
  version: number

  /** 来源：builtin=内置模板 / generated=生成器 / imported=导入 */
  @Column({ type: 'varchar', length: 20, default: 'generated' })
  source: string

  /** 启用状态 */
  @Column({ type: 'boolean', default: true })
  status: boolean
}
