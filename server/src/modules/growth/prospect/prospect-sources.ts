/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 采购公告、公开网页和美国进口商检索与证据标准化
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { isIP } from 'node:net'

import type { RunDto, Source } from './prospect.dto'
import type { Signal } from './prospect.entity'

type Row = Record<string, unknown>
export interface Candidate {
  name: string
  market: string
  signal: Signal
}
export interface Discovery {
  candidates: Candidate[]
  rows: number
  available: number | null
  spent: number | null
}

export class SourceError extends Error {}

export function reservation(input: RunDto) {
  // 所有费用以十分之一点为单位
  if (input.source === 'ted') {
    if (!/^\d{8}$/.test(input.term) || !input.start || !input.end || input.start > input.end)
      throw new SourceError('请填写 8 位 CPV 和有效的公告日期范围')
    return 0
  }
  if (!input.confirmSpend) throw new SourceError('请确认本次查询的点数消耗')
  if (input.source === 'importyeti') {
    if (input.market !== 'USA' || input.limit > 50 || !/[\p{L}\p{N}]/u.test(input.term))
      throw new SourceError('海运查询仅支持美国市场和有效产品词，每次最多 50 条')
    return input.limit
  }
  if (input.page !== 1 || input.limit > 20) throw new SourceError('网页搜索每次最多返回 20 条，不支持翻页')
  return 10
}

function clean(x: unknown, max = 260) {
  return typeof x === 'string'
    ? x
        .replace(/\p{Cc}+/gu, ' ')
        .replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[邮箱已隐藏]')
        .trim()
        .slice(0, max)
    : ''
}
function numberValue(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}
function items(value: unknown): string[] {
  if (Array.isArray(value)) return [...new Set(value.map(x => clean(x)).filter(Boolean))]
  if (typeof value === 'object' && value !== null) {
    const fields = value as Row
    return items(fields.eng ?? Object.values(fields)[0])
  }
  return clean(value) ? [clean(value)] : []
}
export function identity(c: Candidate) {
  if (c.signal.role === 'website') return 'host:' + c.name
  return (
    'org:'
    + c.market
    + ':'
    + c.name
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s.,，。]+/g, ' ')
      .trim()
  )
}

function notice(row: Row, input: RunDto): Candidate[] {
  const id = clean(row['publication-number'])
  if (!/^\d+-\d{4}$/.test(id)) return []
  const signal = {
    reference: id,
    link: `https://ted.europa.eu/en/notice/-/detail/${id}`,
    published: clean(row['publication-date'], 10),
    procedure: clean(row['procedure-identifier']),
    summary: items(row['notice-title'])[0] || id,
    main: items(row['main-classification-proc']).includes(input.term),
    deadline: items(row['deadline-receipt-tender-date-lot'])[0]?.slice(0, 10),
  }
  const winners = items(row['winner-country'])
  return [
    ...items(row['buyer-name']).map(name => ({
      name,
      market: input.market,
      signal: { ...signal, role: 'buyer' as const },
    })),
    ...items(row['winner-name']).map(name => ({
      name,
      market: winners.length === 1 && /^[A-Z]{3}$/.test(winners[0]) ? winners[0] : 'UNK',
      signal: { ...signal, role: 'winner' as const },
    })),
  ]
}

function importer(row: Row): Candidate[] {
  const name = clean(row.company_name)
  const path = clean(row.company_link)
  if (!name || !/^\/company\/[a-zA-Z0-9_-]+$/.test(path)) return []
  return [
    {
      name,
      market: 'USA',
      signal: {
        role: 'importer',
        link: 'https://www.importyeti.com' + path,
        reference: path,
        summary: items(row.product_description).slice(0, 4).join(' · '),
        matched: numberValue(row.matching_shipments),
        shipments: numberValue(row.company_total_shipments),
        share: numberValue(row.specialization),
        suppliers: items(row.company_suppliers).slice(0, 8),
        supplierCount: numberValue(row.total_suppliers),
      },
    },
  ]
}

