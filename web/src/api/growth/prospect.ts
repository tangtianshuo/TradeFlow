/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 获客中心任务、来源证据与审核接口
 */
import { http, type PageResult } from '@/api/http'

export const sources = {
  ted: '欧盟采购 · TED',
  tavily: '企业搜索 · Tavily',
  importyeti: '美国海运 · ImportYeti',
}
export type Source = keyof typeof sources
export const reviews = { pending: '待审核', kept: '已保留', ignored: '已忽略' }
export type Review = keyof typeof reviews
export const roles = { buyer: '采购方', winner: '中标方', website: '候选网站', importer: '进口商' }
interface Availability {
  enabled: boolean
  daily: number
}
export interface Options {
  sites: { id: string; name: string }[]
  products: { id: string; code: string; title: string; siteId: string }[]
  tavily: Availability
  importyeti: Availability
}
export interface RunInput {
  siteId: string
  requestId: string
  productId?: string
  term: string
  source: Source
  market: string
  limit: number
  page: number
  start?: string
  end?: string
  mainOnly?: boolean
  confirmSpend?: boolean
}
export interface Run {
  id: string
  product: string
  input: RunInput
  source: Source
  state: 'queued' | 'running' | 'done' | 'failed'
  error: string
  reserved: number
  spent: number | null
  rows: number
  found: number
  added: number
  available: number | null
  createTime: number
  updateTime: number
}
export interface Signal {
  role: keyof typeof roles
  link: string
  reference: string
  summary: string
  procedure?: string
  published?: string
  deadline?: string
  main?: boolean
  matched?: number
  shipments?: number
  share?: number
  suppliers?: string[]
  supplierCount?: number
}
export interface Evidence {
  signal: Signal
  source: Source
  time: number
  term: string
  product: string
  id: string
}
export interface Company {
  id: string
  name: string
  market: string
  status: Review
  note: string
  crmJoinedAt: number | null
  lastSeen: number
  latest?: Evidence
}
export interface Pool extends PageResult<Company> {
  counts: Partial<Record<Review, number>>
}
export interface Detail {
  company: Company
  evidence: Evidence[]
}
const base = '/growth/prospects'
interface Page {
  siteId: string
  pageNo: number
  pageSize: number
}
export const prospects = {
  options: async () => (await http.get<Options>(base + '/options')).data,
  run: async (input: RunInput) => (await http.post<string>(base + '/runs', input)).data,
  runs: async (params: Page) => (await http.get<PageResult<Run>>(base + '/runs', { params })).data,
  pool: async (
    params: Page & {
      keyword?: string
      runId?: string
      source?: Source
      role?: keyof typeof roles
      status?: Review
    },
  ) => (await http.get<Pool>(base, { params })).data,
  detail: async (id: string) => (await http.get<Detail>(base + '/' + id)).data,
  review: async (id: string, status: Review, note: string) =>
    http.put(base + '/' + id + '/review', { status, note }),
}

export const verificationLabels = {
  unchecked: '待验证',
  valid: '验证有效',
  invalid: '无效',
  accept_all: '全域接收',
  unknown: '暂无法确认',
  webmail: '公共邮箱',
  disposable: '一次性邮箱',
}
export interface BuyerCandidate {
  id: string
  name: string
  title: string
  email: string
  confidence: number | null
  decisionMaker: boolean
  provenance: string
  source: string
  lastSeen: string
  status: keyof typeof verificationLabels
  verifiedOn: string
  blocked: boolean
  eligible: boolean
  joined?: boolean
}
export interface HunterState {
  enabled: boolean
  daily: number
  domain: string | null
  searchedAt: number | null
  latest: {
    id: string
    state: 'queued' | 'running' | 'done' | 'failed'
    message: string
    spent: number | null
    reserved: number
    updated: number
  } | null
  people: BuyerCandidate[]
}
interface Selection {
  domain?: string
  candidateId?: string
}
export interface CrmLink {
  accountId: string
  accountNo: string
  contactId: string | null
  existing: boolean
}
export const prospectContacts = {
  customer: async (id: string) => (await http.get<{ accountId: string }>(base + '/' + id + '/customer')).data,
  list: async (id: string) => (await http.get<HunterState>(base + '/' + id + '/people')).data,
  request: async (id: string, params: Selection & { requestId: string; confirmSpend: boolean }) =>
    (await http.post<string>(base + '/' + id + '/hunter', params)).data,
  accept: async (id: string, params: Selection) =>
    (await http.post<CrmLink>(base + '/' + id + '/accept', params)).data,
}

export function prospectRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 15) | 64
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128
  return Array.from(
    bytes,
    (n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0'),
  ).join('')
}
