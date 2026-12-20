/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 采购开发信的草稿版本与品牌邮件确认接口
 */
import { http } from '@/api/http'

import type { roles } from './prospect'

interface Fact {
  role: keyof typeof roles
  summary: string
  published?: string
  matched?: number
  product: string
}
interface Edit {
  revision: number
  subject: string
  body: string
}
interface Brief {
  offer: string
  language: 'en' | 'zh'
}
export interface Draft extends Edit, Brief {
  source: 'model' | 'template'
  facts: Fact[]
}
interface Delivery {
  status: number
  threadId: string | null
  followDays: number
}
export interface LetterView {
  company: string
  role: string
  recipient: string
  model: string | null
  senders: { id: string; displayName: string; fromEmail: string }[]
  canSend: boolean
  facts: Fact[]
  draft: Draft | null
  delivery: Delivery | null
}
export function letterApi(id: string, candidate: string) {
  const url = '/growth/prospects/' + id + '/outreach/' + candidate
  return {
    view: async () => (await http.get<LetterView>(url)).data,
    generate: async (q: Brief & { revision: number }) =>
      (await http.post<Draft>(url + '/generate', q, { timeout: 35000 })).data,
    save: async (q: Edit) => (await http.put<Draft>(url, q)).data,
    send: async (
      q: Edit & { confirmed: boolean; basis: string; senderIdentityId: string; followDays: number },
    ) => (await http.post<Delivery>(url + '/send', q)).data,
  }
}
