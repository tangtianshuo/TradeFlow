/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 防 SSRF 与防 DNS 重绑定的买家公开域名官网摘要抓取器（仅限 80/443 HTML 前 64 KiB、总超时 6 秒、最多 2 跳安全重定向）
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import * as http from 'node:http'
import type { IncomingMessage } from 'node:http'
import * as https from 'node:https'
import { isIP } from 'node:net'

import { PUBLIC_EMAIL_DOMAINS } from '../../crm/crm.constants'

const MAX_HTML_BYTES = 65_536
const DEFAULT_TIMEOUT_MS = 6_000
const MAX_REDIRECTS = 2
const MAX_EXCERPT_CHARS = 3_000

const EXTRA_PUBLIC_EMAIL_DOMAINS = new Set<string>([
  ...PUBLIC_EMAIL_DOMAINS,
  'yahoo.co.uk',
  'yahoo.co.jp',
  'yahoo.fr',
  'yahoo.de',
  'mac.com',
  'pm.me',
  'zoho.com',
  'gmx.com',
  'gmx.de',
  'web.de',
  'vip.qq.com',
  'vip.163.com',
  'yeah.net',
  'sina.cn',
  'sohu.com',
  'aliyun.com',
  '139.com',
  '189.cn',
  'yandex.ru',
  'bk.ru',
  'inbox.ru',
  'list.ru',
  'naver.com',
  'daum.net',
  'hanmail.net',
  'fastmail.com',
  'tutanota.com',
  'tuta.com',
  'mail.com',
])

const RESERVED_DOMAIN_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home.arpa',
  '.arpa',
]

export interface ResolvedDnsRecord {
  address: string
  family: number
}

export type BuyerDnsLookupFn = (hostname: string) => Promise<ResolvedDnsRecord[]>

export interface BuyerPinnedRequestOptions {
  protocol: 'https:' | 'http:'
  hostname: string
  port: number
  path: string
  headers: Record<string, string>
  servername?: string
  timeoutMs: number
  lookup: (
    hostname: string,
    options: { all?: boolean } | number,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | ResolvedDnsRecord[],
      family?: number,
    ) => void,
  ) => void
}

export interface BuyerClientRequestLike {
  on: (event: string, listener: (...args: unknown[]) => void) => unknown
  end: () => void
  destroy: (error?: Error) => void
  setTimeout: (msecs: number, callback?: () => void) => unknown
}

export type BuyerHttpRequester = (
  options: BuyerPinnedRequestOptions,
  onResponse: (res: IncomingMessage) => void,
) => BuyerClientRequestLike

export interface BuyerDomainResearchOptions {
  timeoutMs?: number
  lookupFn?: BuyerDnsLookupFn
  requestFn?: BuyerHttpRequester
  allowHttpFallback?: boolean
}

export interface BuyerWebResearchResult {
  domain: string
  isPublicEmailDomain: boolean
  fetched: boolean
  finalUrl: string | null
  title: string | null
  metaDescription: string | null
  textExcerpt: string | null
  skippedReason: string | null
}

function parseIpv4Uint32(raw: string): number | null {
  const parts = raw.split('.')
  if (parts.length !== 4)
    return null

  let result = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part))
      return null
    if (part.length > 1 && part.startsWith('0'))
      return null
    const num = Number(part)
    if (!Number.isInteger(num) || num < 0 || num > 255)
      return null
    result = ((result << 8) | num) >>> 0
  }
  return result >>> 0
}

function isForbiddenIpv4Uint32(n: number): boolean {
  const u = n >>> 0
  if ((u & 0xff000000) >>> 0 === 0x00000000)
    return true // 0.0.0.0/8 unspecified
  if ((u & 0xff000000) >>> 0 === 0x0a000000)
    return true // 10.0.0.0/8 RFC1918
  if ((u & 0xffc00000) >>> 0 === 0x64400000)
    return true // 100.64.0.0/10 CGNAT
  if ((u & 0xff000000) >>> 0 === 0x7f000000)
    return true // 127.0.0.0/8 loopback
  if ((u & 0xffff0000) >>> 0 === 0xa9fe0000)
    return true // 169.254.0.0/16 link-local / cloud metadata
  if ((u & 0xfff00000) >>> 0 === 0xac100000)
    return true // 172.16.0.0/12 RFC1918
  if ((u & 0xffffff00) >>> 0 === 0xc0000000)
    return true // 192.0.0.0/24 IETF protocol assignments
  if ((u & 0xffffff00) >>> 0 === 0xc0000200)
    return true // 192.0.2.0/24 TEST-NET-1
  if ((u & 0xffff0000) >>> 0 === 0xc0a80000)
    return true // 192.168.0.0/16 RFC1918
  if ((u & 0xfffe0000) >>> 0 === 0xc6120000)
    return true // 198.18.0.0/15 benchmarking
  if ((u & 0xffffff00) >>> 0 === 0xc6336400)
    return true // 198.51.100.0/24 TEST-NET-2
  if ((u & 0xffffff00) >>> 0 === 0xcb007100)
    return true // 203.0.113.0/24 TEST-NET-3
  if ((u & 0xf0000000) >>> 0 === 0xe0000000)
    return true // 224.0.0.0/4 multicast
  if ((u & 0xf0000000) >>> 0 === 0xf0000000)
    return true // 240.0.0.0/4 reserved & broadcast
  return false
}

