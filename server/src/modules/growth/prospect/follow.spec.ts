import { describe, expect, it, jest } from '@jest/globals'
import type { EntityManager } from 'typeorm'

import { localFollow } from './follow-writer'
import type { LetterPolicy } from './letter-policy'
import type { LetterText } from './letter-writer'
import type { ProspectLetter } from './letter.entity'
import { analyse, classify, grounded, redact, replyText } from './reply-analysis'
import { followBlocked, trusted } from './reply-record'
import type { ProspectReply } from './reply.entity'
import { canDeliverLetter } from '../../mail/delivery/letter-delivery'
import type { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import type { MailSenderIdentityEntity } from '../../mail/entities/mail-sender-identity.entity'
import type { MailThreadEntity } from '../../mail/entities/mail-thread.entity'

describe('回复意向、需求与建议', () => {
  it('报价需求提取保留原文，签名、引用和链接不进入模型', () => {
    const bodyText
      = 'Please quote 500 pcs of air filters CIF Hamburg by 2027-03-12.\nBest regards,\nPat pat@example.org\nOn Monday, Demo wrote:\nUnsubscribe'
    const text = replyText({ bodyText, bodyHtmlSanitized: null })
    expect(text).not.toContain('Pat')
    const result = analyse(text)
    expect(result.intent).toBe('rfq')
    expect(result.needs).toEqual({
      product: 'air filters',
      quantity: '500 pcs',
      terms: 'CIF',
      destination: 'Hamburg',
      deadline: '2027-03-12',
    })
    expect(result.advice).toContain('先确认规格')
    expect(redact('mail a@example.org https://example.org +86 138 0000 1234')).toBe('mail')
  })
  it('中文数量、规格、目的地、价格、交期识别，缺失字段不补值', () => {
    const result = analyse(
      '请报价，产品：过滤器，数量：300件，规格：100x300 mm，交期：30天，目的地：深圳，目标价：USD 4.20',
    )
    expect(result.needs).toMatchObject({
      quantity: '300件',
      product: '过滤器',
      spec: '100x300 mm',
      deadline: '30天',
      destination: '深圳',
      price: 'USD 4.20',
    })
    expect(analyse('Qty: 1,000 pcs, target USD 2.50.').needs).toMatchObject({
      quantity: '1,000 pcs',
      price: 'USD 2.50',
    })
    expect(analyse('Qty: 300').needs.quantity).toBe('300')
    const local = analyse('Send a sample')
    expect(
      grounded('Send a sample', local, { intent: 'sample', needs: { price: '$1', quantity: '200pcs' } })
        .needs,
    ).toEqual({})
  })
  it('退订和拒绝优先，报价邮件引用及退订页脚不视为主动拒绝', () => {
    expect(classify('Please unsubscribe me. Send a quote.')).toBe('unsubscribe')
    expect(classify('Please send a quote.\nClick here to unsubscribe')).toBe('rfq')
    expect(classify('Hello, please unsubscribe me.')).toBe('unsubscribe')
    expect(classify('谢谢，请退订。')).toBe('unsubscribe')
    expect(classify('请勿联系，请报价')).toBe('unsubscribe')
    expect(classify('No thanks, not interested in your prices.')).toBe('declined')
    expect(classify('Contact me next month')).toBe('later')
    expect(classify('可以寄样吗？')).toBe('sample')
    expect(classify('Please share a catalogue')).toBe('interest')
    expect(classify('OK')).toBe('other')
    expect(grounded('退订', analyse('退订'), { intent: 'rfq' }).intent).toBe('unsubscribe')
    expect(replyText({ bodyText: null, bodyHtmlSanitized: '<p>OK</p><blockquote>Quote</blockquote>' })).toBe(
      'OK',
    )
  })
  it('无回复不冒充有回复，询价只追问缺失字段', () => {
    const original = { offer: 'Filters', language: 'en' } as LetterText
    expect(localFollow(original, 'Demo', 'Rin', null)).not.toContain('Thank you for your reply')
    const body = localFollow(original, 'Demo', 'Rin', analyse('Quote 200 pcs CIF Hamburg'))
    expect(body).toContain('required specifications')
    expect(body).not.toContain('delivery destination')
  })
})
describe('可信回信与投递时复核', () => {
  const first = {
    id: 'm',
    direction: 2,
    threadId: 't',
    siteId: 's',
    mailboxId: 'box',
    deliveryStatus: 2,
    toAddresses: ['buyer@example.org'],
    createTime: new Date(1000),
    routingEvidence: { acceptedAt: new Date().toISOString() },
  } as unknown as MailMessageEntity
  const reply = {
    ...first,
    direction: 1,
    fromAddress: first.toAddresses[0],
    messageKind: 0,
    createTime: new Date(2000),
    routingEvidence: { routeDecision: 'UNIQUE', routeSiteId: 's' },
  }
  const thread = { id: 't', siteId: 's' } as MailThreadEntity
  it('只计入同站点、同邮箱、原收件人的真实业务回信', () => {
    expect(trusted(first, reply, thread)).toBe(true)
    for (const patch of [
      { messageKind: 1 },
      { messageKind: 2 },
      { messageKind: 3 },
      { siteId: 'x' },
      { mailboxId: 'x' },
      { threadId: 'x' },
      { fromAddress: 'unknown@example.org' },
      { routingEvidence: { routeDecision: 'AMBIGUOUS' } },
      { createTime: new Date(1) },
    ])
      expect(trusted(first, { ...reply, ...patch }, thread)).toBe(false)
  })
  it('未到期、稍后联系或历史拒绝时停止开发', async () => {
    const m = {
      existsBy: jest.fn<() => Promise<boolean>>().mockResolvedValue(false),
    } as unknown as EntityManager
    const row = { followDays: 3 } as ProspectLetter
    expect(await followBlocked(m, row, first, null)).toContain('尚未')
    expect(await followBlocked(m, row, first, { intent: 'later' } as ProspectReply)).toContain('稍后')
    jest.spyOn(m, 'existsBy').mockResolvedValue(true)
    expect(await followBlocked(m, row, first, { intent: 'rfq' } as ProspectReply)).toContain('退订')
  })
  it('新回复到达使旧二次信失效，在投递前再次拦截', async () => {
    const m = {
      findOneByOrFail: () => Promise.resolve({ messageId: 'm', secondAnchorId: 'old' }),
      existsBy: () => Promise.resolve(true),
      findOneBy: () => Promise.resolve(first),
      findOne: () => Promise.resolve({ id: 'new' }),
    } as unknown as EntityManager
    const msg = {
      ...first,
      routingEvidence: { secondLetter: true, senderIdentityId: 'sender', prospectLetterId: 'letter' },
    }
    const sender = { id: 'sender', siteId: 's', isVerified: true } as MailSenderIdentityEntity
    const policy = { allowed: () => Promise.resolve(true) } as unknown as LetterPolicy
    expect(await canDeliverLetter(m, msg, sender, policy)).toBe(false)
  })
})
