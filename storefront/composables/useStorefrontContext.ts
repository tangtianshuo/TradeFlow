/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站站点上下文 Composable：按 Host 与 preview_token 解析站点、处理 404/301/预览头与双语切换
 */

import { setResponseHeader } from 'h3'
import type { RouteLocationNormalized } from 'vue-router'

import {
  computed,
  createError,
  navigateTo,
  useCookie,
  useHead,
  useNuxtApp,
  useRequestEvent,
  useRequestHeaders,
  useRoute,
  useRouter,
  useRuntimeConfig,
  useState,
} from '#imports'
import type {
  ApiEnvelope,
  NavItem,
  StorefrontCategory,
  StorefrontLocale,
  StorefrontNavigation,
  StorefrontResolveResponse,
  StorefrontSiteInfo,
} from '~/types/storefront'
import { sanitizeSafeUrl, storefrontFailure, unwrapApiResponse } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'
import {
  appendPreviewTokenToPath,
  buildLocalePrefixedPath,
  buildPrimaryRedirectUrl,
  buildSwitchLocalePath,
  extractHostFromHeaders,
  extractLocaleFromPath,
  extractPreviewToken,
  negotiateSiteLocale,
  normalizeSiteHost,
} from '~/utils/site-host'

const LOCALE_COOKIE_NAME = 'tf_locale'

export interface StorefrontRuntimeContext {
  host: string
  previewToken: string | null
  isPreview: boolean
  releaseVersion: number | null
  site: StorefrontSiteInfo
  navigation: StorefrontNavigation
  supportedLocales: StorefrontLocale[]
  rawCategories?: StorefrontCategory[]
}

export function useStorefrontApiBase(): string {
  const config = useRuntimeConfig()
  const raw = import.meta.server ? config.apiInternalBase : config.public.apiBase
  return String(raw || '/api').replace(/\/+$/, '')
}

/** SSR 跨容器/跨机回源时透传当前站点真实 Host 与访客真实 IP，供后端多站隔离与按真实访客限流 */
export function useStorefrontFetchHeaders(): Record<string, string> {
  if (!import.meta.server)
    return {}
  const contextState = useState<StorefrontRuntimeContext | null>('storefront-context', () => null)
  const reqHeaders = useRequestHeaders(['x-forwarded-host', 'host', 'x-forwarded-for', 'x-real-ip'])
  const host = contextState.value?.host || extractHostFromHeaders(reqHeaders)
  const out: Record<string, string> = {}
  if (host)
    out['x-forwarded-host'] = host
  const clientIp = reqHeaders['x-forwarded-for']?.split(',')[0]?.trim() || reqHeaders['x-real-ip']?.trim()
  if (clientIp)
    out['x-forwarded-for'] = clientIp
  return out
}