/**
 * 将任意合法 IPv6（含 :: 零压缩、尾部点分十进制 IPv4 如 ::ffff:127.0.0.1 以及十六进制双组 ::ffff:7f00:1）
 * 规范化展开为 8 个 16-bit 无符号整数数组；格式不合法时返回 null
 */
function expandIpv6ToGroups(raw: string): number[] | null {
  if (!raw.includes(':'))
    return null

  let working = raw.toLowerCase()

  // 若尾部包含点分 IPv4（如 ::ffff:127.0.0.1 或 64:ff9b::169.254.169.254），先转换为两组 16-bit hex
  const lastColon = working.lastIndexOf(':')
  const tail = working.slice(lastColon + 1)
  if (tail.includes('.')) {
    const v4 = parseIpv4Uint32(tail)
    if (v4 === null)
      return null
    const high = ((v4 >>> 16) & 0xffff).toString(16)
    const low = (v4 & 0xffff).toString(16)
    working = `${working.slice(0, lastColon + 1)}${high}:${low}`
  }

  const doubleColonParts = working.split('::')
  if (doubleColonParts.length > 2)
    return null

  const parseHexSegmentList = (part: string): number[] | null => {
    if (!part)
      return []
    const segs = part.split(':')
    const nums: number[] = []
    for (const seg of segs) {
      if (!/^[0-9a-f]{1,4}$/.test(seg))
        return null
      nums.push(Number.parseInt(seg, 16))
    }
    return nums
  }

  if (doubleColonParts.length === 1) {
    const groups = parseHexSegmentList(doubleColonParts[0])
    return groups?.length === 8 ? groups : null
  }

  const left = parseHexSegmentList(doubleColonParts[0])
  const right = parseHexSegmentList(doubleColonParts[1])
  if (!left || !right)
    return null

  const missing = 8 - (left.length + right.length)
  if (missing < 1)
    return null

  return [...left, ...Array.from({ length: missing }, () => 0), ...right]
}

/**
 * 严格判定目标 IP 是否禁止用于外部买家背调请求（fail-closed：无法解析的格式一律返回 true）
 */
export function isForbiddenResearchIp(ip: string): boolean {
  const trimmed = ip.trim()
  if (!trimmed || trimmed.includes('%'))
    return true

  const unwrapped = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed

  const v4 = parseIpv4Uint32(unwrapped)
  if (v4 !== null)
    return isForbiddenIpv4Uint32(v4)

  const g = expandIpv6ToGroups(unwrapped)
  if (!g)
    return true

  const isZeroPrefix = (count: number) => g.slice(0, count).every(val => val === 0)
  const embeddedTailV4 = (((g[6] << 16) | g[7]) >>> 0)

  // :: unspecified & ::1 loopback & ::/96 IPv4-compatible IPv6 (e.g. ::127.0.0.1, ::7f00:1)
  if (isZeroPrefix(6))
    return true

  // ::ffff:0:0/96 IPv4-mapped IPv6（同时覆盖 ::ffff:127.0.0.1 与 ::ffff:7f00:1）
  if (isZeroPrefix(5) && g[5] === 0xffff)
    return isForbiddenIpv4Uint32(embeddedTailV4)

  // ::ffff:0:0:0/96 IPv4-translated IPv6 (RFC 2765)
  if (isZeroPrefix(4) && g[4] === 0xffff && g[5] === 0)
    return isForbiddenIpv4Uint32(embeddedTailV4)

  // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64 映射前缀
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g.slice(2, 6).every(v => v === 0) || g[2] === 1))
    return isForbiddenIpv4Uint32(embeddedTailV4)

  // 2002::/16 6to4 隧道内嵌 IPv4
  if (g[0] === 0x2002) {
    const v4In6to4 = (((g[1] << 16) | g[2]) >>> 0)
    if (isForbiddenIpv4Uint32(v4In6to4))
      return true
  }

  // fc00::/7 Unique Local (fc00:: ~ fdff::)
  if ((g[0] & 0xfe00) === 0xfc00)
    return true

  // fe80::/10 Link-Local & fec0::/10 Site-Local
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0)
    return true

  // ff00::/8 Multicast
  if ((g[0] & 0xff00) === 0xff00)
    return true

  // 2001:db8::/32 Documentation & 100::/64 Discard-Only
  if (g[0] === 0x2001 && g[1] === 0x0db8)
    return true
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0)
    return true

  return false
}

