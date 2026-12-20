/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 报价邮件的终态与业务凭证同事务落库
 */
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../../order/order.constants'
import type { MailMessageEntity } from '../entities/mail-message.entity'
import { MAIL_DELIVERY_STATUS } from '../mail.constants'

export function isQuoteMail(message: MailMessageEntity) {
  const reference = message.routingEvidence?.recommendationTaskId
  return typeof reference === 'string' && reference.startsWith('quote:')
}

export async function saveDelivery(repo: Repository<MailMessageEntity>, message: MailMessageEntity, previous: number, now = new Date()) {
  if (!isQuoteMail(message)) {
    await repo.save(message)
    return
  }
  await repo.manager.transaction(async (manager) => {
    const messages = manager.getRepository(repo.target)
    const original = await messages.findOne({ where: { id: message.id }, lock: { mode: 'pessimistic_write' } })
    if (original?.deliveryStatus !== previous)
      throw new Error('报价邮件状态已变化，请刷新后核查')
    await messages.save(message)
    const accepted = message.deliveryStatus === MAIL_DELIVERY_STATUS.SMTP_ACCEPTED
    await manager.update(OrderQuoteEntity, {
      mailMessageId: message.id, status: In([ORDER_QUOTE_STATUS.DRAFT, ORDER_QUOTE_STATUS.READY_TO_SEND]),
    }, accepted
      ? { status: ORDER_QUOTE_STATUS.SENT, sentAt: now, frozenAt: now }
      : { mailMessageId: null })
  })
}