export function useStorefrontContext() {
  const contextState = useState<StorefrontRuntimeContext | null>('storefront-context', () => null)
  const localeState = useState<StorefrontLocale>('storefront-locale', () => 'en')
  const localeCookie = useCookie<string | null>(LOCALE_COOKIE_NAME, {
    maxAge: 365 * 24 * 60 * 60,
    sameSite: 'lax',
    path: '/',
  })
  const route = useRoute()
  const router = useRouter()

  const site = computed(() => contextState.value?.site ?? null)
  const isPreview = computed(() => contextState.value?.isPreview ?? false)
  const previewToken = computed(() => contextState.value?.previewToken ?? null)
  const supportedLocales = computed<StorefrontLocale[]>(
    () => contextState.value?.supportedLocales ?? ['en', 'zh-CN'],
  )
  const primaryHost = computed(() => site.value?.primaryHost || contextState.value?.host || '')
  const isLocalePrefixMode = computed(() => (
    Boolean(extractLocaleFromPath(route.path, supportedLocales.value).locale)
    || site.value?.urlLocaleMode === 'prefix'
  ))

  const navigation = computed<StorefrontNavigation>(() => {
    const ctx = contextState.value
    if (!ctx)
      return { header: [], footer: [] }

    const navI18n = ctx.site.navigationI18n
    if (navI18n && typeof navI18n === 'object') {
      const localized = navI18n[localeState.value] ?? navI18n[ctx.site.defaultLocale] ?? navI18n.en
      if (localized)
        return localized
    }

    return ctx.navigation
  })

  const headerNavItems = computed<NavItem[]>(() => navigation.value.header ?? [])
  const footerNavItems = computed<NavItem[]>(() => navigation.value.footer ?? [])

  const themeVars = computed<Record<string, string>>(() => {
    const theme = site.value?.themeConfig
    if (!theme)
      return {}
    const vars: Record<string, string> = {}
    if (typeof theme.primaryColor === 'string' && theme.primaryColor.trim()) {
      vars['--n1-color-primary'] = theme.primaryColor.trim()
      vars['--n1-color-primary-hover'] = theme.primaryColor.trim()
    }
    if (typeof theme.accentColor === 'string' && theme.accentColor.trim()) {
      vars['--n1-color-accent'] = theme.accentColor.trim()
    }
    if (typeof theme.fontFamily === 'string' && theme.fontFamily.trim()) {
      vars['--n1-font-sans'] = theme.fontFamily.trim()
    }
    return vars
  })

  function switchLocale(nextLocale: StorefrontLocale) {
    if (!supportedLocales.value.includes(nextLocale))
      return
    localeState.value = nextLocale
    localeCookie.value = nextLocale
    if (isLocalePrefixMode.value) {
      const target = buildSwitchLocalePath(route.fullPath, nextLocale, true)
      void router.push(target)
      return
    }
    const nextQuery = { ...route.query, lang: nextLocale }
    void router.replace({ query: nextQuery })
  }

  function resolveLink(path: string): string {
    const localized = buildLocalePrefixedPath(path, localeState.value, isLocalePrefixMode.value)
    return appendPreviewTokenToPath(localized, previewToken.value)
  }

  function applyPreviewHead() {
    useHead({
      htmlAttrs: {
        lang: () => localeState.value,
      },
      meta: () => (
        isPreview.value
          ? [{ name: 'robots', content: 'noindex, nofollow' }]
          : []
      ),
      link: () => {
        const favicon = sanitizeSafeUrl(site.value?.themeConfig?.faviconUrl, { allowRelative: true })
        return favicon ? [{ rel: 'icon', href: favicon }] : []
      },
    })
  }

  return {
    context: contextState,
    site,
    locale: localeState,
    isPreview,
    previewToken,
    primaryHost,
    isLocalePrefixMode,
    supportedLocales,
    navigation,
    headerNavItems,
    footerNavItems,
    themeVars,
    switchLocale,
    resolveLink,
    applyPreviewHead,
  }
}

/**
 * 解析当前请求所属站点上下文（用于全局路由中间件，SSR 与 CSR 共用）：
 * - NOT_FOUND -> 404
 * - REDIRECT -> 301 external redirect（保留路径与查询参数）
 * - isPreview -> 设置 X-Robots-Tag 与 Cache-Control 响应头
 */
