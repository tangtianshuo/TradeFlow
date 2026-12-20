/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 采购岗位匹配、Hunter 域名检索与邮箱可投递性验证
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { isEmail, isFQDN } from 'class-validator'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

import { businessError } from '../../../common/exceptions/business-error'
import { parseEmailIdentity } from '../../crm/crm.utils'

const titles = [
  'procurement',
  'purchasing',
  'sourcing',
  'buyer',
  'category manager',
  'supply chain',
  'einkauf',
  'einkäufer',
  'einkaufsleiter',
  'achats',
  'acheteur',
  'compras',
  'comprador',
]
export const verificationStates = [
  'valid',
  'invalid',
  'accept_all',
  'unknown',
  'webmail',
  'disposable',
] as const
type Verification = (typeof verificationStates)[number]
export interface Person {
  id: string
  name: string
  email: string
  title: string
  confidence: number | null
  decisionMaker: boolean
  provenance: string
  source: string
  lastSeen: string
  status: Verification | 'unchecked'
  verifiedOn: string
  joined?: boolean
}

export class HunterFailure extends Error {}

export function corporateDomain(raw: string) {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '')
    .replace(/^www\./, '')
  if (
    !isFQDN(value, { require_tld: true })
    || value.length > 120
    || !parseEmailIdentity('x@' + value).corporateDomain
    || /(^|\.)(local|localhost|invalid|internal|test|example|gmail\.com|outlook\.com|yahoo\.com|hotmail\.com|gmx\.(de|net)|web\.de|linkedin\.com|facebook\.com|ted\.europa\.eu|importyeti\.com)$/.test(
      value,
    )
  )
    throw businessError('请核实企业官网，输入独立工作邮箱域名，如 company.de')
  return value
}
export function eligible(p: Person, now = Date.now()) {
  const age = now - Date.parse(p.verifiedOn)
  return p.status === 'valid' && age >= 0 && age <= 30 * 86400000
}

interface HunterEmail {
  type?: string
  value?: string
  first_name?: string
  last_name?: string
  position?: string
  position_raw?: string
  confidence?: number
  decision_maker?: boolean
  provenance?: string
  sources?: { uri?: string, last_seen_on?: string }[]
}
interface ResponseData {
  domain?: string
  emails?: HunterEmail[]
  email?: string
  status?: Verification
  accept_all?: boolean
  webmail?: boolean
  disposable?: boolean
  block?: boolean
  verification?: { date?: string } | null
}

export function candidates(rows: HunterEmail[], domain: string): Person[] {
  const found = new Map<string, Person>()
  for (const row of rows) {
    const { email, corporateDomain: company, isSharedMailbox, localPart } = parseEmailIdentity(row.value)
    const title = (row.position_raw ?? row.position ?? '').trim()
    const name = [row.first_name, row.last_name].filter(Boolean).join(' ').trim()
    if (
      row.type !== 'personal'
      || !email
      || !isEmail(email)
      || email.length > 160
      || isSharedMailbox
      || company !== domain
      || /^(buyer|buying|sourcing|purchases|orders|einkauf|team|purchasing|procurement)([._+-]|$)/i.test(
        localPart ?? '',
      )
      || !name
      || name.length > 120
      || /\b(media buyer|talent sourcing|recruiter)\b/i.test(title)
      || !titles.some(t => title.toLowerCase().includes(t))
      || found.has(email)
    )
      continue
    const source = row.sources?.find(s => s.uri?.startsWith('https://'))
    let host = ''
    if (source?.uri)
      try {
        host = new URL(source.uri).hostname
      }
      catch {
        /* 无效来源不做展示 */
      }
    found.set(email, {
      id: randomUUID(),
      name,
      title: title.slice(0, 80),
      email,
      confidence: typeof row.confidence === 'number' ? row.confidence : null,
      decisionMaker: row.decision_maker === true,
      provenance: row.provenance ?? '',
      source: host,
      lastSeen: source?.last_seen_on?.slice(0, 10) ?? '',
      status: 'unchecked',
      verifiedOn: '',
    })
  }
  return [...found.values()].sort(
    (a, b) => Number(b.decisionMaker) - Number(a.decisionMaker) || (b.confidence ?? 0) - (a.confidence ?? 0),
  )
}

@Injectable()
export class HunterClient {
  constructor(private readonly config: ConfigService) {}
  get daily() {
    const limit = Number(this.config.get('prospect.hunterLimit'))
    return Number.isSafeInteger(limit) && limit > 0 ? limit : 0
  }

  private get key() {
    return this.config.get<string>('prospect.hunterKey')?.trim() ?? ''
  }

  get enabled() {
    return !!this.key && this.key !== 'test-api-key' && this.daily > 0
  }

  private async request(path: string, params: Record<string, string>) {
    if (!this.enabled) throw new HunterFailure('Hunter 未启用')
    const url = new URL('https://api.hunter.io/v2/' + path)
    url.search = new URLSearchParams(params).toString()
    for (let i = 0; i < 2; i++) {
      const response = await fetch(url, {
        headers: { 'X-API-KEY': this.key, Accept: 'application/json' },
        signal: AbortSignal.timeout(25000),
        redirect: 'error',
      })
      if (response.status === 202 && path === 'email-verifier') {
        if (i === 0) await delay(1500)
        continue
      }
      if (response.status !== 200) {
        const hint
          = (
            { 401: '密钥不可用', 403: '请检查套餐权限或余额', 429: '已限流或额度不足' } as Record<
              number,
              string
            >
          )[response.status] ?? '请检查套餐、条件和账单'
        throw new HunterFailure(`Hunter 返回 ${response.status}，${hint}`)
      }
      const body = (await response.json()) as { data?: ResponseData }
      if (!body.data) throw new HunterFailure('Hunter 返回格式异常，请核对账单')
      return body.data
    }
    throw new HunterFailure('Hunter 仍在验证，请稍后核对结果和账单')
  }

  async search(domain: string) {
    const data = await this.request('domain-search', {
      domain,
      job_titles: titles.join(','),
      type: 'personal',
      limit: '10',
    })
    if (
      !Array.isArray(data.emails)
      || data.emails.length > 10
      || (data.emails.length && data.domain?.toLowerCase() !== domain)
    )
      throw new HunterFailure('Hunter 返回的企业域名或记录不符')
    return { people: candidates(data.emails, domain), spent: data.emails.length ? 10 : 0 }
  }

  async verify(person: Person): Promise<Person> {
    const data = await this.request('email-verifier', { email: person.email })
    if (
      data.email?.trim().toLowerCase() !== person.email
      || !data.status
      || !verificationStates.includes(data.status)
    )
      throw new HunterFailure('验证结果与候选邮箱不一致或缺少状态')
    const status = data.disposable
      ? 'disposable'
      : data.webmail
        ? 'webmail'
        : data.accept_all
          ? 'accept_all'
          : data.block
            ? 'unknown'
            : data.status
    return { ...person, status, verifiedOn: data.verification?.date?.slice(0, 10) ?? '' }
  }
}
