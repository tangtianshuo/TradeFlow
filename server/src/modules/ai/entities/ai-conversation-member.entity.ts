/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话成员实体：user 或 worker 挂载到会话（M1 单聊为 owner + worker 两条）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_conversation_members')
// 同一会话内同类型成员唯一（软删行不占位）
@Index('uk_ai_conversation_member', ['conversationId', 'memberType', 'memberId'], { where: 'deleted_at IS NULL' })
export class AiConversationMemberEntity extends BaseEntity {
  /** 所属会话 id */
  @Column({ type: 'uuid' })
  conversationId: string

  /** 成员类型（AI_MEMBER_TYPE） */
  @Column({ type: 'smallint' })
  memberType: number

  /** 成员 id（user 或 worker） */
  @Column({ type: 'uuid' })
  memberId: string
}
