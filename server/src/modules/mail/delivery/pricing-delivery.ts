/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 在 SMTP 投递前重验询价、商机、报价、发信身份和联系人
 */
import { In, type EntityManager } from 'typeorm'

import { CRM_OPPORTUNITY_STAGE as Stage, CRM_VALIDITY_STATUS } from '../../crm/crm.constants'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CRM_PERMISSION_CODES as C } from '../../crm/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../../growth/permissions'
import type { LetterPolicy } from '../../growth/prospect/letter-policy'
import { ProspectLetter } from '../../growth/prospect/letter.entity'
import { latestReply } from '../../growth/prospect/reply-record'
import { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { ORDER_QUOTE_STATUS as Status } from '../../order/order.constants'
import { requiresQuoteApproval } from '../../order/order.utils'
import { ORDER_PERMISSION_CODES as O } from '../../order/permissions'
import { UserEntity } from '../../system/entities/user.entity'
import type { MailMessageEntity } from '../entities/mail-message.entity'
import type { MailSenderIdentityEntity } from '../entities/mail-sender-identity.entity'
import { MailThreadEntity } from '../entities/mail-thread.entity'
import { MAIL_PERMISSION_CODES as M } from '../permissions'

export async function canDeliverPricing(
  m: EntityManager,
  msg: MailMessageEntity,
  identity: MailSenderIdentityEntity | null,
  policy: LetterPolicy,
) {
  const siteId = msg.siteId
  if (
    !siteId
    || !identity?.isVerified
    || identity.siteId !== siteId
    || identity.replyToEmail !== msg.routingEvidence.replyToEmail
    || msg.toAddresses.length !== 1
    || msg.ccAddresses.length
  )
    return false
  const letter = await m.findOneBy(ProspectLetter, {
    id: String(msg.routingEvidence.pricingLetterId),
    siteId,
  })
  if (!letter?.quoteGroupNo) return false
  const r = await latestReply(m, letter.id)
  if (r?.id !== msg.routingEvidence.pricingReplyId || r?.intent !== 'rfq') return false
  const { operatorId: ownerId, accountId, contactId } = letter
  const opportunityId = String(msg.routingEvidence.pricingOpportunityId)
  const q = await m.findOneBy(OrderQuoteEntity, {
    mailMessageId: msg.id,
    quoteGroupNo: letter.quoteGroupNo,
    siteId,
    accountId,
    ownerId,
    opportunityId,
  })
  if (
    !q?.pdfSha256 || q.pdfSha256 !== msg.routingEvidence.pdfSha256
    || q.validUntil <= new Date()
    || !(
      q.status === Status.READY_TO_SEND
      || (q.status === Status.DRAFT
        && q.estimatedMarginRate !== null
        && !requiresQuoteApproval(Number(q.estimatedMarginRate)))
    )
  )
    return false
  return (
    (await m.existsBy(UserEntity, { id: ownerId, status: true }))
    && (await policy.allowed(ownerId, [
      P.PROSPECT_QUERY,
      P.PROSPECT_QUOTE,
      P.PROSPECT_FOLLOW,
      O.QUOTE_QUERY,
      O.QUOTE_UPDATE,
      O.COST_QUERY,
      O.QUOTE_SEND,
      M.MESSAGE_SEND,
      M.MESSAGE_QUERY,
      C.ACCOUNT_QUERY,
      C.INQUIRY_QUERY,
      C.OPPORTUNITY_QUERY,
    ], siteId))
    && (await m.existsBy(MailThreadEntity, {
      id: msg.threadId,
      siteId,
      ownerId,
      accountId,
      opportunityId,
      contactId,
    }))
    && (await m.existsBy(CrmContactEntity, { id: contactId, accountId, primaryEmail: msg.toAddresses[0] }))
    && (await m.existsBy(CrmInquiryEntity, {
      siteId,
      ownerId,
      accountId,
      contactId,
      opportunityId,
      submissionKey: 'prospect-rfq:' + letter.id,
      validityStatus: In([CRM_VALIDITY_STATUS.PENDING, CRM_VALIDITY_STATUS.VALID]),
    }))
    && (await m.existsBy(CrmOpportunityEntity, {
      id: opportunityId,
      originSiteId: siteId,
      accountId,
      ownerId,
      stage: In([Stage.NEW, Stage.QUALIFYING, Stage.QUOTED, Stage.NEGOTIATING]),
    }))
  )
}
