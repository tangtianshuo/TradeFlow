/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: Storefront SEO 工具：canonical/hreflang 构造、目录筛选 robots 判定、Product 与 FAQPage JSON-LD 生成
 */

import { galleryFor, productTitleFor } from './catalog'
import { pickI18nText } from './i18n'

import type {
  HreflangLink,
  StorefrontLocale,
  StorefrontProductDetailResponse,
  StorefrontSiteInfo,
} from '~/types/storefront'

const CATALOG_FILTER_KEYS = new Set([
  'category',
  'keyword',
  'q',
  'sort',
  'tag',
  'collectionId',
  'brand',
  'material',
  'minMoq',
  'maxMoq',
])

export function buildPublicOrigin(host: string | undefined | null): string {
  const clean = (host || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  return clean ? `https://${clean}` : ''
}

export function buildLocalizedCanonicalUrl(options: {
  host?: string | null
  path: string
  locale: StorefrontLocale
  usePrefix: boolean
}): string {
  const normalizedPath = options.path.startsWith('/') ? options.path : `/${options.path}`
  const localizedPath = options.usePrefix
    ? (normalizedPath === '/' ? `/${options.locale}` : `/${options.locale}${normalizedPath}`)
    : normalizedPath
  const origin = buildPublicOrigin(options.host)
  return origin ? `${origin}${localizedPath}` : localizedPath
}

export function buildLocalizedHreflangLinks(options: {
  host?: string | null
  path: string
  supportedLocales: StorefrontLocale[]
  defaultLocale?: string
  usePrefix: boolean
}): HreflangLink[] {
  const links: HreflangLink[] = options.supportedLocales.map(loc => ({
    locale: loc,
    url: buildLocalizedCanonicalUrl({
      host: options.host,
      path: options.path,
      locale: loc,
      usePrefix: options.usePrefix,
    }),
  }))

  const defaultLoc = (options.defaultLocale === 'zh-CN' ? 'zh-CN' : 'en') as StorefrontLocale
  links.push({
    locale: 'x-default',
    url: buildLocalizedCanonicalUrl({
      host: options.host,
      path: options.path,
      locale: defaultLoc,
      usePrefix: options.usePrefix,
    }),
  })

  return links
}

/**
 * 计算产品目录页的 robots 与 canonical：
 * - 预览态：noindex, nofollow
 * - 带筛选参数（category/keyword/page>1 等）：noindex, follow
 * - 带 ?category={slug}：canonical 指向 /{locale}/categories/{slug}（或 /categories/{slug}）
 */
export function resolveCatalogSeoDirectives(options: {
  query: Record<string, string | string[] | undefined | null>
  host?: string | null
  locale: StorefrontLocale
  usePrefix: boolean
  isPreview: boolean
}): { robots: string | null, canonical: string, categorySlug: string | null, hasFilterParams: boolean } {
  const readSingle = (key: string): string => {
    const raw = options.query[key]
    const value = Array.isArray(raw) ? raw[0] : raw
    return typeof value === 'string' ? value.trim() : ''
  }

  const categorySlug = readSingle('category') || null
  const pageNum = Number(readSingle('page') || readSingle('pageNo') || '1')

  let hasFilterParams = Boolean(categorySlug) || (Number.isFinite(pageNum) && pageNum > 1)
  if (!hasFilterParams) {
    for (const key of CATALOG_FILTER_KEYS) {
      if (readSingle(key)) {
        hasFilterParams = true
        break
      }
    }
  }

  const targetPath = categorySlug
    ? `/categories/${encodeURIComponent(categorySlug)}`
    : '/products'

  const canonical = buildLocalizedCanonicalUrl({
    host: options.host,
    path: targetPath,
    locale: options.locale,
    usePrefix: options.usePrefix,
  })

  const robots = options.isPreview
    ? 'noindex, nofollow'
    : hasFilterParams
      ? 'noindex, follow'
      : null

  return {
    robots,
    canonical,
    categorySlug,
    hasFilterParams,
  }
}

/** 生成商品详情页 schema.org Product JSON-LD 对象 */
export function buildProductJsonLd(options: {
  product: StorefrontProductDetailResponse
  site?: StorefrontSiteInfo | null
  locale: StorefrontLocale
  canonicalUrl?: string
}): Record<string, unknown> {
  const { product, site, locale, canonicalUrl } = options
  const title = productTitleFor(product, locale)
  const summary = pickI18nText(product.summaryI18n, locale, '')
  const images = galleryFor(product)
  const pricedSkus = (product.skus ?? [])
    .map(sku => ({
      sku,
      price: sku.referencePrice != null ? Number(sku.referencePrice) : Number.NaN,
    }))
    .filter(item => Number.isFinite(item.price) && item.price > 0)

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    'name': title,
    'sku': product.spuCode || product.skus?.[0]?.skuCode || product.siteSlug,
  }

  if (summary)
    jsonLd.description = summary
  if (images.length > 0)
    jsonLd.image = images
  if (canonicalUrl)
    jsonLd.url = canonicalUrl

  const brandName = product.brandName || site?.name
  if (brandName) {
    jsonLd.brand = {
      '@type': 'Brand',
      'name': brandName,
    }
  }

  if (product.model)
    jsonLd.model = product.model
  if (product.material)
    jsonLd.material = product.material

  if (pricedSkus.length === 1) {
    const first = pricedSkus[0]
    jsonLd.offers = {
      '@type': 'Offer',
      'priceCurrency': first.sku.currency || 'USD',
      'price': String(first.price),
      'availability': 'https://schema.org/InStock',
      ...(canonicalUrl ? { url: canonicalUrl } : {}),
    }
  }
  else if (pricedSkus.length > 1) {
    const prices = pricedSkus.map(item => item.price)
    jsonLd.offers = {
      '@type': 'AggregateOffer',
      'priceCurrency': pricedSkus[0].sku.currency || 'USD',
      'lowPrice': String(Math.min(...prices)),
      'highPrice': String(Math.max(...prices)),
      'offerCount': pricedSkus.length,
      'availability': 'https://schema.org/InStock',
      ...(canonicalUrl ? { url: canonicalUrl } : {}),
    }
  }

  return jsonLd
}

/** 生成 FAQPage JSON-LD 结构化数据 */
export function buildFaqJsonLd(
  faqs: Array<{ question: string, answer: string }>,
): Record<string, unknown> | null {
  const valid = faqs.filter(item => item.question.trim() && item.answer.trim())
  if (valid.length === 0)
    return null

  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': valid.map(item => ({
      '@type': 'Question',
      'name': item.question.trim(),
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': item.answer.trim(),
      },
    })),
  }
}
