/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 智能报价、审核邮件、成交跟踪与核价试算
 */
import { http, type PageResult } from '@/api/http'

import type { Intent, fields } from './follow'

export interface Project {
  id: string
  company: string
  recipient: string
  intent: Intent
  receivedAt: string
  inquiryNo: string | null
  stage: number | null
  lostReason: string | null
  quoteNo: string | null
  version: number | null
  status: number | null
  currency: string | null
  amount: number | null
  validUntil: string | null
  queued: boolean
  sentAt: string | null
  confirmed: boolean
  orderNo: string | null
  orderedAt: string | null
}
export interface PricingReport extends PageResult<Project> {
  orders: boolean
  inquiries: number
  drafts: number
  sent: number
  won: number
  converted: number
}
export interface Product {
  versionId: string
  code: string
  title: string
  zh: string
  product: string
  unit: string
  moq: number
  ref: string | null
  currency: string
  specs: Record<string, unknown>
  score: number
}
export interface Line {
  versionId: string
  quantity?: number
  price?: number
  cost?: number
}
export interface Form {
  lines: Line[]
  freight: number
  shipping: number
  other: number
  payment: string
  place: string
  leadDays?: number
  validDays: number
  incoterm: string
  language: 'en' | 'zh'
}
export interface PricingDetail {
  id: string
  company: string
  recipient: string
  from: string
  contact: string
  replyId: string
  afterSend:boolean
  needs: Partial<Record<keyof typeof fields, string>>
  text: string
  count: { unit: string | null; quantity: number } | null
  reason: string
  canPrice: boolean
  candidates: Product[]
  threshold: number
  inquiry: { id: string; no: string } | null
  opportunity: { id: string; no: string; stage: number } | null
  quote: {
    id: string
    no: string
    version: number
    revision: number
    amount: number
    currency: string
    validUntil: number
    status: number
    sentAt: number | null
    queued: boolean
    pdf: boolean
  } | null
  snapshot: {
    input: Form & { replyId: string; previous?: number }
    totals: { profit: number; cost: number; revenue: number; margin: number }
  } | null
}
export interface PriceMail {
  quoteId: string
  replyId: string
  revision: number
  pdfSha256: string
  subject: string
  body: string
  source: string
}
const base = '/growth/prospects/pricing'
export const pricing = {
  list: async (siteId: string, pageNo: number) =>
    (await http.get<PricingReport>(base, { params: { siteId, pageNo, pageSize: 12 } })).data,
  view: async (id: string, keyword?: string) =>
    (await http.get<PricingDetail>(base + '/' + id, { params: { keyword } })).data,
  intake: async (d: PricingDetail) =>
    (await http.post<PricingDetail>(base + '/' + d.id + '/intake', { replyId: d.replyId })).data,
  draft: async (d: PricingDetail, form: Form) =>
    (
      await http.post<PricingDetail>(base + '/' + d.id + '/draft', {
        ...form,
        replyId: d.replyId,
        previous: d.quote?.revision,
      })
    ).data,
  mail: async (d: PricingDetail) =>
    (
      await http.post<PriceMail>(
        base + '/' + d.id + '/mail',
        { replyId: d.replyId, quoteId: d.quote!.id, revision: d.quote!.revision },
        { timeout: 45000 },
      )
    ).data,
  send: async (id: string, m: PriceMail) => {
    const { subject, body, revision, quoteId, replyId, pdfSha256 } = m
    await http.post(base + '/' + id + '/send', {
      subject,
      body,
      revision,
      quoteId,
      replyId,
      pdfSha256,
      confirmed: true,
    })
  },
}
export function estimateQuote(f: Form) {
  if (
    !f.lines.length ||
    f.lines.some((l) => !l.quantity || !l.price || !l.cost) ||
    [f.shipping, f.other, f.freight].some((n) => !Number.isFinite(n))
  )
    return null
  const sum = (key: 'price' | 'cost') =>
    f.lines.reduce((s, l) => s + Number((l.quantity! * l[key]!).toFixed(2)), 0)
  const cost = Number((sum('cost') + f.shipping + f.other).toFixed(2))
  const revenue = Number((sum('price') + f.freight).toFixed(2))
  const profit = Number((revenue - cost).toFixed(2))
  if (!revenue) return null
  return {
    cost,
    revenue,
    profit,
    margin: Math.floor((Math.round(profit * 100) * 10000) / Math.round(revenue * 100)) / 10000,
  }
}
export function makeForm(d: PricingDetail): Form {
  if (d.snapshot) {
    const { lines, shipping, freight, other, incoterm, payment, place, leadDays, validDays, language } =
      d.snapshot.input
    return {
      lines: lines.map((l) => ({ ...l })),
      shipping,
      freight,
      other,
      incoterm,
      payment,
      place,
      leadDays,
      validDays,
      language,
    }
  }
  return {
    lines: [],
    shipping: 0,
    freight: 0,
    other: 0,
    incoterm: d.needs.terms?.toUpperCase() ?? '',
    place: d.needs.destination ?? '',
    payment: '',
    validDays: 14,
    language: /[\u4e00-\u9fff]/.test(d.text) ? 'zh' : 'en',
  }
}
