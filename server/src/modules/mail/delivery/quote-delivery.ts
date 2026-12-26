/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 报价及开发信的终态与业务凭证同事务落库
 */
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { isLetter, recordLetter } from './letter-delivery'
import { CRM_OPPORTUNITY_STAGE as Stage } from '../../crm/crm.constants'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../../order/order.constants'
import type { MailMessageEntity } from '../entities/mail-message.entity'
import { MAIL_DELIVERY_STATUS } from '../mail.constants'

export function isQuoteMail(message: MailMessageEntity) {
  const reference = message.routingEvidence?.recommendationTaskId
  return typeof reference === 'string' && reference.startsWith('quote:')
}

export async function saveDelivery(repo: Repository<MailMessageEntity>, message: MailMessageEntity, previous: number, now = new Date()) {
  if (!isQuoteMail(message) && !isLetter(message)) {
    await repo.save(message)
    return
  }
  await repo.manager.transaction(async (manager) => {
    const messages = manager.getRepository(repo.target)
    const original = await messages.findOne({ where: { id: message.id }, lock: { mode: 'pessimistic_write' } })
    if (original?.deliveryStatus !== previous || (isLetter(message) && original.routingEvidence.replayNo !== message.routingEvidence.replayNo))
      throw new Error('邮件状态已变化，请刷新后核查')
    await messages.save(message)
    if (isLetter(message)) return recordLetter(manager, message, now)
    const accepted = message.deliveryStatus === MAIL_DELIVERY_STATUS.SMTP_ACCEPTED
    await manager.update(OrderQuoteEntity, {
      mailMessageId: message.id, status: In([ORDER_QUOTE_STATUS.DRAFT, ORDER_QUOTE_STATUS.READY_TO_SEND]),
    }, accepted
      ? { status: ORDER_QUOTE_STATUS.SENT, sentAt: now, frozenAt: now }
      : { mailMessageId: null })
    const pricingOpportunityId = message.routingEvidence.pricingOpportunityId
    const opportunityId = typeof pricingOpportunityId === 'string'
      ? pricingOpportunityId
      : message.routingEvidence.opportunityId
    if (accepted && typeof opportunityId === 'string' && message.siteId) {
      await manager.update(
        CrmOpportunityEntity,
        {
          id: opportunityId,
          originSiteId: message.siteId,
          ...(typeof pricingOpportunityId === 'string'
            ? { accountId: String(message.routingEvidence.accountId) }
            : {}),
          stage: In([Stage.NEW, Stage.QUALIFYING]),
        },
        { stage: Stage.QUOTED },
      )
    }
  })
}
