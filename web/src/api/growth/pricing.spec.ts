import { describe, expect, it } from 'vitest'

import { estimateQuote, makeForm, type PricingDetail } from './pricing'

describe('核价表单', () => {
  it('读取询价条款，不擅自填采购成本或承诺交期', () => {
    const d = {
      needs: { terms: 'cif', destination: 'Hamburg', price: 'USD 4' },
      text: 'quote',
    } as PricingDetail
    const form = makeForm(d)
    expect(form).toMatchObject({ incoterm: 'CIF', place: 'Hamburg', lines: [] })
    expect(form.leadDays).toBeUndefined()
    form.lines = [{ versionId: 'a', quantity: 500, price: 12.5 }]
    expect(estimateQuote(form)).toBeNull()
  })
  it('多行毛利计算和审批边界与服务端保持一致', () => {
    const form = makeForm({ needs: {}, text: '' } as PricingDetail)
    Object.assign(form, {
      shipping: 210,
      other: 40,
      freight: 150,
      lines: [
        { versionId: 'a', quantity: 400, price: 12.5, cost: 8 },
        { versionId: 'b', quantity: 100, price: 12.5, cost: 8 },
      ],
    })
    expect(estimateQuote(form)).toEqual({ revenue: 6400, cost: 4250, profit: 2150, margin: 0.3359 })
  })
})
