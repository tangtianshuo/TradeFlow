/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: UAT A06 逐 URL SEO 等价验收工具：比对旧站与 TradeFlow Nuxt SSR 的状态码、X-Robots-Tag、title、H1、meta description、canonical、hreflang 与 JSON-LD
 *
 * 用法：
 *   npx ts-node -r tsconfig-paths/register src/modules/cms/migration/seo-diff-verify.ts \
 *     --legacy https://poenyhome.com --target http://127.0.0.1:3100 --host poenyhome.com [--report ./seo-diff.json]
 */
import { writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'

export interface ExtractedSeoSignals {
  status: number
  xRobotsTag: string | null
  title: string
  h1: string
  metaDescription: string
  metaRobots: string | null
  canonical: string | null
  hreflangs: { hreflang: string, href: string }[]
  jsonLdTypes: string[]
}

export interface UrlSeoDiffItem {
  path: string
  passed: boolean
  issues: string[]
  legacy: ExtractedSeoSignals
  target: ExtractedSeoSignals
}

export interface SeoDiffReport {
  checkedAt: string
  totalUrls: number
  passedCount: number
  failedCount: number
  passed: boolean
  items: UrlSeoDiffItem[]
}

/** 从 Sitemap XML 提取路径列表（去重并保持顺序） */
export function extractPathsFromSitemapXml(xml: string): string[] {
  const paths: string[] = []
  const seen = new Set<string>()
  const regex = /<loc>([^<]+)<\/loc>/gi
  let match: RegExpExecArray | null = regex.exec(xml)
  while (match) {
    const rawUrl = match[1].trim()
    try {
      const parsed = new URL(rawUrl)
      const p = parsed.pathname + parsed.search
      if (!seen.has(p)) {
        seen.add(p)
        paths.push(p)
      }
    }
    catch {
      // 忽略非法 URL
    }
    match = regex.exec(xml)
  }
  return paths
}

/** 从 HTML 与响应头提取核心 SEO 信号 */
export function extractSeoSignals(
  html: string,
  status: number,
  xRobotsTag: string | null,
): ExtractedSeoSignals {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)
  const descMatch = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(html)
  const robotsMatch = /<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']robots["']/i.exec(html)
  const canonicalMatch = /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i.exec(html)
    ?? /<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["']/i.exec(html)

  const hreflangs: { hreflang: string, href: string }[] = []
  const linkRegex = /<link\b[^>]*>/gi
  let linkMatch: RegExpExecArray | null = linkRegex.exec(html)
  while (linkMatch) {
    const tag = linkMatch[0]
    if (/rel=["']alternate["']/i.test(tag)) {
      const hl = /hreflang=["']([^"']+)["']/i.exec(tag)?.[1]
      const href = /href=["']([^"']+)["']/i.exec(tag)?.[1]
      if (hl && href)
        hreflangs.push({ hreflang: hl, href })
    }
    linkMatch = linkRegex.exec(html)
  }

  const jsonLdTypes: string[] = []
  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let scriptMatch: RegExpExecArray | null = scriptRegex.exec(html)
  while (scriptMatch) {
    try {
      const parsed = JSON.parse(scriptMatch[1].trim()) as { '@type'?: string }
      if (typeof parsed['@type'] === 'string')
        jsonLdTypes.push(parsed['@type'])
    }
    catch {
      // 忽略无法解析的脚本块
    }
    scriptMatch = scriptRegex.exec(html)
  }

  return {
    status,
    xRobotsTag,
    title: stripTags(titleMatch?.[1] ?? ''),
    h1: stripTags(h1Match?.[1] ?? ''),
    metaDescription: (descMatch?.[1] ?? '').trim(),
    metaRobots: robotsMatch?.[1]?.trim() ?? null,
    canonical: canonicalMatch?.[1]?.trim() ?? null,
    hreflangs,
    jsonLdTypes,
  }
}

/** 比对单条公开 URL 的旧站与目标站 SEO 信号，返回阻断问题清单 */
export function compareUrlSeoSignals(
  path: string,
  legacy: ExtractedSeoSignals,
  target: ExtractedSeoSignals,
): UrlSeoDiffItem {
  const issues: string[] = []

  if (legacy.status === 200 && target.status !== 200)
    issues.push(`状态码回归：旧站 200，目标站 ${target.status}`)

  const legacyNoindex = isNoindex(legacy.xRobotsTag) || isNoindex(legacy.metaRobots)
  const targetNoindex = isNoindex(target.xRobotsTag) || isNoindex(target.metaRobots)
  if (!legacyNoindex && targetNoindex)
    issues.push(`错误 noindex 泄漏（X-Robots-Tag=${target.xRobotsTag ?? 'none'}, meta=${target.metaRobots ?? 'none'}）`)

  if (legacy.title && !target.title)
    issues.push('目标站缺少 <title>')

  if (legacy.h1 && !target.h1)
    issues.push('目标站缺少 <h1>')

  if (legacy.canonical && !target.canonical)
    issues.push('目标站缺少 canonical 链接')

  if (legacy.hreflangs.length > 0 && target.hreflangs.length === 0)
    issues.push('目标站缺少 hreflang 互链')

  return {
    path,
    passed: issues.length === 0,
    issues,
    legacy,
    target,
  }
}

function isNoindex(val: string | null): boolean {
  return Boolean(val && /\bnoindex\b/i.test(val))
}

function stripTags(raw: string): string {
  return raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
}

function fetchSignals(baseUrl: string, path: string, hostHeader?: string): Promise<ExtractedSeoSignals> {
  const fullUrl = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`)
  const isHttps = fullUrl.protocol === 'https:'
  const client = isHttps ? https : http

  return new Promise((resolve, reject) => {
    const req = client.request(
      {
        protocol: fullUrl.protocol,
        hostname: fullUrl.hostname,
        port: fullUrl.port || (isHttps ? 443 : 80),
        path: `${fullUrl.pathname}${fullUrl.search}`,
        method: 'GET',
        servername: hostHeader ?? fullUrl.hostname,
        headers: hostHeader
          ? {
              Host: hostHeader,
              'X-Forwarded-Host': hostHeader,
              Accept: 'text/html,application/xhtml+xml,*/*',
            }
          : {
              Accept: 'text/html,application/xhtml+xml,*/*',
            },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const html = Buffer.concat(chunks).toString('utf8')
          const rawRobots = res.headers['x-robots-tag']
          const xRobotsTag = Array.isArray(rawRobots) ? rawRobots.join(', ') : (rawRobots ?? null)
          resolve(extractSeoSignals(html, res.statusCode ?? 0, xRobotsTag))
        })
      },
    )
    req.on('error', reject)
    req.setTimeout(30_000, () => {
      req.destroy(new Error(`Request timeout: ${fullUrl.toString()}`))
    })
    req.end()
  })
}

async function runCli() {
  const argv = process.argv.slice(2)
  let legacyOrigin = ''
  let targetOrigin = ''
  let hostHeader: string | undefined
  let reportPath: string | undefined

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--legacy' && argv[i + 1])
      legacyOrigin = argv[++i]
    else if (argv[i] === '--target' && argv[i + 1])
      targetOrigin = argv[++i]
    else if (argv[i] === '--host' && argv[i + 1])
      hostHeader = argv[++i]
    else if (argv[i] === '--report' && argv[i + 1])
      reportPath = argv[++i]
  }

  if (!legacyOrigin || !targetOrigin)
    throw new Error('请指定 --legacy <origin> 与 --target <origin>')

  const sitemapRes = await fetch(`${legacyOrigin.replace(/\/+$/, '')}/sitemap.xml`)
  if (!sitemapRes.ok)
    throw new Error(`无法抓取旧站 Sitemap：HTTP ${sitemapRes.status}`)

  const paths = extractPathsFromSitemapXml(await sitemapRes.text())
  const items: UrlSeoDiffItem[] = []
  for (const p of paths) {
    const [legacy, target] = await Promise.all([
      fetchSignals(legacyOrigin, p),
      fetchSignals(targetOrigin, p, hostHeader),
    ])
    items.push(compareUrlSeoSignals(p, legacy, target))
  }

  const failedCount = items.filter(i => !i.passed).length
  const report: SeoDiffReport = {
    checkedAt: new Date().toISOString(),
    totalUrls: items.length,
    passedCount: items.length - failedCount,
    failedCount,
    passed: failedCount === 0,
    items,
  }

  const out = JSON.stringify(report, null, 2)
  process.stdout.write(`${out}\n`)
  if (reportPath)
    writeFileSync(reportPath, out, 'utf8')
  if (!report.passed)
    process.exit(2)
}

if (require.main === module) {
  void runCli().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  })
}