export async function resolveStorefrontForRoute(to: RouteLocationNormalized) {
  const nuxtApp = useNuxtApp()
  const serverEvent = import.meta.server ? useRequestEvent() : null
  const apiBase = useStorefrontApiBase()
  const contextState = useState<StorefrontRuntimeContext | null>('storefront-context', () => null)
  const localeState = useState<StorefrontLocale>('storefront-locale', () => 'en')
  const localeCookie = useCookie<string | null>(LOCALE_COOKIE_NAME, {
    maxAge: 365 * 24 * 60 * 60,
    sameSite: 'lax',
    path: '/',
  })

  const headers = import.meta.server
    ? useRequestHeaders(['x-forwarded-host', 'host', 'accept-language', 'x-forwarded-for', 'x-real-ip'])
    : {}

  const host = import.meta.server
    ? extractHostFromHeaders(headers)
    : normalizeSiteHost(typeof window !== 'undefined' ? window.location.host : null)

  if (!host) {
    throw createError({ statusCode: 404, statusMessage: 'Site Not Found' })
  }

  const incomingPreviewToken = extractPreviewToken(
    to.query as Record<string, string | string[] | undefined>,
  )

  const ssrForwardHeaders: Record<string, string> | undefined = import.meta.server
    ? {
      'x-forwarded-host': host,
      ...(headers['x-forwarded-for'] ? { 'x-forwarded-for': headers['x-forwarded-for'] } : {}),
    }
    : undefined

  const alreadyResolvedSameContext = contextState.value
    && contextState.value.host === host
    && contextState.value.previewToken === incomingPreviewToken

  if (!alreadyResolvedSameContext) {
    const query: Record<string, string> = { host }
    if (incomingPreviewToken) {
      query.previewToken = incomingPreviewToken
    }

    let resolved: StorefrontResolveResponse
    try {
      const raw = await $fetch<ApiEnvelope<StorefrontResolveResponse> | StorefrontResolveResponse>(
        `${apiBase}/public/storefront/resolve`,
        {
          method: 'GET',
          query,
          headers: ssrForwardHeaders,
        },
      )
      resolved = unwrapApiResponse(raw)
    }
    catch (error) {
      throw createError(storefrontFailure(error))
    }

    if (!resolved || resolved.status === 'NOT_FOUND') {
      throw createError({ statusCode: 404, statusMessage: 'Site Not Found' })
    }

    if (resolved.status === 'REDIRECT' && resolved.redirectToPrimaryUrl) {
      const targetUrl = buildPrimaryRedirectUrl(resolved.redirectToPrimaryUrl, to.fullPath)
      return nuxtApp.runWithContext(() => navigateTo(targetUrl, { redirectCode: 301, external: true }))
    }

    if (!resolved.site) {
      throw createError({ statusCode: 404, statusMessage: 'Site Not Found' })
    }

    const rawLocales = resolved.locales?.length
      ? resolved.locales
      : resolved.site.locales?.length
        ? resolved.site.locales
        : ['en', 'zh-CN']

    const supportedLocales = Array.from(
      new Set(rawLocales.map((item) => (item.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en') as StorefrontLocale)),
    )

    const normalizedNav = normalizeNavigation(resolved.navigation)
    const mergedExtendedConfig = resolved.site.siteConfig ?? resolved.site.extendedConfig ?? {}
    const normalizedSite: StorefrontSiteInfo = {
      ...resolved.site,
      primaryHost: resolved.primaryHost || resolved.site.primaryHost || host,
      siteConfig: mergedExtendedConfig,
      extendedConfig: mergedExtendedConfig,
    }

    let rawCategories: StorefrontCategory[] | undefined
    if (isLegacyBrandSite(normalizedSite)) {
      const catQuery: Record<string, string> = { siteId: normalizedSite.id }
      if (incomingPreviewToken)
        catQuery.previewToken = incomingPreviewToken
      try {
        const catRaw = await $fetch<ApiEnvelope<StorefrontCategory[]> | StorefrontCategory[]>(
          `${apiBase}/public/storefront/categories`,
          {
            method: 'GET',
            query: catQuery,
            headers: ssrForwardHeaders,
          },
        )
        const unwrappedCats = unwrapApiResponse(catRaw)
        rawCategories = Array.isArray(unwrappedCats) ? unwrappedCats : []
      }
      catch (error) {
        throw createError(storefrontFailure(error))
      }
    }

    contextState.value = {
      host,
      previewToken: incomingPreviewToken,
      isPreview: Boolean(resolved.isPreview),
      releaseVersion: resolved.releaseVersion ?? null,
      site: normalizedSite,
      navigation: normalizedNav,
      supportedLocales,
      rawCategories,
    }
  }

  const ctx = contextState.value!
  if (ctx.isPreview && serverEvent) {
    setResponseHeader(serverEvent, 'X-Robots-Tag', 'noindex, nofollow')
    setResponseHeader(serverEvent, 'Cache-Control', 'private, no-store')
  }

  if (isLegacyBrandSite(ctx.site)) {
    if (to.path === '/') {
      const qsIndex = to.fullPath.indexOf('?')
      const qs = qsIndex >= 0 ? to.fullPath.slice(qsIndex) : ''
      return nuxtApp.runWithContext(() => navigateTo(`/en${qs}`, { redirectCode: 308 }))
    }
    const firstSeg = to.path.split('/').filter(Boolean)[0] ?? ''
    if (!ctx.supportedLocales.includes(firstSeg as StorefrontLocale)) {
      throw createError({ statusCode: 404, statusMessage: 'Not Found' })
    }
  }

  const { locale: pathLocale } = extractLocaleFromPath(to.path, ctx.supportedLocales)
  const queryLang = typeof to.query.lang === 'string'
    ? to.query.lang
    : typeof to.query.locale === 'string'
      ? to.query.locale
      : null

  localeState.value = negotiateSiteLocale({
    pathLocale,
    queryLocale: queryLang,
    cookieLocale: localeCookie.value,
    siteDefaultLocale: ctx.site.defaultLocale,
    acceptLanguage: headers['accept-language'],
    supportedLocales: ctx.supportedLocales,
  })
}

function normalizeNavigation(
  raw: StorefrontResolveResponse['navigation'],
): StorefrontNavigation {
  if (!raw || typeof raw !== 'object')
    return { header: [], footer: [] }
  if ('header' in raw || 'footer' in raw) {
    return raw as StorefrontNavigation
  }
  const map = raw as Record<string, StorefrontNavigation>
  return map.en ?? map['zh-CN'] ?? Object.values(map)[0] ?? { header: [], footer: [] }
}
