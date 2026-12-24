import { describe, expect, it } from 'vitest'

import {
  appendPreviewTokenToPath,
  buildLocalePrefixedPath,
  buildPrimaryRedirectUrl,
  buildSwitchLocalePath,
  extractHostFromHeaders,
  extractLocaleFromPath,
  extractPreviewToken,
  isLocalePathSegment,
  negotiateSiteLocale,
  normalizePageSlug,
  normalizeSiteHost,
  resolveSupportedLocale,
} from './site-host'

describe('site-host', () => {
  it('应正确规范化合法域名并剥离端口与空白', () => {
    expect(normalizeSiteHost('BrandA.Example.COM:3100')).toBe('branda.example.com')
    expect(normalizeSiteHost('shop.brandb.com, proxy.internal')).toBe('shop.brandb.com')
    expect(normalizeSiteHost('localhost:3100')).toBe('localhost')
  })

  it('空值或含非法字符的 Host 应返回 null', () => {
    expect(normalizeSiteHost(undefined)).toBeNull()
    expect(normalizeSiteHost('')).toBeNull()
    expect(normalizeSiteHost('bad host/path')).toBeNull()
    expect(normalizeSiteHost('../evil.com')).toBeNull()
  })

  it('应优先从 x-forwarded-host 提取规范化域名，回退 host', () => {
    expect(extractHostFromHeaders({
      'x-forwarded-host': 'Alias.Brand.COM, edge.proxy',
      host: 'internal.local:3100',
    })).toBe('alias.brand.com')

    expect(extractHostFromHeaders({
      host: 'Main.Brand.COM:3100',
    })).toBe('main.brand.com')
  })

  it('P0 语种解析仅输出 zh-CN 或 en', () => {
    expect(resolveSupportedLocale('zh-CN')).toBe('zh-CN')
    expect(resolveSupportedLocale('zh')).toBe('zh-CN')
    expect(resolveSupportedLocale('en-US')).toBe('en')
    expect(resolveSupportedLocale(undefined)).toBe('en')
  })

  it('语种协商应遵循 query > cookie > siteDefault > acceptLanguage 优先级并受限于站点开启语种', () => {
    expect(negotiateSiteLocale({
      queryLocale: 'zh-CN',
      cookieLocale: 'en',
      siteDefaultLocale: 'en',
      supportedLocales: ['en', 'zh-CN'],
    })).toBe('zh-CN')

    expect(negotiateSiteLocale({
      queryLocale: 'zh-CN',
      siteDefaultLocale: 'en',
      supportedLocales: ['en'],
    })).toBe('en')
  })

  it('别名域 301 重定向主域时应完整保留路径与追踪查询参数', () => {
    expect(buildPrimaryRedirectUrl(
      'https://www.brand-a.com',
      '/products/cnc-lathe?utm_source=google&gclid=g-123',
    )).toBe('https://www.brand-a.com/products/cnc-lathe?utm_source=google&gclid=g-123')

    expect(buildPrimaryRedirectUrl(
      'https://www.brand-a.com/products/cnc-lathe?utm_source=google',
      '/products/cnc-lathe?utm_source=google&gclid=g-123',
    )).toBe('https://www.brand-a.com/products/cnc-lathe?utm_source=google&gclid=g-123')

    expect(buildPrimaryRedirectUrl(
      'https://www.brand-a.com',
      '/',
    )).toBe('https://www.brand-a.com/')
  })

  it('页面 Slug 与预览令牌提取和透传应保持规范', () => {
    expect(normalizePageSlug(undefined)).toBe('/')
    expect(normalizePageSlug(['products', 'cnc-lathe'])).toBe('/products/cnc-lathe')
    expect(normalizePageSlug('/about/')).toBe('/about')

    expect(extractPreviewToken({ preview_token: ' tok-1 ' })).toBe('tok-1')
    expect(extractPreviewToken({ previewToken: 'tok-2' })).toBe('tok-2')
    expect(extractPreviewToken({})).toBeNull()

    expect(appendPreviewTokenToPath('/products/lathe#specs', 'tok 1')).toBe('/products/lathe?preview_token=tok%201#specs')
    expect(appendPreviewTokenToPath('https://wa.me/123', 'tok-1')).toBe('https://wa.me/123')
  })

  it('应准确识别路径首段多语言前缀并剥离出干净子路径', () => {
    expect(isLocalePathSegment('en')).toBe(true)
    expect(isLocalePathSegment('zh-CN')).toBe(true)
    expect(isLocalePathSegment('zh')).toBe(true)
    expect(isLocalePathSegment('products')).toBe(false)
    expect(isLocalePathSegment('about')).toBe(false)
    expect(isLocalePathSegment('oem-odm')).toBe(false)
    expect(isLocalePathSegment('zh-CN', ['en'])).toBe(false)

    expect(extractLocaleFromPath('/en/products/safety-bag')).toEqual({
      locale: 'en',
      strippedPath: '/products/safety-bag',
    })
    expect(extractLocaleFromPath('/zh-CN')).toEqual({
      locale: 'zh-CN',
      strippedPath: '/',
    })
    expect(extractLocaleFromPath('/zh/categories/backpack?page=2')).toEqual({
      locale: 'zh-CN',
      strippedPath: '/categories/backpack',
    })
    expect(extractLocaleFromPath('/products/safety-bag')).toEqual({
      locale: null,
      strippedPath: '/products/safety-bag',
    })
  })

  it('路径前缀语种应高于 ?lang= 与 Cookie 优先级', () => {
    expect(negotiateSiteLocale({
      pathLocale: 'zh-CN',
      queryLocale: 'en',
      cookieLocale: 'en',
      siteDefaultLocale: 'en',
      supportedLocales: ['en', 'zh-CN'],
    })).toBe('zh-CN')

    expect(negotiateSiteLocale({
      pathLocale: null,
      queryLocale: 'zh-CN',
      cookieLocale: 'en',
      siteDefaultLocale: 'en',
      supportedLocales: ['en', 'zh-CN'],
    })).toBe('zh-CN')
  })

  it('路径前缀模式下的链接生成与语言切换应保留子路径、查询参数与锚点且避免重复前缀', () => {
    expect(buildLocalePrefixedPath('/', 'en', true)).toBe('/en')
    expect(buildLocalePrefixedPath('/products/bag?tab=specs#faq', 'zh-CN', true))
      .toBe('/zh-CN/products/bag?tab=specs#faq')
    expect(buildLocalePrefixedPath('/en/products/bag', 'zh-CN', true)).toBe('/zh-CN/products/bag')
    expect(buildLocalePrefixedPath('/products/bag', 'zh-CN', false)).toBe('/products/bag')
    expect(buildLocalePrefixedPath('https://wa.me/123', 'en', true)).toBe('https://wa.me/123')
    expect(buildLocalePrefixedPath('#inquiry-form', 'en', true)).toBe('#inquiry-form')

    expect(buildSwitchLocalePath('/en/products/bag?keyword=led&lang=en#specs', 'zh-CN', true))
      .toBe('/zh-CN/products/bag?keyword=led#specs')
    expect(buildSwitchLocalePath('/zh-CN', 'en', true)).toBe('/en')
    expect(buildSwitchLocalePath('/products/bag?keyword=led', 'zh-CN', false))
      .toBe('/products/bag?keyword=led&lang=zh-CN')
  })
})