function website(row: Row, input: RunDto): Candidate[] {
  let url: URL
  try {
    url = new URL(String(row.url))
  }
  catch {
    return []
  }
  const name = url.hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '')
  if (
    !['http:', 'https:'].includes(url.protocol)
    || url.username
    || url.password
    || url.port
    || isIP(name)
    || !/^[\w.-]+\.[a-z]{2,}$/.test(name)
    || /(^|\.)(localhost|internal|local|facebook\.com|youtube\.com|linkedin\.com|amazon\.com|alibaba\.com|instagram\.com|wikipedia\.org)$/.test(
      name,
    )
  )
    return []
  url.hash = ''
  url.search = ''
  const excerpt = clean(row.content).replace(/\+?\d[\d ()-]{8,}\d/g, '[号码已隐藏]')
  return [
    {
      name,
      market: input.market,
      signal: { role: 'website', link: url.href, reference: clean(row.title), summary: excerpt },
    },
  ]
}

export function parseResults(data: Row, input: RunDto): Discovery {
  const rows = input.source === 'ted' ? data.notices : input.source === 'tavily' ? data.results : data.data
  if (
    !Array.isArray(rows)
    || rows.length > input.limit
    || data.timedOut
    || rows.some(x => !x || typeof x !== 'object')
  )
    throw new SourceError('来源返回异常或检索超时，请检查查询与账单')
  const candidates = rows.flatMap((row: Row) =>
    input.source === 'ted'
      ? notice(row, input)
      : input.source === 'tavily'
        ? website(row, input)
        : importer(row),
  )
  if (rows.length && !candidates.length && input.source === 'importyeti')
    throw new SourceError('未识别进口商字段，请核对数据源和账单')
  const credits
    = input.source === 'ted'
      ? 0
      : input.source === 'importyeti'
        ? numberValue(data.requestCost)
        : numberValue((data.usage as Row)?.credits)
  return {
    rows: rows.length,
    candidates,
    available: numberValue(data.totalNoticeCount ?? data.totalCount) ?? null,
    spent: credits === undefined ? null : Math.ceil(credits * 10),
  }
}

@Injectable()
export class ProspectSources {
  constructor(private readonly config: ConfigService) {}
  options(source: Source) {
    const limit = Number(this.config.get('prospect.' + source + 'Limit'))
    const daily = Number.isSafeInteger(limit) && limit > 0 ? limit : 0
    return { enabled: source === 'ted' || Boolean(this.key(source) && daily), daily }
  }

  private key(source: Source) {
    return this.config.get<string>('prospect.' + source + 'Key')?.trim() ?? ''
  }

  async search(q: RunDto) {
    if (!this.options(q.source).enabled) throw new SourceError('数据源未配置或额度已关闭')
    const token = this.key(q.source)
    let url: string
    let init: RequestInit
    if (q.source === 'ted') {
      const query = `${q.mainOnly ? 'main-classification-proc' : 'classification-cpv'} = ${q.term} AND buyer-country = ${q.market} AND publication-date >= ${q.start!.replaceAll('-', '')} AND publication-date <= ${q.end!.replaceAll('-', '')}`
      url = 'https://api.ted.europa.eu/v3/notices/search'
      init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          limit: q.limit,
          page: q.page,
          fields: [
            'publication-number',
            'publication-date',
            'procedure-identifier',
            'notice-title',
            'buyer-name',
            'winner-name',
            'winner-country',
            'main-classification-proc',
            'deadline-receipt-tender-date-lot',
          ],
        }),
      }
    }
    else if (q.source === 'tavily') {
      url = 'https://api.tavily.com/search'
      init = {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: `${q.term} ${q.market}`,
          search_depth: 'basic',
          max_results: q.limit,
          include_usage: true,
          include_answer: false,
          include_raw_content: false,
        }),
      }
    }
    else {
      url = `https://data.importyeti.com/v1.0/product/${encodeURIComponent(q.term)}/companies?page_size=${q.limit}&offset=${(q.page - 1) * q.limit}`
      init = { headers: { IYApiKey: token, Accept: 'application/json' } }
    }
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000), redirect: 'error' })
    if (!response.ok) {
      const reason
        = ({ 401: '密钥无效', 403: '权限不足或点数不足', 429: '请求受限' } as Record<number, string>)[
          response.status
        ] ?? '请核对检索条件或来源服务'
      throw new SourceError(`来源返回 ${response.status}，${reason}`)
    }
    return parseResults((await response.json()) as Row, q)
  }
}
