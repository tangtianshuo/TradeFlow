/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 开发信投递复核与销售跟进待办回写
 */
import type { EntityManager } from 'typeorm'

import { BusinessError } from '../../../common/exceptions/business-error'
import { CRM_TODO_STATUS } from '../../crm/crm.constants'
import { CRM_TODO_TYPE } from '../../crm/crm.constants'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { GROWTH_PERMISSION_CODES as P } from '../../growth/permissions'
import type { LetterPolicy } from '../../growth/prospect/letter-policy'
import { ProspectLetter } from '../../growth/prospect/letter.entity'
import { followBlocked, latestReply } from '../../growth/prospect/reply-record'
import { UserEntity } from '../../system/entities/user.entity'
import { MailMessageEntity } from '../entities/mail-message.entity'
import type { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MAIL_DELIVERY_STATUS as Status } from '../mail.constants'
import { MAIL_PERMISSION_CODES as M } from '../permissions'

export function isLetter(message: MailMessageEntity) {
  return typeof message.routingEvidence?.prospectLetterId === 'string'
}
async function linked(m: EntityManager, msg: MailMessageEntity) {
  return m.findOneByOrFail(ProspectLetter, {
    id: String(msg.routingEvidence.prospectLetterId),
    ...(msg.routingEvidence.secondLetter ? { secondMessageId: msg.id } : { messageId: msg.id }),
  })
}
export async function canDeliverLetter(
  m: EntityManager,
  msg: MailMessageEntity,
  sender: MailSenderIdentityEntity | null,
  policy: LetterPolicy,
) {
  if (
    !sender?.isVerified
    || sender.id !== msg.routingEvidence.senderIdentityId
    || sender.siteId !== msg.siteId
    || sender.replyToEmail !== msg.routingEvidence.replyToEmail
  )
    return false
  const row = await linked(m, msg)
  if (!(await m.existsBy(UserEntity, { id: row.operatorId, status: true }))) return false
  try {
    if (msg.routingEvidence.secondLetter) {
      if (!row.messageId || !(await policy.allowed(row.operatorId, [P.PROSPECT_FOLLOW, M.MESSAGE_QUERY])))
        return false
      const first = await m.findOneBy(MailMessageEntity, {
        id: row.messageId,
        threadId: msg.threadId,
        siteId: row.siteId,
      })
      const reply = await latestReply(m, row.id)
      if (
        first?.fromAddress !== msg.fromAddress
        || first.mailboxId !== msg.mailboxId
        || row.secondAnchorId !== (reply?.id ?? first.id)
        || (await followBlocked(m, row, first, reply))
      )
        return false
    }
    const t = await policy.recipient(m, row.operatorId, row.prospectId, row.candidateId, true)
    return (
      row.siteId === msg.siteId
      && t.p.siteId === row.siteId
      && t.account.id === row.accountId
      && t.contact.id === row.contactId
      && msg.toAddresses.length === 1
      && msg.toAddresses[0] === t.person.email
      && !msg.ccAddresses.length
    )
  }
  catch (e) {
    if (e instanceof BusinessError) return false
    throw e
  }
}
export async function recordLetter(m: EntityManager, msg: MailMessageEntity, now: Date) {
  const row = await linked(m, msg)
  const accepted = msg.deliveryStatus === Status.SMTP_ACCEPTED
  const second = msg.routingEvidence.secondLetter === true
  const days = second ? row.secondDays : row.followDays
  const pending
    = second && accepted
      ? await m.findOneBy(CrmTodoEntity, {
          mailThreadId: msg.threadId,
          assigneeId: row.operatorId,
          status: CRM_TODO_STATUS.PENDING,
          todoType: CRM_TODO_TYPE.FOLLOW_UP,
        })
      : null
  const todo = accepted
    ? await m.save(CrmTodoEntity, {
        id: pending?.id,
        siteId: row.siteId,
        mailThreadId: msg.threadId,
        assigneeId: row.operatorId,
        todoType: CRM_TODO_TYPE.FOLLOW_UP,
        title: ((second ? '查看二次信回复 · ' : '查看开发信回复 · ') + msg.subject).slice(0, 200),
        dueAt: new Date(now.getTime() + days * 86400000),
      })
    : null
  await m.save(CrmActivityLogEntity, {
    accountId: row.accountId,
    actorId: row.operatorId,
    occurredAt: now,
    activityType: accepted ? 'prospect.sent' : 'prospect.cancelled',
    summary: accepted
      ? (second ? '二次开发信' : '开发信') + '已确认发出，已安排 ' + days + ' 天后查看回复'
      : (second ? '二次开发信' : '开发信') + '已取消，未创建跟进待办',
    metadata: {
      prospectId: row.prospectId,
      contactId: row.contactId,
      threadId: msg.threadId,
      messageId: msg.id,
      todoId: todo?.id ?? null,
    },
  })
}
