/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 从可信开发信会话幂等创建待判定的 CRM 邮件询盘与商机
 */
import { Injectable } from '@nestjs/common'
import { DataSource, In, type EntityManager } from 'typeorm'

import { ProspectLetter } from './letter.entity'
import { ProspectService } from './prospect.service'
import { analyse, replyText, type Requirements } from './reply-analysis'
import { latestReply, trusted } from './reply-record'
import { ProspectReply } from './reply.entity'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { BusinessError, businessError } from '../../../common/exceptions/business-error'
import {
  CRM_ASSIGNMENT_STATUS,
  CRM_INQUIRY_SOURCE,
  CRM_ACCOUNT_STATUS,
  CRM_OPPORTUNITY_STAGE as Stage,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
} from '../../crm/crm.constants'
import { generateBizNo } from '../../crm/crm.utils'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryItemEntity } from '../../crm/entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { CRM_PERMISSION_CODES as C } from '../../crm/permissions'
import { CrmRoutingService } from '../../crm/routing/routing.service'
import { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import { MailThreadEntity } from '../../mail/entities/mail-thread.entity'
import { MAIL_PERMISSION_CODES as M } from '../../mail/permissions'
import { UserEntity } from '../../system/entities/user.entity'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

export const rfqRead = [
  P.PROSPECT_FOLLOW,
  P.PROSPECT_QUOTE,
  C.ACCOUNT_QUERY,
  M.MESSAGE_QUERY,
  C.INQUIRY_QUERY,
  C.OPPORTUNITY_QUERY,
]
export const submissionKey = (id: string) => 'prospect-rfq:' + id
export function parseCount(value?: string) {
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,4}))?\s*([^\d\s.,]*)$/u.exec(value?.trim() ?? '')
  if (!m) return null
  const quantity = Number(m[1].replaceAll(',', '') + '.' + (m[2] ?? '0'))
  if (!quantity || quantity > 999999999 || m[3].length > 32) return null
  return { quantity, unit: m[3] || null }
}