export function isPublicEmailDomain(domain: string): boolean {
  const normalized = domain.trim().toLowerCase().replace(/\.$/, '')
  return EXTRA_PUBLIC_EMAIL_DOMAINS.has(normalized)
}

function isIpLiteralOrNumericHost(hostname: string): boolean {
  const clean = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname
  if (!clean || isIP(clean) !== 0 || clean.includes(':'))
    return true
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(clean))
    return true
  if (/^[0-9.]+$/.test(clean))
    return true
  return false
}

function validateAndExtractDomain(rawInput: string): {
  domain: string | null
  initialUrl: string | null
  invalidReason?: string
} {
  const trimmed = rawInput.trim()
  if (!trimmed)
    return { domain: null, initialUrl: null, invalidReason: '域名为空' }

  let hostname: string
  let initialUrl: string

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    }
    catch {
      return { domain: null, initialUrl: null, invalidReason: 'URL 格式不合法' }
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
      return { domain: null, initialUrl: null, invalidReason: '仅允许 HTTP/HTTPS 协议' }
    if (parsed.username || parsed.password)
      return { domain: null, initialUrl: null, invalidReason: '禁止包含认证凭据的 URL' }
    if (
      parsed.port
      && !((parsed.protocol === 'https:' && parsed.port === '443') || (parsed.protocol === 'http:' && parsed.port === '80'))
    ) {
      return { domain: null, initialUrl: null, invalidReason: '禁止访问非标准端口（仅限 80/443）' }
    }
    hostname = parsed.hostname.toLowerCase().replace(/\.$/, '')
    initialUrl = `${parsed.protocol}//${hostname}/`
  }
  else {
    if (/[@:/\\?#\s]/.test(trimmed))
      return { domain: null, initialUrl: null, invalidReason: '域名包含非法字符、端口或凭据' }
    hostname = trimmed.toLowerCase().replace(/\.$/, '')
    initialUrl = `https://${hostname}/`
  }

  if (isIpLiteralOrNumericHost(hostname))
    return { domain: null, initialUrl: null, invalidReason: '禁止直接请求 IP 字面量主机' }

  if (
    hostname === 'localhost'
    || RESERVED_DOMAIN_SUFFIXES.some(suffix => hostname.endsWith(suffix))
  ) {
    return { domain: null, initialUrl: null, invalidReason: '禁止访问本地或内网保留域名' }
  }

  const domainSyntaxRe = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
  if (!domainSyntaxRe.test(hostname))
    return { domain: null, initialUrl: null, invalidReason: '域名语法不合法' }

  const tld = hostname.slice(hostname.lastIndexOf('.') + 1)
  if (/^\d+$/.test(tld))
    return { domain: null, initialUrl: null, invalidReason: '顶级域名不合法' }

  return { domain: hostname, initialUrl }
}

function validateHopUrl(urlStr: string): { url: URL | null, reason?: string } {
  let parsed: URL
  try {
    parsed = new URL(urlStr)
  }
  catch {
    return { url: null, reason: '重定向目标 URL 格式无效' }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    return { url: null, reason: '重定向目标协议不受允许' }
  if (parsed.username || parsed.password)
    return { url: null, reason: '重定向目标禁止包含认证凭据' }
  if (
    parsed.port
    && !((parsed.protocol === 'https:' && parsed.port === '443') || (parsed.protocol === 'http:' && parsed.port === '80'))
  ) {
    return { url: null, reason: '重定向目标禁止使用非 80/443 端口' }
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (isIpLiteralOrNumericHost(host))
    return { url: null, reason: '重定向目标禁止指向 IP 字面量' }
  if (host === 'localhost' || RESERVED_DOMAIN_SUFFIXES.some(s => host.endsWith(s)))
    return { url: null, reason: '重定向目标禁止指向本地保留域' }
  if (isPublicEmailDomain(host))
    return { url: null, reason: '重定向目标指向公共邮箱域名，已跳过' }

  return { url: parsed }
}

const defaultLookupFn: BuyerDnsLookupFn = async (hostname: string) => {
  const rows = await dnsLookup(hostname, { all: true, verbatim: true })
  return rows.map(r => ({ address: r.address, family: r.family }))
}

const defaultRequestFn: BuyerHttpRequester = (opts, onResponse) => {
  const mod = opts.protocol === 'https:' ? https : http
  const req = mod.request(
    {
      protocol: opts.protocol,
      hostname: opts.hostname,
      port: opts.port,
      path: opts.path,
      method: 'GET',
      headers: opts.headers,
      timeout: opts.timeoutMs,
      lookup: opts.lookup,
      ...(opts.protocol === 'https:' ? { servername: opts.servername ?? opts.hostname } : {}),
    },
    onResponse,
  )
  return req
}

function decodeHtmlEntities(input: string): string {
  return input
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', '\'')
    .replaceAll('&apos;', '\'')
    .replace(/&#(\d{1,6});/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
}

export function extractCleanHtmlSummary(rawHtml: string): {
  title: string | null
  metaDescription: string | null
  textExcerpt: string | null
} {
  const strippedNoise = rawHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(strippedNoise)
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 200) || null
    : null

  let metaDescription: string | null = null
  const metaTagRe = /<meta\b[^>]*>/gi
  let metaMatch: RegExpExecArray | null = metaTagRe.exec(strippedNoise)
  while (metaMatch !== null) {
    const tag = metaMatch[0]
    const isDesc = /\b(?:name|property)\s*=\s*["'](?:description|og:description)["']/i.test(tag)
    if (isDesc) {
      const contentMatch = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)
      if (contentMatch?.[1]) {
        const cleaned = decodeHtmlEntities(contentMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 400)
        if (cleaned) {
          metaDescription = cleaned
          break
        }
      }
    }
    metaMatch = metaTagRe.exec(strippedNoise)
  }

  const bodySource = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(strippedNoise)?.[1] ?? strippedNoise
  const plainText = decodeHtmlEntities(
    bodySource
      .replace(/<(?:br|hr|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_EXCERPT_CHARS)

  return {
    title,
    metaDescription,
    textExcerpt: plainText || null,
  }
}

interface SingleHopOutcome {
  kind: 'ok' | 'redirect' | 'blocked' | 'transport_error'
  statusCode?: number
  location?: string
  html?: string
  reason?: string
}

async function executePinnedHop(params: {
  targetUrl: URL
  deadline: number
  lookupFn: BuyerDnsLookupFn
  requestFn: BuyerHttpRequester
}): Promise<SingleHopOutcome> {
  const { targetUrl, deadline, lookupFn, requestFn } = params
  const hostname = targetUrl.hostname.toLowerCase().replace(/\.$/, '')

  if (Date.now() >= deadline)
    return { kind: 'transport_error', reason: '官网抓取总耗时超出 6 秒限制' }

  let records: ResolvedDnsRecord[]
  try {
    records = await lookupFn(hostname)
  }
  catch {
    return { kind: 'transport_error', reason: '目标域名 DNS 解析失败' }
  }

  if (!records.length)
    return { kind: 'transport_error', reason: '目标域名无可用 DNS 记录' }

  for (const rec of records) {
    if (isForbiddenResearchIp(rec.address)) {
      return {
        kind: 'blocked',
        reason: '目标域名解析结果包含受限私网、回环或云元数据 IP，已阻断请求',
      }
    }
  }

  const pinned = records[0]
  const pinnedIp = pinned.address
  const pinnedFamily = pinned.family === 6 || pinnedIp.includes(':') ? 6 : 4
  const remainingMs = Math.max(1, deadline - Date.now())

  return new Promise<SingleHopOutcome>((resolve) => {
    let settled = false
    let activeRes: IncomingMessage | null = null
    let reqRef: BuyerClientRequestLike | null = null

    const finish = (outcome: SingleHopOutcome) => {
      if (settled)
        return
      settled = true
      clearTimeout(hardTimer)
      resolve(outcome)
    }

    const hardTimer = setTimeout(() => {
      activeRes?.destroy()
      reqRef?.destroy(new Error('BUYER_RESEARCH_TIMEOUT'))
      finish({ kind: 'transport_error', reason: '官网连接或读取超时（6 秒上限）' })
    }, remainingMs)

    const protocol = targetUrl.protocol === 'https:' ? 'https:' : 'http:'
    const port = protocol === 'https:' ? 443 : 80
    const path = `${targetUrl.pathname || '/'}${targetUrl.search || ''}`

    const req = requestFn(
      {
        protocol,
        hostname,
        port,
        path,
        servername: hostname,
        timeoutMs: remainingMs,
        headers: {
          Host: hostname,
          'User-Agent': 'TradeFlow-CRM-BuyerResearch/1.0',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'Accept-Encoding': 'identity',
          Connection: 'close',
        },
        lookup: (_host, lookupOpts, callback) => {
          if (typeof lookupOpts === 'object' && lookupOpts?.all) {
            callback(null, [{ address: pinnedIp, family: pinnedFamily }])
            return
          }
          callback(null, pinnedIp, pinnedFamily)
        },
      },
      (res) => {
        activeRes = res
        const status = res.statusCode ?? 0

        if ([301, 302, 303, 307, 308].includes(status)) {
          const rawLoc: unknown = res.headers.location
          const location = typeof rawLoc === 'string'
            ? rawLoc
            : (Array.isArray(rawLoc) && typeof rawLoc[0] === 'string' ? rawLoc[0] : '')
          res.resume()
          res.destroy()
          if (!location.trim()) {
            finish({ kind: 'blocked', reason: '重定向响应缺少 Location 头' })
            return
          }
          finish({ kind: 'redirect', statusCode: status, location: location.trim() })
          return
        }

        if (status < 200 || status >= 300) {
          res.resume()
          res.destroy()
          finish({ kind: 'transport_error', statusCode: status, reason: `官网返回 HTTP ${status}` })
          return
        }

        const rawContentType: unknown = res.headers['content-type']
        const contentTypeStr = typeof rawContentType === 'string'
          ? rawContentType
          : (Array.isArray(rawContentType) && typeof rawContentType[0] === 'string' ? rawContentType[0] : '')
        const contentType = contentTypeStr.toLowerCase()
        if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
          res.resume()
          res.destroy()
          finish({ kind: 'blocked', reason: '响应非 text/html 网页内容，已跳过读取' })
          return
        }

        const chunks: Buffer[] = []
        let receivedBytes = 0

        res.on('data', (chunk: Buffer | string) => {
          if (settled)
            return
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          const remainingBytes = MAX_HTML_BYTES - receivedBytes
          if (buf.length >= remainingBytes) {
            if (remainingBytes > 0) {
              chunks.push(buf.subarray(0, remainingBytes))
              receivedBytes += remainingBytes
            }
            const html = Buffer.concat(chunks, receivedBytes).toString('utf8')
            finish({ kind: 'ok', statusCode: status, html })
            res.destroy()
            return
          }
          chunks.push(buf)
          receivedBytes += buf.length
        })

        res.on('end', () => {
          const html = Buffer.concat(chunks, receivedBytes).toString('utf8')
          finish({ kind: 'ok', statusCode: status, html })
        })

        res.on('error', () => {
          finish({ kind: 'transport_error', reason: '读取官网响应流中断' })
        })
      },
    )

    reqRef = req
    req.setTimeout(remainingMs, () => {
      req.destroy(new Error('BUYER_RESEARCH_SOCKET_TIMEOUT'))
      finish({ kind: 'transport_error', reason: '官网套接字响应超时' })
    })
    req.on('error', () => {
      finish({ kind: 'transport_error', reason: '官网连接失败或不可达' })
    })
    req.end()
  })
}

/**
 * 安全抓取海外买家企业公开官网首页摘要：
 * 1. 自动识别并跳过免费公共邮箱域名（零外部请求）
 * 2. 强制 80/443 端口、拒绝 URL 内嵌凭据与 IP 字面量
 * 3. DNS 全地址防 SSRF 校验 + Socket 级固定 IP 防 DNS Rebinding + 手动校验最多 2 跳重定向
 * 4. 总超时 6 秒，仅读取前 64 KiB HTML 并剥离 script/style 提取纯文本摘要，网络异常静默降级
 */
export async function fetchBuyerWebsiteSummary(
  rawDomain: string,
  options?: BuyerDomainResearchOptions,
): Promise<BuyerWebResearchResult> {
  const validated = validateAndExtractDomain(rawDomain)
  if (!validated.domain || !validated.initialUrl) {
    return {
      domain: rawDomain.trim().toLowerCase(),
      isPublicEmailDomain: false,
      fetched: false,
      finalUrl: null,
      title: null,
      metaDescription: null,
      textExcerpt: null,
      skippedReason: validated.invalidReason ?? '无效的域名输入',
    }
  }

  const domain = validated.domain
  if (isPublicEmailDomain(domain)) {
    return {
      domain,
      isPublicEmailDomain: true,
      fetched: false,
      finalUrl: null,
      title: null,
      metaDescription: null,
      textExcerpt: null,
      skippedReason: '免费公共邮箱域名，跳过企业官网抓取',
    }
  }

  const timeoutMs = Math.max(10, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const deadline = Date.now() + timeoutMs
  const lookupFn = options?.lookupFn ?? defaultLookupFn
  const requestFn = options?.requestFn ?? defaultRequestFn
  const allowHttpFallback = options?.allowHttpFallback !== false

  let currentUrlStr = validated.initialUrl
  let triedHttpFallback = false

  let hop = 0
  while (hop <= MAX_REDIRECTS) {
    const hopCheck = validateHopUrl(currentUrlStr)
    if (!hopCheck.url) {
      return {
        domain,
        isPublicEmailDomain: false,
        fetched: false,
        finalUrl: null,
        title: null,
        metaDescription: null,
        textExcerpt: null,
        skippedReason: hopCheck.reason ?? '目标 URL 安全校验未通过',
      }
    }

    const outcome = await executePinnedHop({
      targetUrl: hopCheck.url,
      deadline,
      lookupFn,
      requestFn,
    })

    if (outcome.kind === 'blocked') {
      return {
        domain,
        isPublicEmailDomain: false,
        fetched: false,
        finalUrl: null,
        title: null,
        metaDescription: null,
        textExcerpt: null,
        skippedReason: outcome.reason ?? '目标地址命中 SSRF 安全防线，已拦截',
      }
    }

    if (outcome.kind === 'redirect' && outcome.location) {
      if (hop >= MAX_REDIRECTS) {
        return {
          domain,
          isPublicEmailDomain: false,
          fetched: false,
          finalUrl: null,
          title: null,
          metaDescription: null,
          textExcerpt: null,
          skippedReason: `重定向次数超过安全上限（最多 ${MAX_REDIRECTS} 次）`,
        }
      }
      try {
        currentUrlStr = new URL(outcome.location, hopCheck.url).toString()
      }
      catch {
        return {
          domain,
          isPublicEmailDomain: false,
          fetched: false,
          finalUrl: null,
          title: null,
          metaDescription: null,
          textExcerpt: null,
          skippedReason: '重定向 Location URL 无法解析',
        }
      }
      hop += 1
      continue
    }

    if (outcome.kind === 'ok' && outcome.html !== undefined) {
      const summary = extractCleanHtmlSummary(outcome.html)
      return {
        domain,
        isPublicEmailDomain: false,
        fetched: true,
        finalUrl: hopCheck.url.toString(),
        title: summary.title,
        metaDescription: summary.metaDescription,
        textExcerpt: summary.textExcerpt,
        skippedReason: null,
      }
    }

    // 仅在首跳 HTTPS 传输层失败（非 SSRF 阻断）且剩余时间充足时，回退一次 80 端口 HTTP
    if (
      hop === 0
      && !triedHttpFallback
      && allowHttpFallback
      && hopCheck.url.protocol === 'https:'
      && Date.now() + 250 < deadline
    ) {
      triedHttpFallback = true
      currentUrlStr = `http://${domain}/`
      continue
    }

    return {
      domain,
      isPublicEmailDomain: false,
      fetched: false,
      finalUrl: null,
      title: null,
      metaDescription: null,
      textExcerpt: null,
      skippedReason: outcome.reason ?? '官网暂不可达，已静默降级为纯域名分析',
    }
  }

  return {
    domain,
    isPublicEmailDomain: false,
    fetched: false,
    finalUrl: null,
    title: null,
    metaDescription: null,
    textExcerpt: null,
    skippedReason: '重定向链路未收敛',
  }
}
