/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多独立站 Host 解析、重定向 URL 拼接、语种协商与预览路径处理工具
 */

import type { StorefrontLocale } from '~/types/storefront'

const VALID_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/
const LOCALE_SEGMENT_PATTERN = /^(?:en(?:-[a-z]{2})?|zh(?:-(?:cn|hans|tw|hk))?)$/i

/**
 * 规范化请求 Host（优先读取受控网关透传的 X-Forwarded-Host 首段，回退 Host）：
 * - 转小写、去首尾空白与端口后缀
 * - 非法域名字符返回 null，由上层按未知站点返回 404
 */
export function normalizeSiteHost(rawHost: string | undefined | null): string | null {
  if (!rawHost)
    return null

  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? ''
  if (!first)
    return null

  // 剥离端口号（不接受未括起的 IPv6 冒号形态）
  const hostWithoutPort = first.replace(/:\d+$/, '')
  if (!hostWithoutPort || hostWithoutPort.length > 253)
    return null

  if (!VALID_HOST_PATTERN.test(hostWithoutPort))
    return null

  return hostWithoutPort
}

/** 从请求头集合提取规范化 Host */
export function extractHostFromHeaders(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const forwarded = Array.isArray(headers['x-forwarded-host'])
    ? headers['x-forwarded-host'][0]
    : headers['x-forwarded-host']
  const direct = Array.isArray(headers.host) ? headers.host[0] : headers.host
  return normalizeSiteHost(forwarded || direct)
}

/** 从标准化语言标签推导 P0 支持语种（仅 zh-CN / en） */
export function resolveSupportedLocale(rawLocale: string | undefined | null): StorefrontLocale {
  if (!rawLocale)
    return 'en'
  const lower = rawLocale.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh-CN' : 'en'
}

/** 判断路径首段是否为受支持的多语言前缀（如 en / zh-CN / zh / en-US） */
export function isLocalePathSegment(
  segment: string | undefined | null,
  supportedLocales?: string[],
): boolean {
  if (!segment)
    return false
  const trimmed = segment.trim()
  if (!LOCALE_SEGMENT_PATTERN.test(trimmed))
    return false
  if (!supportedLocales?.length)
    return true
  const normalized = resolveSupportedLocale(trimmed)
  return supportedLocales.map(item => resolveSupportedLocale(item)).includes(normalized)
}

