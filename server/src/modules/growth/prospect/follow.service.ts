/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 本人开发信会话研判、二次信版本控制与品牌发信事务
 */
import { Injectable } from '@nestjs/common'
import { DataSource, type EntityManager } from 'typeorm'

import { LetterPolicy } from './letter-policy'
import { plainHtml } from './letter-writer'
import { ProspectLetter } from './letter.entity'
import { Prospect } from './prospect.entity'
import { ProspectService } from './prospect.service'
import { analyse, replyText, suggestion, type Requirements } from './reply-analysis'
import { followBlocked, latestReply, syncReply } from './reply-record'
import { ProspectReply } from './reply.entity'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CRM_PERMISSION_CODES as C } from '../../crm/permissions'
import { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import { MailThreadEntity } from '../../mail/entities/mail-thread.entity'
import { MAIL_DELIVERY_STATUS as Status } from '../../mail/mail.constants'
import { MailMessageService } from '../../mail/message/message.service'
import { MAIL_PERMISSION_CODES as M } from '../../mail/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { FollowWriter, type FollowDraft } from './follow-writer'
import type { FollowQuery, GenerateFollow, ReviewReply, SaveFollow, SendFollow } from './follow.dto'
import { RfqIntake } from './rfq-intake'

function stale(): never {
  throw businessError('邮件或草稿已变化，请刷新后重新核对', { status: 409 })
}
@Injectable()
export class FollowService {
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
    private readonly mail: MailMessageService,
    private readonly policy: LetterPolicy,
    private readonly crypto: CredentialsCryptoService,
    private readonly writer: FollowWriter,
    private readonly intake: RfqIntake,
  ) {}

  private async access(user: string, site: string) {
    await this.prospects.assertAccess(user, site, [P.PROSPECT_FOLLOW, M.MESSAGE_QUERY, C.ACCOUNT_QUERY])
  }

  async list(user: string, q: FollowQuery) {
    await this.access(user, q.siteId)
    const qb = this.db
      .getRepository(ProspectLetter)
      .createQueryBuilder('l')
      .innerJoin(Prospect, 'p', 'p.id=l.prospectId AND p.siteId=l.siteId')
      .innerJoin(
        MailMessageEntity,
        'f',
        'f.id=l.messageId AND f.siteId=l.siteId AND f.deliveryStatus=:sent',
        { sent: Status.SMTP_ACCEPTED },
      )
      .innerJoin(
        MailThreadEntity,
        't',
        't.id=f.threadId AND t.ownerId=l.operatorId AND t.siteId=l.siteId AND t.accountId=l.accountId AND t.contactId=l.contactId',
      )
      .leftJoin(
        ProspectReply,
        'r',
        'r.id=(SELECT id FROM growth_prospect_reply x WHERE x.letter_id=l.id AND x.deleted_at IS NULL ORDER BY x.create_time DESC,x.id DESC LIMIT 1)',
      )
      .leftJoin(MailMessageEntity, 's', 's.id=l.secondMessageId')
      .where('l.operatorId=:user AND l.siteId=:site', { user, site: q.siteId })
    const due
      = 'COALESCE((f.routing_evidence->>\'acceptedAt\')::timestamptz,f.update_time)+l.follow_days*interval \'1 day\''
    if (q.intent === 'due')
      qb.andWhere('r.id IS NULL AND (s.id IS NULL OR s.deliveryStatus=6) AND ' + due + '<=now()')
    else if (q.intent === 'waiting') qb.andWhere('r.id IS NULL')
    else if (q.intent) qb.andWhere('r.intent=:intent', { intent: q.intent })
    const total = await qb.getCount()
    const list = await qb
      .select('l.id', 'id')
      .addSelect('p.name', 'company')
      .addSelect('f.to_addresses->>0', 'recipient')
      .addSelect('t.id', 'threadId')
      .addSelect('f.subject', 'subject')
      .addSelect('f.sentOrReceivedAt', 'sentAt')
      .addSelect('r.createTime', 'receivedAt')
      .addSelect('r.intent', 'intent')
      .addSelect('s.deliveryStatus', 'secondStatus')
      .addSelect('COALESCE((s.routing_evidence->>\'acceptedAt\')::timestamptz,s.update_time)', 'secondAt')
      .addSelect(due, 'dueAt')
      .orderBy('COALESCE(r.create_time,f.sent_or_received_at)', 'DESC')
      .addOrderBy('l.id', 'DESC')
      .offset((q.pageNo - 1) * q.pageSize)
      .limit(q.pageSize)
      .getRawMany<Record<string, unknown>>()
    return { total, list }
  }

  async context(m: EntityManager, user: string, id: string) {
    const query = m
      .getRepository(ProspectLetter)
      .createQueryBuilder('l')
      .addSelect('l.secondEncrypted')
      .where('l.id=:id AND l.operatorId=:user', { id, user })
    if (m.queryRunner?.isTransactionActive) query.setLock('pessimistic_write')
    const row = await query.getOne()
    if (!row?.messageId) throw businessError('开发信不可用')
    await this.access(user, row.siteId)
    const first = await m.findOneBy(MailMessageEntity, {
      id: row.messageId,
      siteId: row.siteId,
      deliveryStatus: Status.SMTP_ACCEPTED,
    })
    if (!first) stale()
    const thread = await m.findOneBy(MailThreadEntity, {
      id: first.threadId,
      ownerId: user,
      siteId: row.siteId,
      accountId: row.accountId,
      contactId: row.contactId,
    })
    if (!thread) stale()
    await this.mail.assertThreadAccess(thread, user)
    const reply = await latestReply(m, id)
    const message = reply
      ? await m.findOneBy(MailMessageEntity, {
          id: reply.id,
          threadId: thread.id,
          siteId: row.siteId,
          fromAddress: first.toAddresses[0],
        })
      : null
    if (reply && !message) stale()
    const text = message ? replyText(message) : ''
    const needs = reply?.analysis
      ? (JSON.parse(this.crypto.decrypt(reply.analysis)) as Requirements)
      : analyse(text).needs
    const analysis = reply
      ? { intent: reply.intent, source: reply.source, needs, advice: suggestion(reply.intent, needs) }
      : null
    const anchor = message ?? first
    const second = row.secondMessageId
      ? await m.findOneBy(MailMessageEntity, { id: row.secondMessageId, threadId: thread.id })
      : null
    const closed = !!row.secondMessageId && second?.deliveryStatus !== Status.CANCELLED
    const reason = closed ? '已提交二次信，请在原会话继续处理' : await followBlocked(m, row, first, reply)
    const draft
      = row.secondEncrypted && row.secondAnchorId === anchor.id && !row.secondMessageId
        ? (JSON.parse(this.crypto.decrypt(row.secondEncrypted)) as FollowDraft)
        : null
    return { row, first, thread, reply, anchor, analysis, text, reason, draft, second }
  }

  async view(user: string, id: string) {
    const { row, first, anchor, analysis, text, reason, draft, second } = await this.context(
      this.db.manager,
      user,
      id,
    )
    return {
      id,
      accountId: row.accountId,
      subject: first.subject,
      recipient: first.toAddresses[0],
      senderIdentityId: first.routingEvidence.senderIdentityId,
      from: first.fromAddress,
      threadId: first.threadId,
      analysis,
      text,
      reason,
      draft: draft && (await this.policy.allowed(user, [P.PROSPECT_LETTER, P.PROSPECT_HUNTER])) ? draft : null,
      secondStatus: second?.deliveryStatus ?? null,
      revision: row.secondRevision,
      anchorId: anchor.id,
    }
  }

  async review(user: string, id: string, q: ReviewReply) {
    await this.db.transaction(async (m) => {
      const { row, reply, anchor } = await this.context(m, user, id)
      await this.prospects.assertAccess(user, row.siteId, [C.ACCOUNT_UPDATE])
      if (reply?.id !== q.replyId) stale()
      if (reply.intent === 'unsubscribe' && reply.source !== 'model' && q.intent !== 'unsubscribe')
        throw businessError('不能通过修改意向解除退订')
      if (reply.intent === q.intent && reply.source === 'manual') return
      await m.update(ProspectReply, reply.id, { intent: q.intent, source: 'manual' })
      await m.update(ProspectLetter, id, {
        secondRevision: row.secondRevision + 1,
        secondAnchorId: null,
        secondEncrypted: null,
      })
      await syncReply(m, row, anchor, { ...reply, intent: q.intent, source: 'manual' })
    })
    if (q.intent === 'rfq') await this.intake.automatic(q.replyId)
    return this.view(user, id)
  }

  private async ready(m: EntityManager, user: string, id: string, q: GenerateFollow, sending = false) {
    const ctx = await this.context(m, user, id)
    const { row, first, anchor, reason } = ctx
    if (q.anchorId !== anchor.id || q.revision !== row.secondRevision) stale()
    if (reason) throw businessError(reason)
    const t = await this.policy.recipient(m, user, row.prospectId, row.candidateId, sending)
    if (
      t.contact.id !== row.contactId
      || t.account.id !== row.accountId
      || t.person.email !== first.toAddresses[0]
    )
      stale()
    return { ...ctx, t }
  }

  async generate(user: string, id: string, q: GenerateFollow) {
    const { row, first, analysis, t } = await this.ready(this.db.manager, user, id, q)
    const draft = await this.writer.compose(
      row,
      t.person.name,
      t.account.companyName,
      first.subject,
      analysis,
      t.canModel,
    )
    await this.db.transaction(async (m) => {
      await this.ready(m, user, id, q)
      await m.update(ProspectLetter, id, {
        secondEncrypted: this.crypto.encrypt(JSON.stringify(draft)),
        secondRevision: q.revision + 1,
        secondAnchorId: q.anchorId,
        secondMessageId: null,
      })
    })
    return this.view(user, id)
  }

  async save(user: string, id: string, q: SaveFollow | SendFollow) {
    await this.db.transaction(async (m) => {
      const sending = 'confirmed' in q
      const { row, first, anchor, draft, t } = await this.ready(m, user, id, q, sending)
      if (!draft || !q.revision) stale()
      const text = { ...draft, subject: q.subject.trim(), body: q.body.trim() }
      const revision = q.revision + 1
      if (!sending) {
        await m.update(ProspectLetter, id, {
          secondRevision: revision,
          secondEncrypted: this.crypto.encrypt(JSON.stringify(text)),
        })
        return
      }
      if (q.confirmed !== true || q.basis.trim().length < 3) throw businessError('请先确认联系依据和邮件内容')
      const senderIdentityId = first.routingEvidence.senderIdentityId
      if (typeof senderIdentityId !== 'string' || senderIdentityId !== q.senderIdentityId) stale()
      const sent = await this.mail.send(
        {
          siteId: row.siteId,
          threadId: first.threadId,
          senderIdentityId,
          toAddresses: [t.person.email],
          subject: text.subject,
          bodyHtml: plainHtml(text.body),
          inReplyTo: anchor.rfcMessageId ?? first.rfcMessageId ?? undefined,
        },
        user,
        {
          manager: m,
          letterId: id,
          accountId: row.accountId,
          contactId: row.contactId,
          bodyText: text.body,
          second: true,
        },
      )
      if (sent.mailboxId !== first.mailboxId || sent.fromAddress !== first.fromAddress)
        throw businessError('原发信邮箱已变化')
      await m.update(ProspectLetter, id, {
        secondRevision: revision,
        secondDays: q.followDays,
        secondMessageId: sent.id,
        secondEncrypted: this.crypto.encrypt(
          JSON.stringify({ ...text, basis: q.basis.trim(), confirmedAt: new Date() }),
        ),
      })
      await m.save(CrmActivityLogEntity, {
        accountId: row.accountId,
        actorId: user,
        occurredAt: new Date(),
        activityType: 'prospect.queued',
        summary: '二次开发信已审核并排队',
        metadata: { threadId: first.threadId, messageId: sent.id, letterId: id },
      })
    })
    return this.view(user, id)
  }
}
