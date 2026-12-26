import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { OrderQuoteMailSendHandler } from './quote-mail-send.handler'
import { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import { CrmMailPortRegistry } from '../../crm/crm-ports.registry'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../order.constants'

function makeQuote(overrides: Partial<OrderQuoteEntity> = {}): OrderQuoteEntity {
  const quote = new OrderQuoteEntity()
  quote.id = overrides.id ?? 'quote-1'
  quote.quoteGroupNo = overrides.quoteGroupNo ?? 'QT-20261213-000001'
  quote.versionNo = overrides.versionNo ?? 2
  quote.siteId = overrides.siteId ?? 'site-1'
  quote.opportunityId = overrides.opportunityId ?? 'opp-1'
  quote.accountId = overrides.accountId ?? 'acc-1'
  quote.ownerId = overrides.ownerId ?? 'sales-1'
  quote.creator = overrides.creator ?? 'sales-1'
  quote.currency = overrides.currency ?? 'USD'
  quote.totalAmount = overrides.totalAmount ?? '11000.00'
  quote.status = overrides.status ?? ORDER_QUOTE_STATUS.READY_TO_SEND
  quote.pdfStorageKey = overrides.pdfStorageKey !== undefined ? overrides.pdfStorageKey : 'private/order/quotes/site-1/quote-1/quote.pdf'
  quote.mailMessageId = overrides.mailMessageId ?? null
  quote.frozenAt = overrides.frozenAt ?? null
  return quote
}

function buildTask(payload: Record<string, unknown>): OutboxTaskEntity {
  const task = new OutboxTaskEntity()
  task.id = 'mail-task-1'
  task.taskType = 'order.quote.mail_send'
  task.idempotencyKey = 'order:quote:mail:quote-1:20261213T0800'
  task.payload = { pdfStorageKey: 'private/order/quotes/site-1/quote-1/quote.pdf', ...payload }
  task.isOutbound = true
  return task
}

describe('OrderQuoteMailSendHandler', () => {
  let quoteRepo: { findOne: jest.Mock<() => Promise<OrderQuoteEntity | null>>, save: jest.Mock }
  let registry: CrmMailPortRegistry
  let enqueueOneToOneMail: jest.Mock<() => Promise<{ mailMessageId: string, outboxTaskId?: string | null }>>
  let handler: OrderQuoteMailSendHandler

  beforeEach(() => {
    quoteRepo = {
      findOne: jest.fn<() => Promise<OrderQuoteEntity | null>>().mockResolvedValue(null),
      save: jest.fn((entity: OrderQuoteEntity) => Promise.resolve(entity)),
    }
    enqueueOneToOneMail = jest.fn<() => Promise<{ mailMessageId: string, outboxTaskId?: string | null }>>()
      .mockResolvedValue({ mailMessageId: 'mail-1', outboxTaskId: 'smtp-task-1' })
    registry = new CrmMailPortRegistry()
    registry.register({
      checkSuppression: jest.fn(() => Promise.resolve({ suppressed: false } as never)),
      enqueueOneToOneMail: enqueueOneToOneMail,
    })
    Object.assign(quoteRepo, { manager: { transaction: (run: (manager: unknown) => unknown) => run({ getRepository: () => quoteRepo }) } })
    handler = new OrderQuoteMailSendHandler(
      quoteRepo as unknown as Repository<OrderQuoteEntity>,
      registry,
    )
  })

  it('缺少 quoteId 或收件邮箱的任务应抛错退避', async () => {
    await expect(handler.handle(buildTask({ quoteId: 'quote-1' }))).rejects.toThrow('缺少')
    await expect(handler.handle(buildTask({ recipientEmail: 'buyer@example.com' }))).rejects.toThrow('缺少')
    expect(enqueueOneToOneMail).not.toHaveBeenCalled()
  })

  it('报价已存在发送证据时应跳过，防止并发重复投递', async () => {
    quoteRepo.findOne.mockResolvedValueOnce(makeQuote({ mailMessageId: 'mail-already', status: ORDER_QUOTE_STATUS.SENT }))

    const outcome = await handler.handle(buildTask({ quoteId: 'quote-1', recipientEmail: 'buyer@example.com' }))

    expect(outcome).toEqual({
      outcome: 'succeeded',
      result: { skipped: true, reason: '报价已存在发送证据', mailMessageId: 'mail-already' },
    })
    expect(enqueueOneToOneMail).not.toHaveBeenCalled()
  })

  it('排队后附件或版本已被替代时不投递', async () => {
    quoteRepo.findOne.mockResolvedValueOnce(makeQuote({ status: ORDER_QUOTE_STATUS.SUPERSEDED }))
    await handler.handle(buildTask({ quoteId: 'quote-1', recipientEmail: 'buyer@example.com' }))
    quoteRepo.findOne.mockResolvedValueOnce(makeQuote({ pdfStorageKey: 'new.pdf' }))
    await handler.handle(buildTask({ quoteId: 'quote-1', recipientEmail: 'buyer@example.com' }))
    expect(enqueueOneToOneMail).not.toHaveBeenCalled()
  })

  it('报价编辑清除附件后旧任务失效，不允许重试时附上新文件', async () => {
    quoteRepo.findOne.mockResolvedValueOnce(makeQuote({ pdfStorageKey: null }))
    const outcome = await handler.handle(buildTask({ quoteId: 'quote-1', recipientEmail: 'buyer@example.com' }))
    expect(outcome).toMatchObject({ outcome: 'succeeded', result: { skipped: true } })
    expect(enqueueOneToOneMail).not.toHaveBeenCalled()
  })

  it('排队只绑定邮件与附件，等待 SMTP 接受', async () => {
    const quote = makeQuote()
    quoteRepo.findOne.mockResolvedValueOnce(quote)

    const outcome = await handler.handle(buildTask({
      quoteId: 'quote-1',
      recipientEmail: 'buyer@example.com',
      senderIdentityId: 'identity-1',
      subject: 'Quotation QT-20261213-000001',
    }))

    expect(outcome.outcome).toBe('succeeded')
    expect(enqueueOneToOneMail).toHaveBeenCalledWith(expect.objectContaining({
      toEmail: 'buyer@example.com',
      senderIdentityId: 'identity-1',
      subject: 'Quotation QT-20261213-000001',
      attachmentStorageKey: 'private/order/quotes/site-1/quote-1/quote.pdf',
      attachmentFileName: 'Quotation-QT-20261213-000001-v2.pdf',
      siteId: 'site-1',
    }), expect.anything())
    expect(quote.mailMessageId).toBe('mail-1')
    expect(quote.status).toBe(ORDER_QUOTE_STATUS.READY_TO_SEND)
    expect(quote.sentAt).toBeFalsy()
    expect(quote.frozenAt).toBeNull()
  })

  it('Mail 端口投递失败应抛错退避，版本保持未冻结', async () => {
    quoteRepo.findOne.mockResolvedValueOnce(makeQuote())
    enqueueOneToOneMail.mockRejectedValueOnce(new Error('品牌邮箱未配置'))

    await expect(handler.handle(buildTask({ quoteId: 'quote-1', recipientEmail: 'buyer@example.com' })))
      .rejects.toThrow('品牌邮箱未配置')
    expect(quoteRepo.save).not.toHaveBeenCalled()
  })

  it('传入自定义 bodyHtml 时应清洗危险脚本并透传，且携带 opportunityId 归入商机邮件会话', async () => {
    const quote = makeQuote({ opportunityId: 'opp-solo-1', accountId: 'acc-solo-1' })
    quoteRepo.findOne.mockResolvedValueOnce(quote)

    const outcome = await handler.handle(buildTask({
      quoteId: 'quote-1',
      recipientEmail: 'buyer@example.com',
      subject: 'Re: Eyewash Inquiry & Quotation',
      bodyHtml: '<script>alert(1)</script><p onclick="steal()">Dear Buyer, custom quote body here.</p>',
    }))

    expect(outcome.outcome).toBe('succeeded')
    expect(enqueueOneToOneMail).toHaveBeenCalledWith(expect.objectContaining({
      accountId: 'acc-solo-1',
      opportunityId: 'opp-solo-1',
      toEmail: 'buyer@example.com',
      subject: 'Re: Eyewash Inquiry & Quotation',
      bodyHtml: '<p>Dear Buyer, custom quote body here.</p>',
    }), expect.anything())
  })
})