/** 从 URL 路径首段提取语种与剥离语种前缀后的子路径 */
export function extractLocaleFromPath(
  rawPath: string | undefined | null,
  supportedLocales?: string[],
): { locale: StorefrontLocale | null, strippedPath: string } {
  if (!rawPath)
    return { locale: null, strippedPath: '/' }

  const [pathOnly] = rawPath.split(/[?#]/)
  const segments = pathOnly.split('/').filter(Boolean)
  const first = segments[0]

  if (first && isLocalePathSegment(first, supportedLocales)) {
    const rest = segments.slice(1).join('/')
    return {
      locale: resolveSupportedLocale(first),
      strippedPath: rest ? `/${rest}` : '/',
    }
  }

  return {
    locale: null,
    strippedPath: segments.length > 0 ? `/${segments.join('/')}` : '/',
  }
}

/**
 * 按优先级协商站点启用语种：
 * 1. 路径前缀（/{locale}/...）
 * 2. URL 参数（?lang= / ?locale=）
 * 3. 持久化 Cookie
 * 4. 站点默认语种 / Accept-Language
 */
export function negotiateSiteLocale(options: {
  pathLocale?: string | null
  queryLocale?: string | null
  cookieLocale?: string | null
  siteDefaultLocale?: string | null
  acceptLanguage?: string | null
  supportedLocales?: string[]
}): StorefrontLocale {
  const allowed = (options.supportedLocales?.length ? options.supportedLocales : ['en', 'zh-CN'])
    .map((item) => resolveSupportedLocale(item))

  const candidates = [
    options.pathLocale,
    options.queryLocale,
    options.cookieLocale,
    options.siteDefaultLocale,
    options.acceptLanguage,
  ]

  for (const candidate of candidates) {
    if (!candidate)
      continue
    const normalized = resolveSupportedLocale(candidate)
    if (allowed.includes(normalized))
      return normalized
  }

  return allowed[0] ?? 'en'
}

/** 为站内相对路径附加或替换 /{locale} 前缀（保留查询串与锚点，外链原样返回） */
export function buildLocalePrefixedPath(
  path: string,
  locale: StorefrontLocale,
  usePrefix: boolean,
): string {
  if (!usePrefix || !path || path.startsWith('http://') || path.startsWith('https://')
    || path.startsWith('mailto:') || path.startsWith('tel:') || path.startsWith('#')) {
    return path
  }

  const hashIdx = path.indexOf('#')
  const hashPart = hashIdx >= 0 ? path.slice(hashIdx) : ''
  const withoutHash = hashIdx >= 0 ? path.slice(0, hashIdx) : path

  const queryIdx = withoutHash.indexOf('?')
  const queryPart = queryIdx >= 0 ? withoutHash.slice(queryIdx) : ''
  const pathname = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash

  const { strippedPath } = extractLocaleFromPath(pathname)
  const prefixed = strippedPath === '/' ? `/${locale}` : `/${locale}${strippedPath}`
  return `${prefixed}${queryPart}${hashPart}`
}

/** 构造语言切换目标路径（路径前缀模式切换至 /{nextLocale}/... 并移除冗余 lang/locale 参数） */
export function buildSwitchLocalePath(
  currentFullPath: string,
  nextLocale: StorefrontLocale,
  usePrefix: boolean,
): string {
  const parsed = new URL(currentFullPath || '/', 'https://placeholder.local')
  if (usePrefix) {
    const { strippedPath } = extractLocaleFromPath(parsed.pathname)
    parsed.pathname = strippedPath === '/' ? `/${nextLocale}` : `/${nextLocale}${strippedPath}`
    parsed.searchParams.delete('lang')
    parsed.searchParams.delete('locale')
  }
  else {
    parsed.searchParams.set('lang', nextLocale)
  }

  const search = parsed.searchParams.toString()
  return `${parsed.pathname}${search ? `?${search}` : ''}${parsed.hash}`
}

/**
 * 别名域跳转主域时构造目标 URL，确保保留当前请求路径与追踪查询参数（utm_* / gclid 等）：
 * - 若后端仅返回主域 Origin（路径为 '/' 且无查询串），补全当前请求路径与查询串
 * - 若后端已包含路径或部分查询串，补齐当前请求缺失的查询参数
 */
export function buildPrimaryRedirectUrl(
  redirectToPrimaryUrl: string,
  currentFullPath: string,
): string {
  try {
    const target = new URL(redirectToPrimaryUrl)
    const current = new URL(currentFullPath || '/', 'https://placeholder.local')

    if ((target.pathname === '/' || target.pathname === '') && current.pathname !== '/') {
      target.pathname = current.pathname
    }

    current.searchParams.forEach((value, key) => {
      if (!target.searchParams.has(key)) {
        target.searchParams.set(key, value)
      }
    })

    return target.toString()
  }
  catch {
    return redirectToPrimaryUrl
  }
}

/** 规范化页面 Slug（首页统一为 '/'，其余页面保留前导 '/' 并去除末尾多余 '/'） */
export function normalizePageSlug(rawSlug: string | string[] | undefined | null): string {
  if (!rawSlug)
    return '/'
  const joined = Array.isArray(rawSlug) ? rawSlug.filter(Boolean).join('/') : rawSlug
  const trimmed = joined.trim().replace(/^\/+|\/+$/g, '')
  return trimmed ? `/${trimmed}` : '/'
}

/** 从 URL Query 提取预览令牌（支持 ?preview_token= 与 ?previewToken=） */
export function extractPreviewToken(
  query: Record<string, string | string[] | undefined | null>,
): string | null {
  const raw = query.preview_token ?? query.previewToken
  const value = Array.isArray(raw) ? raw[0] : raw
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed || null
}

/** 预览态站内导航链接透传 preview_token */
export function appendPreviewTokenToPath(path: string, previewToken: string | null): string {
  if (!previewToken || !path || path.startsWith('http://') || path.startsWith('https://')
    || path.startsWith('mailto:') || path.startsWith('tel:') || path.startsWith('#')) {
    return path
  }
  const [basePart, hashPart] = path.split('#')
  if (/[?&](?:preview_token|previewToken)=/.test(basePart)) {
    return path
  }
  const separator = basePart.includes('?') ? '&' : '?'
  const withToken = `${basePart}${separator}preview_token=${encodeURIComponent(previewToken)}`
  return hashPart ? `${withToken}#${hashPart}` : withToken
}
