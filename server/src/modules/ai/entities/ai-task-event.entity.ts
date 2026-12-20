/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务会话事件实体：append-only 事件流，任务回放与审计的数据源
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_task_events')
// 任务内序号唯一：保证回放顺序稳定
@Index('uk_ai_task_events_task_seq', ['taskId', 'seq'], { unique: true })
export class AiTaskEventEntity extends BaseEntity {
  /** 所属任务 id */
  @Column({ type: 'uuid' })
  taskId: string

  /** 任务内递增序号（从 1 起） */
  @Column({ type: 'int' })
  seq: number

  /** 事件类型（AI_TASK_EVENT_TYPE） */
  @Column({ type: 'smallint' })
  eventType: number

  /** 事件载荷（文本内容 / 工具名与入参 / 工具结果 / 系统说明等） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  payload: Record<string, unknown>
}
