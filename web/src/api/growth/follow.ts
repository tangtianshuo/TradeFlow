/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 智能跟单队列与站点转化汇总接口
 */
import { http, type PageResult } from '@/api/http'

export const intents = {
  rfq: '询价',
  sample: '索样',
  interest: '有兴趣',
  later: '稍后联系',
  declined: '拒绝',
  unsubscribe: '退订',
  other: '待判断',
}
export type Intent = keyof typeof intents
export const fields = {
  product: '产品',
  spec: '规格',
  quantity: '数量',
  terms: '贸易条款',
  destination: '目的地',
  deadline: '交期',
  price: '目标价',
}
export interface FollowRow {
  id: string
  company: string
  recipient: string
  secondAt: number | null
  subject: string
  threadId: string
  sentAt: number
  receivedAt: number | null
  intent: Intent | null
  secondStatus: number | null
  dueAt: number
}
export interface FollowDetail {
  accountId: string
  id: string
  subject: string
  recipient: string
  from: string
  senderIdentityId: string
  threadId: string
  analysis: {
    intent: Intent
    source: 'manual' | 'model' | 'local' | 'history'
    needs: Partial<Record<keyof typeof fields, string>>
    advice: string
  } | null
  text: string
  reason: string
  draft: { subject: string; body: string; source: 'model' | 'template' } | null
  secondStatus: number | null
  revision: number
  anchorId: string
}
export const providers = { ted: 'TED', tavily: 'Tavily', importyeti: 'ImportYeti', hunter: 'Hunter' }
export interface Metrics {
  discovered: number
  joined: number
  sent: number
  replied: number
  rfq: number
  won: number
  seconds: number
  afterSecond: number
  usage: { source: keyof typeof providers; credits: number; unsettled: number }[]
}
const base = '/growth/prospects/follow'
export const follow = {
  list: async (siteId: string, pageNo: number, intent?: string) =>
    (await http.get<PageResult<FollowRow>>(base, { params: { siteId, pageNo, pageSize: 12, intent } })).data,
  metrics: async (siteId: string, days: string) =>
    (await http.get<Metrics>(base + '/metrics', { params: { siteId, days } })).data,
  view: async (id: string) => (await http.get<FollowDetail>(base + '/' + id)).data,
  review: async (d: FollowDetail, intent: Intent) =>
    (await http.post<FollowDetail>(base + '/' + d.id + '/review', { replyId: d.anchorId, intent })).data,
  generate: async (d: FollowDetail) =>
    (
      await http.post<FollowDetail>(
        base + '/' + d.id + '/generate',
        { revision: d.revision, anchorId: d.anchorId },
        { timeout: 35000 },
      )
    ).data,
  save: async (d: FollowDetail, send?: { basis: string; followDays: number }) => {
    const data = {
      revision: d.revision,
      anchorId: d.anchorId,
      subject: d.draft!.subject,
      body: d.draft!.body,
    }
    const url = base + '/' + d.id
    return send
      ? (
        await http.post<FollowDetail>(url + '/send', {
          ...data,
          ...send,
          confirmed: true,
          senderIdentityId: d.senderIdentityId,
        })
      ).data
      : (await http.put<FollowDetail>(url, data)).data
  },
}
export function estimate(
  usage: Metrics['usage'],
  rates: Partial<Record<keyof typeof providers, number | undefined>>,
  extra: number,
) {
  let amount = extra
  for (const line of usage) {
    const rate = rates[line.source]
    if (line.credits > 0 && (rate == null || !Number.isFinite(rate) || rate < 0)) return null
    amount += line.credits * (rate ?? 0)
  }
  return Math.round(amount * 100) / 100
}
export function rate(n: number, total: number) {
  return total ? ((100 * n) / total).toFixed(1) + '%' : '—'
}