@Injectable()
export class RfqIntake {
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
    private readonly scope: SiteScopeService,
    private readonly routing: CrmRoutingService,
    private readonly crypto: CredentialsCryptoService,
  ) {}

  needs(r: ProspectReply, msg: MailMessageEntity): Requirements {
    return r.analysis
      ? (JSON.parse(this.crypto.decrypt(r.analysis)) as Requirements)
      : analyse(replyText(msg)).needs
  }

  async parties(m: EntityManager, row: ProspectLetter, email: string) {
    const { accountId, contactId, siteId, operatorId } = row
    const account = await m.findOneBy(CrmAccountEntity, {
      id: accountId,
      primarySiteId: siteId,
      status: CRM_ACCOUNT_STATUS.ACTIVE,
    })
    const contact = await m.findOneBy(CrmContactEntity, { id: contactId, accountId })
    if (!account || !contact || account.mergedIntoId || contact.primaryEmail?.toLowerCase() !== email)
      throw businessError('请核对客户、联系人和邮箱归属')
    for (const record of [account, contact])
      await this.scope.assertRecordAccess(
        operatorId,
        { siteId, ownerId: record.ownerId ?? account.ownerId, creatorId: record.creator },
        m,
      )
    return { account, contact }
  }

  async automatic(replyId: string) {
    const r = await this.db.manager.findOneBy(ProspectReply, { id: replyId, intent: 'rfq' })
    if (!r) return
    try {
      await this.db.transaction(m => this.create(m, r.letterId, r.id))
    }
    catch (e) {
      // 权限或归属不满足时保留原回信，销售可在授权修复后补建。
      if (!(e instanceof BusinessError)) throw e
    }
  }

  async create(m: EntityManager, id: string, replyId: string, user?: string) {
    const row = await m.findOne(ProspectLetter, { where: { id }, lock: { mode: 'pessimistic_write' } })
    if (!row?.messageId || (user && user !== row.operatorId)) throw businessError('会话不可用')
    const { operatorId, siteId, accountId, contactId } = row
    await this.prospects.assertAccess(operatorId, siteId, [
      ...rfqRead,
      C.INQUIRY_CREATE,
      C.OPPORTUNITY_CREATE,
    ])
    if (!(await m.existsBy(UserEntity, { id: operatorId, status: true }))) throw businessError('负责人已停用')
    const r = await latestReply(m, id)
    if (
      r?.id !== replyId
      || r.intent !== 'rfq'
      || (await m.existsBy(ProspectReply, { letterId: id, intent: In(['declined', 'unsubscribe']) }))
    )
      throw businessError('请先核对最新询价或拒绝记录')
    const first = await m.findOneByOrFail(MailMessageEntity, { id: row.messageId })
    const msg = await m.findOneByOrFail(MailMessageEntity, { id: r.id })
    const thread = await m.findOne(MailThreadEntity, {
      where: { id: first.threadId, ownerId: operatorId, siteId, accountId, contactId },
      lock: { mode: 'pessimistic_write' },
    })
    if (!thread || !trusted(first, msg, thread)) throw businessError('无法核对原收件人与邮件归属')
    const existing = await m.findOneBy(CrmInquiryEntity, { siteId, submissionKey: submissionKey(id) })
    if (existing) return existing
    if (await m.existsBy(CrmInquiryEntity, { sourceMailMessageId: msg.id }))
      throw businessError('同一邮件已有询盘，请在 CRM 核对')
    const { contact } = await this.parties(m, row, msg.fromAddress)
    const needs = this.needs(r, msg)
    const text = replyText(msg)
    const now = new Date()
    let opportunityId = thread.opportunityId
    if (opportunityId) {
      const opp = await m.findOneBy(CrmOpportunityEntity, {
        id: opportunityId,
        accountId,
        originSiteId: siteId,
        ownerId: operatorId,
      })
      if (!opp || (opp.primaryContactId && opp.primaryContactId !== contactId) || opp.stage >= Stage.WON)
        throw businessError('原商机已关闭或归属不符')
    }
    else {
      const opp = await m.save(CrmOpportunityEntity, {
        oppNo: generateBizNo('OPP'),
        title: (needs.product ?? (msg.subject || '邮件询价')).slice(0, 180),
        accountId,
        primaryContactId: contactId,
        originSiteId: siteId,
        ownerId: operatorId,
        stage: Stage.QUALIFYING,
      })
      opportunityId = opp.id
      await m.update(MailThreadEntity, thread.id, { opportunityId })
    }
    const deadlines = await this.routing.computeDeadlines(siteId, msg.createTime, m)
    const inquiry = await m.save(CrmInquiryEntity, {
      inquiryNo: generateBizNo('INQ'),
      siteId,
      submissionKey: submissionKey(id),
      sourceType: CRM_INQUIRY_SOURCE.MAIL,
      sourceMailMessageId: r.id,
      sourceSnapshot: {
        letterId: id,
        threadId: thread.id,
        needs,
        source: r.source,
        submittedContact: { fullName: contact.fullName, email: msg.fromAddress },
      },
      messageBody: text,
      locale: /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en',
      accountId,
      contactId,
      opportunityId,
      ownerId: operatorId,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      acceptedAt: now,
      receivedAt: msg.createTime,
      ...deadlines,
    })
    const count = parseCount(needs.quantity)
    await m.save(CrmInquiryItemEntity, {
      inquiryId: inquiry.id,
      productNameSnapshot: needs.product?.slice(0, 200) ?? null,
      quantity: count ? String(count.quantity) : null,
      unit: count?.unit ?? null,
      specSnapshot: needs.spec ? { spec: needs.spec } : {},
      customRequirement: text,
    })
    await m.update(
      CrmTodoEntity,
      {
        mailThreadId: thread.id,
        assigneeId: operatorId,
        status: CRM_TODO_STATUS.PENDING,
        todoType: CRM_TODO_TYPE.FOLLOW_UP,
      },
      { inquiryId: inquiry.id, opportunityId },
    )
    await m.save(CrmActivityLogEntity, {
      accountId,
      opportunityId,
      inquiryId: inquiry.id,
      actorId: user ?? null,
      activityType: 'prospect.rfq',
      summary: '开发信询价转入 CRM · ' + inquiry.inquiryNo,
      metadata: { threadId: thread.id, messageId: r.id, letterId: id },
      occurredAt: now,
    })
    return inquiry
  }
}
