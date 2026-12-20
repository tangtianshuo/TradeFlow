import { describe, expect, it, jest } from '@jest/globals'

import type { LetterWriter } from './letter-writer'
import { pricingMail } from './pricing-mail'
import { pricingTotals, quoteItems, matchScore, type Candidate } from './pricing-math'
import type { PricingDraft } from './pricing.dto'
import { parseCount } from './rfq-intake'
import type { OrderQuoteItemEntity } from '../../order/entities/order-quote-item.entity'
import type { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { requiresQuoteApproval } from '../../order/order.utils'

const sku: Candidate = {
  versionId: 'v',
  skuId: 's',
  code: 'AF-100',
  title: 'Air filter',
  zh: '空气过滤器',
  product: 'Industrial air filters',
  moq: 100,
  ref: '12.5',
  currency: 'USD',
  unit: 'pcs',
  specs: { size: '100x300 mm' },
}
const draft: PricingDraft = {
  replyId: 'r',
  lines: [{ versionId: 'v', price: 12.5, cost: 8, quantity: 500 }],
  freight: 150,
  shipping: 210,
  other: 40,
  leadDays: 30,
  validDays: 10,
  language: 'en',
  payment: 'T/T',
  place: 'Hamburg',
  incoterm: 'CIF',
}
describe('智能报价', () => {
  it('只拆分完整数量与单位，不猜测范围或欧式小数', () => {
    expect(parseCount('1,500 pcs')).toEqual({ quantity: 1500, unit: 'pcs' })
    expect(parseCount('3.5公斤')).toEqual({ quantity: 3.5, unit: '公斤' })
    for (const n of ['1,5 kg', '500-600件', '0', '还没确定']) expect(parseCount(n)).toBeNull()
  })
  it('型号优先，双语品名和规格均可匹配', () => {
    expect(matchScore(sku, { product: '空气过滤器' }, '')).toBeGreaterThan(0)
    expect(matchScore(sku, { spec: '100×300mm' }, '')).toBeGreaterThan(0)
    expect(matchScore(sku, {}, 'please quote AF-100')).toBeGreaterThan(
      matchScore(sku, { product: 'Air filter' }, ''),
    )
    expect(matchScore(sku, {}, 'AF-1000')).toBe(0)
  })
  it('以实际采购成本、物流及其他费用核价，采购成本不进入报价行', () => {
    expect(pricingTotals(draft)).toEqual({ revenue: 6400, cost: 4250, profit: 2150, margin: 0.3359 })
    const [item] = quoteItems(draft, [sku])
    expect(item).toMatchObject({ skuId: 's', skuVersionId: 'v', quantity: 500, unitPrice: 12.5 })
    expect(item).not.toHaveProperty('cost')
  })
  it('按行取分，审批边界保守处理，拦截亏损和未填成本', () => {
    const calc = (cost: number) =>
      pricingTotals({
        ...draft,
        lines: [{ versionId: 'v', price: 100, quantity: 100, cost }],
        shipping: 0,
        freight: 0,
        other: 0,
      })
    expect(requiresQuoteApproval(calc(85).margin)).toBe(false)
    expect(requiresQuoteApproval(calc(85.001).margin)).toBe(true)
    expect(() => calc(101)).toThrow()
    expect(() => calc(0)).toThrow()
  })
  it('拦截过期 SKU、低于起订量、重复和跨币种明细', () => {
    expect(() => quoteItems(draft, [])).toThrow()
    expect(() => quoteItems(draft, [{ ...sku, moq: 600 }])).toThrow()
    expect(() => quoteItems({ ...draft, lines: [...draft.lines, ...draft.lines] }, [sku])).toThrow()
    const second = { ...draft.lines[0], versionId: 'v2' }
    expect(() =>
      quoteItems({ ...draft, lines: [...draft.lines, second] }, [
        sku,
        { ...sku, versionId: 'v2', currency: 'EUR' },
      ]),
    ).toThrow()
  })
  it('报价邮件独立渲染金额，拒绝模型给出的折扣，模型不收到成本或客户资料', async () => {
    const json = jest.fn<() => Promise<object>>().mockResolvedValue({ question: '10% discount?' })
    const writer = { provider: () => Promise.resolve({}), json } as unknown as LetterWriter
    const q = {
      quoteGroupNo: 'QT-1',
      versionNo: 1,
      currency: 'USD',
      totalAmount: '6400',
      estimatedMarginRate: '0.3359',
      validUntil: new Date('2027-01-02'),
      incoterm: 'CIF',
      namedPlace: 'Hamburg',
      paymentTerms: 'T/T',
      leadTimeDays: 30,
    } as OrderQuoteEntity
    const item = {
      itemName: 'Air filter',
      skuCodeSnapshot: 'AF-100',
      quantity: '500',
      unit: 'pcs',
      unitPrice: '12.5',
    } as OrderQuoteItemEntity
    const mail = await pricingMail(writer, true, q, [item], 'en', 'Rin', 'North')
    expect(mail.source).toBe('template')
    expect(mail.body).toContain('USD 6400.00')
    expect(mail.body).toContain('Hello Rin')
    expect(mail.body).not.toMatch(/discount|0.3359/)
    json.mockResolvedValue({ question: 'Can you confirm the size?' })
    const zh = await pricingMail(writer, true, q, [item], 'zh', 'Rin', 'North')
    expect(zh.source).toBe('template')
    expect(zh.body).toContain('请确认以上型号')
    expect(json).toHaveBeenCalledWith({}, expect.any(String), { language: 'en', products: ['Air filter'] })
  })
})

describe('报价投递复核', () => {
  it('新回信、失效授权、附件摘要变化或过期均停止投递', async () => {
    const { canDeliverPricing } = await import('../../mail/delivery/pricing-delivery')
    type Args = Parameters<typeof canDeliverPricing>
    const msg = {
      siteId: 's',
      routingEvidence: { pricingReplyId: 'r', pdfSha256: 'hash' },
      toAddresses: ['a@example.org'],
      ccAddresses: [],
    } as unknown as Args[1]
    const sender = { siteId: 's', isVerified: true } as Args[2]
    const current = { id: 'r', intent: 'rfq' }
    const quote = {
      status: 0,
      estimatedMarginRate: '0.25',
      pdfSha256: 'hash',
      validUntil: new Date(Date.now() + 60000),
    }
    const manager = {
      findOne: () => Promise.resolve(current),
      findOneBy: (entity: { name: string }) =>
        Promise.resolve(entity.name === 'ProspectLetter' ? { quoteGroupNo: 'QT' } : quote),
      existsBy: () => Promise.resolve(true),
    } as unknown as Args[0]
    const send = (allowed = true) =>
      canDeliverPricing(manager, msg, sender, {
        allowed: () => Promise.resolve(allowed),
      } as unknown as Args[3])
    expect(await send()).toBe(true)
    expect(await send(false)).toBe(false)
    current.id = 'new'
    expect(await send()).toBe(false)
    current.id = 'r'
    quote.pdfSha256 = 'changed'
    expect(await send()).toBe(false)
    quote.pdfSha256 = 'hash'
    quote.validUntil = new Date(0)
    expect(await send()).toBe(false)
  })
})
