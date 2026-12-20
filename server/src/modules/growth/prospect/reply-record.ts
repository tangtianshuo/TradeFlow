/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 限定可信会话并将采购回复、抑制及跟进同步到 CRM
 */
import { In, type EntityManager } from 'typeorm'

import { ProspectLetter } from './letter.entity'
import { classify, halted, labels, replyText } from './reply-analysis'
import { ProspectReply } from './reply.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { CRM_TODO_STATUS, CRM_TODO_TYPE } from '../../crm/crm.constants'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import { MailSuppressionListEntity } from '../../mail/entities/mail-suppression-list.entity'
import type { MailThreadEntity } from '../../mail/entities/mail-thread.entity'
import {
  MAIL_DELIVERY_STATUS as S,
  MAIL_DIRECTION as D,
  MAIL_MESSAGE_KIND,
  MAIL_SUPPRESSION_REASON,
} from '../../mail/mail.constants'

export const REPLY_TASK = 'growth.prospect.reply'
export function trusted(first: MailMessageEntity, mail: MailMessageEntity, thread: MailThreadEntity) {
  return (
    first.deliveryStatus === S.SMTP_ACCEPTED
    && first.direction === D.CRM_OUTBOUND
    && first.toAddresses.length === 1
    && first.toAddresses[0] === mail.fromAddress
    && first.mailboxId === mail.mailboxId
    && first.threadId === mail.threadId
    && thread.id === first.threadId
    && first.siteId === mail.siteId
    && thread.siteId === first.siteId
    && mail.direction === D.INBOUND
    && mail.messageKind === MAIL_MESSAGE_KIND.BUSINESS
    && mail.routingEvidence.routeDecision === 'UNIQUE'
    && mail.routingEvidence.routeSiteId === first.siteId
    && mail.createTime >= first.createTime
  )
}

export async function syncReply(
  m: EntityManager,
  row: ProspectLetter,
  mail: MailMessageEntity,
  r: ProspectReply,
) {
  const intent = r.intent
  if (intent === 'unsubscribe' && r.source !== 'model') {
    await m
      .createQueryBuilder()
      .insert()
      .into(MailSuppressionListEntity)
      .values({
        email: mail.fromAddress,
        reasonType: MAIL_SUPPRESSION_REASON.UNSUBSCRIBE,
        sourceDetail: 'prospect:' + mail.id,
        suppressedAt: new Date(),
      })
      .orIgnore()
      .execute()
  }
  const now = new Date()
  const latest = await m.findOne(ProspectReply, {
    where: { letterId: row.id },
    order: { createTime: 'DESC', id: 'DESC' },
  })
  if (latest?.id !== mail.id) return
  const stop = intent === 'unsubscribe' || intent === 'declined'
  const title = ('开发信回复 · ' + labels[intent] + ' · ' + mail.subject).slice(0, 200)
  const where = {
    mailThreadId: mail.threadId,
    assigneeId: row.operatorId,
    status: CRM_TODO_STATUS.PENDING,
    todoType: CRM_TODO_TYPE.FOLLOW_UP,
  }
  const pending = await m.findOneBy(CrmTodoEntity, where)
  const dueAt = intent === 'later' ? (pending?.dueAt ?? null) : now
  if (stop) await m.update(CrmTodoEntity, where, { status: CRM_TODO_STATUS.CANCELLED })
  else if (pending) await m.update(CrmTodoEntity, pending.id, { title, dueAt })
  else await m.save(CrmTodoEntity, { ...where, title, dueAt, siteId: row.siteId })
  await m.save(CrmActivityLogEntity, {
    accountId: row.accountId,
    actorId: r.source === 'manual' ? row.operatorId : null,
    activityType: 'prospect.reply',
    occurredAt: now,
    summary:
      { local: '收到回复', manual: '人工复核', model: '模型研判', history: '历史回信' }[r.source]
      + ' · '
      + labels[intent],
    metadata: { threadId: mail.threadId, messageId: mail.id, letterId: row.id, contactId: row.contactId },
  })
}

export async function registerReply(
  m: EntityManager,
  outbox: OutboxService,
  thread: MailThreadEntity,
  message: MailMessageEntity,
) {
  if (!thread.accountId || !thread.siteId || !thread.contactId) return
  const first = await m.findOne(MailMessageEntity, {
    where: {
      threadId: thread.id,
      siteId: thread.siteId,
      direction: D.CRM_OUTBOUND,
      deliveryStatus: S.SMTP_ACCEPTED,
    },
    order: { createTime: 'ASC' },
  })
  if (!first || !trusted(first, message, thread)) return
  const row = await m.findOne(ProspectLetter, {
    where: {
      messageId: first.id,
      siteId: thread.siteId,
      accountId: thread.accountId,
      contactId: thread.contactId,
    },
    lock: { mode: 'pessimistic_write' },
  })
  if (!row || (await m.existsBy(ProspectReply, { id: message.id }))) return
  const intent = classify(replyText(message))
  const reply = await m.save(ProspectReply, {
    id: message.id,
    letterId: row.id,
    intent,
    source: 'local',
    createTime: message.createTime,
  })
  await syncReply(m, row, message, reply)
  if (!halted(intent))
    await outbox.enqueue(
      {
        taskType: REPLY_TASK,
        payload: { replyId: message.id },
        idempotencyKey: 'reply:' + message.id,
        connectionKey: 'reply:' + row.id,
        maxAttempts: 3,
        isOutbound: true,
      },
      m,
    )
}

export async function latestReply(m: EntityManager, letterId: string) {
  return m.findOne(ProspectReply, { where: { letterId }, order: { createTime: 'DESC', id: 'DESC' } })
}
export async function followBlocked(
  m: EntityManager,
  row: ProspectLetter,
  first: MailMessageEntity,
  reply: ProspectReply | null,
) {
  if (first.deliveryStatus !== S.SMTP_ACCEPTED) return '首封投递状态不允许跟进'
  if (await m.existsBy(ProspectReply, { letterId: row.id, intent: In(['declined', 'unsubscribe']) }))
    return '有拒绝或退订记录，停止开发'
  if (reply && halted(reply.intent)) return '客户要求稍后联系，请先暂停开发'
  if (!reply) {
    const accepted
      = Date.parse(
        typeof first.routingEvidence.acceptedAt === 'string' ? first.routingEvidence.acceptedAt : '',
      ) || first.updateTime.getTime()
    if (Date.now() < accepted + row.followDays * 86400000) return '尚未到约定跟进日'
  }
  const other = m
    .getRepository(MailMessageEntity)
    .createQueryBuilder('m')
    .where('m.threadId=:thread AND m.id <> :first', { thread: first.threadId, first: first.id })
    .andWhere('m.direction IN (:...directions) AND m.deliveryStatus <> :cancelled', {
      directions: [D.CRM_OUTBOUND, D.CLIENT_SENT_ARCHIVE],
      cancelled: S.CANCELLED,
    })
  if (row.secondMessageId) other.andWhere('m.id <> :current', { current: row.secondMessageId })
  if (await other.getExists()) return '该会话已有其他跟进邮件，请在邮件中心处理'
  return ''
}
