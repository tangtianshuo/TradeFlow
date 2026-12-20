/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话实体：单聊 / 群聊容器（群聊 M2 启用），归属创建者（数据模型见 AI助手悬浮球与群聊深化设计.md §7）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { AI_CONVERSATION_TYPE } from '../ai.constants'

@Entity('ai_conversations')
@Index('idx_ai_conversations_owner_time', ['ownerUserId', 'lastMessageAt'])
export class AiConversationEntity extends BaseEntity {
  /** 会话类型（AI_CONVERSATION_TYPE） */
  @Column({ type: 'smallint', default: AI_CONVERSATION_TYPE.SINGLE })
  type: number

  /** 会话标题（单聊默认取员工名，可改） */
  @Column({ type: 'varchar', length: 120 })
  title: string

  /** 所有者用户 id（创建者；发言与可见性以 owner 为界） */
  @Column({ type: 'uuid' })
  ownerUserId: string

  /** 最近消息时间（列表排序键；无消息为 null） */
  @Column({ type: 'timestamptz', nullable: true })
  lastMessageAt: Date | null
}
