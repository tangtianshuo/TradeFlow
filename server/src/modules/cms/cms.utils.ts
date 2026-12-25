/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）通用工具函数：域名归一化、页面路径归一化、SHA-256 哈希与 SEO URL/XML 构建
 */
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'

import { CMS_URL_LOCALE_MODE } from './cms.constants'
import type { CmsUrlLocaleMode } from './cms.constants'
import { businessError } from '../../common/exceptions/business-error'

/**
 * 归一化域名 Host：去除首尾空白、协议头、路径、端口与末尾点并转为小写。
 * 拒绝纯 IPv4/IPv6 字面量与非法主机名并抛出业务异常。
 */
export function normalizeHost(rawHost: string): string {
  let host = rawHost.trim().toLowerCase()
  host = host.replace(/^https?:\/\//, '')
  const slashIdx = host.indexOf('/')
  if (slashIdx >= 0)
    host = host.slice(0, slashIdx)

  // 拦截方括号 IPv6 或无括号多冒号 IPv6 字面量
  if (host.includes('[') || host.includes(']') || (host.match(/:/g)?.length ?? 0) > 1) {
    throw businessError(`域名格式不正确：${rawHost}`)
  }

  const colonIdx = host.indexOf(':')
  if (colonIdx >= 0)
    host = host.slice(0, colonIdx)
  host = host.replace(/\.+$/, '')

  if (
    !host
    || host.length > 255
    || /^\d+\.\d+\.\d+\.\d+$/.test(host)
    || isIP(host) !== 0
    || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)
  ) {
    throw businessError(`域名格式不正确：${rawHost}`)
  }

  const tld = host.split('.').pop() ?? ''
  if (!/[a-z]/.test(tld)) {
    throw businessError(`域名格式不正确：${rawHost}`)
  }

  return host
}

/**
 * 归一化页面 slug：确保以 '/' 开头，移除多余斜杠与尾部斜杠（首页保留 '/'）。
 */
export function normalizePageSlug(rawSlug: string): string {
  const trimmed = rawSlug.trim()
  if (!trimmed || trimmed === '/')
    return '/'

  const cleaned = trimmed.replace(/\/+/g, '/').replace(/\/+$/, '')
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`
}

/** 计算字符串的 SHA-256 十六进制摘要 */
export function sha256Hex(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

/** 构建规范主域页面 URL：支持路径前缀（/{locale}/...）与查询参数（?lang=...）两种模式 */
export function buildCanonicalUrl(
  primaryHost: string,
  slug: string,
  locale: string,
  defaultLocale: string,
  mode: CmsUrlLocaleMode = CMS_URL_LOCALE_MODE.QUERY,
): string {
  const normalizedSlug = normalizePageSlug(slug)
  if (mode === CMS_URL_LOCALE_MODE.PREFIX) {
    const encodedLocale = encodeURIComponent(locale)
    const suffix = normalizedSlug === '/' ? '' : normalizedSlug
    return `https://${primaryHost}/${encodedLocale}${suffix}`
  }

  const query = locale === defaultLocale ? '' : `?lang=${encodeURIComponent(locale)}`
  return `https://${primaryHost}${normalizedSlug}${query}`
}

/** 构建站点支持的全部 hreflang 列表（含 x-default） */
export function buildHreflangLinks(
  primaryHost: string,
  slug: string,
  locales: string[],
  defaultLocale: string,
  mode: CmsUrlLocaleMode = CMS_URL_LOCALE_MODE.QUERY,
): { locale: string, url: string }[] {
  const uniqueLocales = [...new Set(locales.length > 0 ? locales : [defaultLocale])]
  const links = uniqueLocales.map(locale => ({
    locale,
    url: buildCanonicalUrl(primaryHost, slug, locale, defaultLocale, mode),
  }))

  const xDefaultLocale = mode === CMS_URL_LOCALE_MODE.PREFIX && uniqueLocales.includes('en')
    ? 'en'
    : defaultLocale
  links.push({
    locale: 'x-default',
    url: buildCanonicalUrl(primaryHost, slug, xDefaultLocale, defaultLocale, mode),
  })

  return links
}

/** 构建别名域名 301 重定向目标 URL，保留路径与追踪查询参数 */
export function buildRedirectPrimaryUrl(
  primaryHost: string,
  path: string,
  queryParams: Record<string, string | string[] | undefined>,
): string {
  const normalizedPath = normalizePageSlug(path || '/')
  const searchParams = new URLSearchParams()

  for (const [key, value] of Object.entries(queryParams)) {
    if (key === 'host' || key === 'path' || key === 'previewToken' || value === undefined)
      continue
    if (Array.isArray(value)) {
      for (const item of value)
        searchParams.append(key, item)
    }
    else {
      searchParams.set(key, value)
    }
  }

  const queryString = searchParams.toString()
  return `https://${primaryHost}${normalizedPath}${queryString ? `?${queryString}` : ''}`
}

/** XML 特殊字符转义 */
export function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&apos;')
}
