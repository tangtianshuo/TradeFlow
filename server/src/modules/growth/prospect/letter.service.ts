/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 加密保存开发信并将已审核的首封邮件与 CRM、Outbox 原子关联
 */
import { Injectable } from '@nestjs/common'
import { DataSource, type EntityManager, Not, IsNull } from 'typeorm'

import { LetterPolicy } from './letter-policy'
import { LetterWriter, plainHtml, type LetterText } from './letter-writer'
import type { GenerateLetter, EditLetter, SendLetter } from './letter.dto'
import { ProspectLetter } from './letter.entity'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { MailMailboxEntity } from '../../mail/entities/mail-mailbox.entity'
import { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import { MailSenderIdentityEntity } from '../../mail/entities/mail-sender-identity.entity'
import { MAIL_DELIVERY_STATUS as Status } from '../../mail/mail.constants'
import { MailMessageService } from '../../mail/message/message.service'

type Target = Awaited<ReturnType<LetterPolicy['recipient']>>
function stale(): never {
  throw businessError('草稿或客户已变化，请重新打开开发信核对', { status: 409 })
}

@Injectable()
export class LetterService {
  constructor(
    private readonly db: DataSource,
    private readonly policy: LetterPolicy,
    private readonly crypto: CredentialsCryptoService,
    private readonly writer: LetterWriter,
    private readonly mail: MailMessageService,
  ) {}

  private async load(m: EntityManager, user: string, t: Target) {
    const row = await m.findOneBy(ProspectLetter, {
      operatorId: user,
      prospectId: t.p.id,
      candidateId: t.person.id,
    })
    if (
      row
      && (row.accountId !== t.account.id || row.contactId !== t.contact.id || row.siteId !== t.p.siteId)
    )
      stale()
    return row
  }

  private text(row: ProspectLetter): LetterText {
    const data = JSON.parse(this.crypto.decrypt(row.encrypted)) as LetterText
    return {
      subject: data.subject,
      body: data.body,
      offer: data.offer,
      language: data.language,
      source: data.source,
      facts: data.facts,
    }
  }

  private senders(site: string) {
    return this.db
      .getRepository(MailSenderIdentityEntity)
      .createQueryBuilder('s')
      .innerJoin(MailMailboxEntity, 'b', 's.mailboxId=b.id AND b.isEnabled=true')
      .select(['s.id', 's.displayName', 's.fromEmail'])
      .where('s.siteId=:site AND s.isVerified=true', { site })
      .orderBy('s.isDefault', 'DESC')
      .getMany()
  }

  async view(user: string, id: string, candidate: string) {
    const m = this.db.manager
    const t = await this.policy.recipient(m, user, id, candidate)
    const row = await this.load(m, user, t)
    const message = row?.messageId
      ? await m.findOneBy(MailMessageEntity, { id: row.messageId, siteId: t.p.siteId })
      : null
    if (row?.messageId && !message) stale()
    return {
      company: t.account.companyName,
      role: t.person.title,
      recipient: t.person.email,
      facts: await this.writer.facts(user, id),
      model: t.canModel ? ((await this.writer.provider())?.modelName ?? null) : null,
      canSend: t.canSend,
      senders: t.canSend ? await this.senders(t.p.siteId) : [],
      draft: row ? { ...this.text(row), revision: row.revision } : null,
      delivery: message
        ? {
            status: message.deliveryStatus,
            threadId: t.canReadMail ? message.threadId : null,
            followDays: row?.followDays,
          }
        : null,
    }
  }

  async generate(user: string, id: string, candidate: string, input: GenerateLetter) {
    const target = await this.policy.recipient(this.db.manager, user, id, candidate)
    const old = await this.load(this.db.manager, user, target)
    if ((old?.revision ?? 0) !== input.revision) stale()
    if (
      old?.messageId
      && !(await this.db.manager.existsBy(MailMessageEntity, {
        id: old.messageId,
        deliveryStatus: Status.CANCELLED,
      }))
    )
      stale()
    const content = await this.writer.compose(
      {
        company: target.account.companyName,
        market: target.p.market,
        title: target.person.title,
        facts: await this.writer.facts(user, id),
      },
      target.person.name,
      input,
      target.canModel,
    )
    return this.db.transaction(async (m) => {
      const t = await this.policy.recipient(m, user, id, candidate)
      const row = await this.load(m, user, t)
      if (
        (row?.revision ?? 0) !== input.revision
        || t.contact.id !== target.contact.id
        || t.person.email !== target.person.email
        || t.account.id !== target.account.id
      )
        stale()
      const revision = input.revision + 1
      await m.save(ProspectLetter, {
        id: row?.id,
        operatorId: user,
        siteId: t.p.siteId,
        prospectId: id,
        candidateId: candidate,
        contactId: t.contact.id,
        accountId: t.account.id,
        revision,
        encrypted: this.crypto.encrypt(JSON.stringify(content)),
        messageId: null,
      })
      return { ...content, revision }
    })
  }

  private async editable(m: EntityManager, user: string, t: Target, q: EditLetter) {
    const row = await this.load(m, user, t)
    if (!row || row.messageId || row.revision !== q.revision) stale()
    const text = { ...this.text(row), subject: q.subject.trim(), body: q.body.trim() }
    return { row, text }
  }

  async edit(user: string, id: string, candidate: string, q: EditLetter) {
    return this.db.transaction(async (m) => {
      const t = await this.policy.recipient(m, user, id, candidate)
      const { row, text } = await this.editable(m, user, t, q)
      const revision = row.revision + 1
      await m.update(ProspectLetter, row.id, {
        revision,
        encrypted: this.crypto.encrypt(JSON.stringify(text)),
      })
      return { ...text, revision }
    })
  }

  async send(user: string, id: string, candidate: string, q: SendLetter) {
    if (q.confirmed !== true || q.basis.trim().length < 3) throw businessError('请确认联系依据和邮件内容')
    return this.db.transaction(async (m) => {
      const t = await this.policy.recipient(m, user, id, candidate, true)
      const { row, text } = await this.editable(m, user, t, q)
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        'letter:' + row.siteId + ':' + row.contactId,
      ])
      const others = await m.findBy(ProspectLetter, {
        siteId: row.siteId,
        contactId: row.contactId,
        messageId: Not(IsNull()),
      })
      for (const other of others) {
        if (
          !other.messageId
          || !(await m.existsBy(MailMessageEntity, { id: other.messageId, deliveryStatus: Status.CANCELLED }))
        )
          throw businessError('该联系人已有开发信，请从邮件会话继续跟进')
      }
      if (!(await this.senders(row.siteId)).some(s => s.id === q.senderIdentityId))
        throw businessError('请选择本站已验证的发信身份')
      const message = await this.mail.send(
        {
          siteId: row.siteId,
          senderIdentityId: q.senderIdentityId,
          toAddresses: [t.person.email],
          subject: text.subject,
          bodyHtml: plainHtml(text.body),
        },
        user,
        {
          manager: m,
          letterId: row.id,
          accountId: row.accountId,
          contactId: row.contactId,
          bodyText: text.body,
        },
      )
      await m.update(ProspectLetter, row.id, {
        revision: row.revision + 1,
        encrypted: this.crypto.encrypt(
          JSON.stringify({ ...text, basis: q.basis.trim(), confirmedAt: new Date() }),
        ),
        messageId: message.id,
        followDays: q.followDays,
      })
      await m.save(CrmActivityLogEntity, {
        accountId: row.accountId,
        actorId: user,
        occurredAt: new Date(),
        activityType: 'prospect.queued',
        summary: '采购开发信已审核并排队，等待邮件服务器确认',
        metadata: {
          prospectId: id,
          contactId: row.contactId,
          threadId: message.threadId,
          messageId: message.id,
          letterId: row.id,
        },
      })
      return { threadId: message.threadId, status: message.deliveryStatus, followDays: q.followDays }
    })
  }
}
