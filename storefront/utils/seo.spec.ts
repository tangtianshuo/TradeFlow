import { describe, expect, it } from 'vitest'

import { buildFaqJsonLd, buildLocalizedCanonicalUrl, buildLocalizedHreflangLinks, buildProductJsonLd, resolveCatalogSeoDirectives } from './seo'
import { CORE_BILINGUAL_FAQS, isKnownPublicFallbackSlug, resolveFallbackPage } from './storefront-fallbacks'

describe('seo & storefront fallbacks', () => {
  it('目录页筛选参数应输出 noindex, follow，带 ?category= 时 canonical 指向分类页', () => {
    const clean = resolveCatalogSeoDirectives({
      query: {},
      host: 'www.safetybackpack.com',
      locale: 'en',
      usePrefix: true,
      isPreview: false,
    })
    expect(clean.robots).toBeNull()
    expect(clean.canonical).toBe('https://www.safetybackpack.com/en/products')

    const withCategory = resolveCatalogSeoDirectives({
      query: { category: 'reflective-backpacks' },
      host: 'www.safetybackpack.com',
      locale: 'zh-CN',
      usePrefix: true,
      isPreview: false,
    })
    expect(withCategory.robots).toBe('noindex, follow')
    expect(withCategory.canonical).toBe('https://www.safetybackpack.com/zh-CN/categories/reflective-backpacks')

    const withKeyword = resolveCatalogSeoDirectives({
      query: { keyword: 'led' },
      host: 'www.safetybackpack.com',
      locale: 'en',
      usePrefix: true,
      isPreview: false,
    })
    expect(withKeyword.robots).toBe('noindex, follow')
    expect(withKeyword.canonical).toBe('https://www.safetybackpack.com/en/products')

    const preview = resolveCatalogSeoDirectives({
      query: { category: 'reflective-backpacks' },
      host: 'www.safetybackpack.com',
      locale: 'en',
      usePrefix: true,
      isPreview: true,
    })
    expect(preview.robots).toBe('noindex, nofollow')
  })

  it('canonical 与 hreflang 应正确构造路径前缀多语言链接', () => {
    expect(buildLocalizedCanonicalUrl({
      host: 'www.poenyhome.com',
      path: '/oem-odm',
      locale: 'en',
      usePrefix: true,
    })).toBe('https://www.poenyhome.com/en/oem-odm')

    const links = buildLocalizedHreflangLinks({
      host: 'www.poenyhome.com',
      path: '/categories/vases',
      supportedLocales: ['en', 'zh-CN'],
      defaultLocale: 'en',
      usePrefix: true,
    })
    expect(links).toEqual([
      { locale: 'en', url: 'https://www.poenyhome.com/en/categories/vases' },
      { locale: 'zh-CN', url: 'https://www.poenyhome.com/zh-CN/categories/vases' },
      { locale: 'x-default', url: 'https://www.poenyhome.com/en/categories/vases' },
    ])
  })

  it('应生成符合 schema.org 规范的 Product 与 FAQPage JSON-LD', () => {
    const productLd = buildProductJsonLd({
      product: {
        id: 'sp-1',
        productId: 'p-1',
        siteSlug: 'hi-vis-bag',
        spuCode: 'SB-001',
        brandName: 'SafetyBackpack',
        titleI18n: { en: 'Hi-Vis Safety Backpack', 'zh-CN': '高可视反光安全背包' },
        summaryI18n: { en: 'EN 13356 compliant backpack', 'zh-CN': '符合 EN 13356 标准' },
        coverImageUrl: 'https://cdn.example.com/bag.jpg',
        skus: [
          { id: 'sku-1', skuCode: 'SB-001-Y', referencePrice: '18.50', currency: 'USD', moq: 100 },
          { id: 'sku-2', skuCode: 'SB-001-O', referencePrice: '21.00', currency: 'USD', moq: 100 },
        ],
      },
      locale: 'en',
      canonicalUrl: 'https://www.safetybackpack.com/en/products/hi-vis-bag',
    })

    expect(productLd['@type']).toBe('Product')
    expect(productLd.name).toBe('Hi-Vis Safety Backpack')
    expect(productLd.sku).toBe('SB-001')
    expect(productLd.offers).toMatchObject({
      '@type': 'AggregateOffer',
      'priceCurrency': 'USD',
      'lowPrice': '18.5',
      'highPrice': '21',
      'offerCount': 2,
    })

    const faqLd = buildFaqJsonLd([
      { question: 'What is MOQ?', answer: '100 pcs.' },
    ])
    expect(faqLd?.['@type']).toBe('FAQPage')
    expect(Array.isArray(faqLd?.mainEntity)).toBe(true)
  })

  it('旧站核心公开页兜底与 8 个双语 FAQ 应覆盖全部必达路径且对未知路径返回 null', () => {
    expect(CORE_BILINGUAL_FAQS).toHaveLength(8)
    for (const faq of CORE_BILINGUAL_FAQS) {
      expect(faq.question.en.length).toBeGreaterThan(5)
      expect(faq.question['zh-CN'].length).toBeGreaterThan(5)
      expect(faq.answer.en.length).toBeGreaterThan(10)
      expect(faq.answer['zh-CN'].length).toBeGreaterThan(10)
    }

    const coreSlugs = ['/about', '/contact', '/enquiry', '/privacy', '/terms', '/solutions', '/resources', '/resources/buying-guide']
    for (const slug of coreSlugs) {
      expect(isKnownPublicFallbackSlug(slug)).toBe(true)
      const def = resolveFallbackPage(slug, 'Poenyhome')
      expect(def).not.toBeNull()
      expect(def?.blocks.length).toBeGreaterThan(0)
    }

    expect(isKnownPublicFallbackSlug('/unknown-random-page')).toBe(false)
    expect(resolveFallbackPage('/unknown-random-page', 'Poenyhome')).toBeNull()
  })
})
