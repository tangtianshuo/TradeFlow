import type { EntityManager } from 'typeorm'
import { JsonContains } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { AiConversationEntity } from '../entities/ai-conversation.entity'
import { AiMessageEntity } from '../entities/ai-message.entity'
import { notifyStream } from '../stream/ai-stream.service'

type MessageInput = Pick<AiMessageEntity, 'senderType' | 'senderId' | 'contentType' | 'content'>
  & Partial<Pick<AiMessageEntity, 'taskRef' | 'tokenInput' | 'tokenOutput'>>

/** 会话锁串行化序号分配和客户端重试判重。上层事务提交后 PostgreSQL 才推送通知。 */
export async function writeMessage(manager: EntityManager, conversationId: string, input: MessageInput) {
  const conversations = manager.getRepository(AiConversationEntity)
  const conversation = await conversations.findOne({ where: { id: conversationId }, lock: { mode: 'pessimistic_write' } })
  if (!conversation)
    throw businessError('会话已失效')
  const repo = manager.getRepository(AiMessageEntity)
  const { clientMessageId, text } = input.content
  if (typeof clientMessageId === 'string') {
    const existing = await repo.findOne({ where: { conversationId, content: JsonContains({ clientMessageId }) } })
    if (existing) {
      if (existing.content.text !== text)
        throw businessError('同一消息编号不可重复用于不同内容')
      return { message: existing, duplicate: true }
    }
  }

  const seqRow = await repo.createQueryBuilder('message')
    .select('COALESCE(MAX(message.seq), 0)', 'max')
    .where('message.conversationId = :conversationId', { conversationId })
    .getRawOne<{ max: number }>()
  const message = await repo.save(repo.create({ ...input, conversationId, seq: Number(seqRow?.max ?? 0) + 1 }))
  await conversations.update(conversationId, { lastMessageAt: new Date() })
  await notifyStream(manager, conversation.ownerUserId, {
    type: 'message.created', conversationId, summary: typeof text === 'string' ? text.slice(0, 80) : '会话有新消息',
  })
  return { message, duplicate: false }
}
