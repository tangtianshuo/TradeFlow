/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话消息实体：会话内 append-only 消息流（seq 递增），worker 消息携带轻对话 token 用量
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_messages')
@Index('uk_ai_messages_conversation_seq', ['conversationId', 'seq'], { unique: true })
export class AiMessageEntity extends BaseEntity {
  /** 所属会话 id */
  @Column({ type: 'uuid' })
  conversationId: string

  /** 会话内递增序号（从 1 起） */
  @Column({ type: 'int' })
  seq: number

  /** 发送者类型（AI_MESSAGE_SENDER） */
  @Column({ type: 'smallint' })
  senderType: number

  /** 发送者 id（user 或 worker；system 为 null） */
  @Column({ type: 'uuid', nullable: true })
  senderId: string | null

  /** 内容类型（AI_MESSAGE_CONTENT_TYPE） */
  @Column({ type: 'smallint', default: 0 })
  contentType: number

  /** 内容载荷（text 型含 text 字段；其余类型结构见设计文档 §4.1） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  content: Record<string, unknown>

  /** 关联任务 id（task_card / approval 类型引用；可空） */
  @Column({ type: 'uuid', nullable: true })
  taskRef: string | null

  /** 轻对话输入 token（worker 发言累计） */
  @Column({ type: 'int', default: 0 })
  tokenInput: number

  /** 轻对话输出 token（worker 发言累计） */
  @Column({ type: 'int', default: 0 })
  tokenOutput: number
}
