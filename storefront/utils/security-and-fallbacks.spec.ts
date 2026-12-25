import { describe, expect, it } from 'vitest'

import {
  escapeHtml,
  safeDecodeURIComponent,
  sanitizeRichTextHtml,
  sanitizeSafeUrl,
  serializeJsonLd,
} from './api'
import { filterCategoryProducts } from './catalog'
import { COMMON_TRADING_COUNTRIES } from './countries'
import { categoryDescendants, categoryTree, flattenCategories } from './legacy/category-tree'
import type { LegacyCategoryNode } from './legacy/category-tree'
import { appendPreviewTokenToPath } from './site-host'
import { resolveFallbackPage } from './storefront-fallbacks'
import type { StorefrontCategory, StorefrontProductSummary } from '../types/storefront'

describe('security, rich-text sanitizer, fallbacks & catalog hardening', () => {
  describe('sanitizeRichTextHtml strict allowlist sanitizer', () => {
    it('阻断无空格斜杠分隔事件、SVG/Math/Object/Embed/Form 及 style 属性等 XSS 绕过向量', () => {
      expect(sanitizeRichTextHtml('<img/src=x/onerror=alert(1)>')).toBe('')
      expect(sanitizeRichTextHtml('<img/src="/public/ok.webp"/onerror=alert(1)>')).toBe('<img src="/public/ok.webp">')
      expect(sanitizeRichTextHtml('<svg onload=alert(1)><script>alert(2)</script></svg><p>Safe</p>')).toBe('<p>Safe</p>')
      expect(sanitizeRichTextHtml('<svg onload="alert(1)"><p>After</p>')).toBe('<p>After</p>')
      expect(sanitizeRichTextHtml('<math><mtext><script>alert(1)</script></mtext></math><b>Bold</b>')).toBe('<b>Bold</b>')
      expect(sanitizeRichTextHtml('<style>body{display:none}</style><div style="background:url(javascript:1)" onmouseover="evil()">Box</div>'))
        .toBe('<div>Box</div>')
      expect(sanitizeRichTextHtml('<object data="data:text/html,1"></object><embed src="x"><iframe src="https://evil.com"></iframe><form action="https://evil.com"><input value="1">Text</form>'))
        .toBe('Text')
    })

    it('解码属性 URL 中的十进制/十六进制/命名实体后再校验协议，拦截 jav&#x61;script: / data: / vbscript: / 双斜杠外域', () => {
      const vectors = [
        '<a href="jav&#x61;script:alert(1)">Hex</a>',
        '<a href="jav&#97;script:alert(1)">Dec</a>',
        '<a href="jav&#x61script:alert(1)">NoSemi</a>',
        '<a href="&#x6a;&#x61;&#x76;&#x61;&#x73;&#x63;&#x72;&#x69;&#x70;&#x74;&colon;alert(1)">Colon</a>',
        '<a href="data:text/html,<script>alert(1)</script>">Data</a>',
        '<a href="vbscript:msgbox(1)">Vb</a>',
        '<a href="//evil.example.com/phish">ProtoRel</a>',
        '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
        '<img src="//evil.example.com/track.png">',
      ].join('')

      const cleaned = sanitizeRichTextHtml(vectors)
      expect(cleaned).toBe('<a>Hex</a><a>Dec</a><a>NoSemi</a><a>Colon</a><a>Data</a><a>Vb</a><a>ProtoRel</a>')
      expect(cleaned).not.toContain('javascript')
      expect(cleaned).not.toContain('data:')
      expect(cleaned).not.toContain('vbscript:')
      expect(cleaned).not.toContain('evil.example.com')
    })

    it('处理属性值内嵌 `>` 号防属性逃逸，并保留合法排版/表格/链接属性及强制 target="_blank" 的 noopener noreferrer', () => {
      const dirty = '<img src="/public/p.jpg" alt="5 > 3" onerror="alert(1)" width="400" loading="lazy">'
        + '<a href="https://tradeflow.example.com/spec?a=1&amp;tab=2" target="_blank" rel="opener" onclick="steal()">Spec</a>'
        + '<table><thead><tr><th colspan="2" onclick="x">Head</th></tr></thead><tbody><tr><td>A</td><td>B</td></tr></tbody></table>'

      const cleaned = sanitizeRichTextHtml(dirty)
      expect(cleaned).toContain('<img src="/public/p.jpg" alt="5 &gt; 3" width="400" loading="lazy">')
      expect(cleaned).toContain('<a href="https://tradeflow.example.com/spec?a=1&amp;tab=2" target="_blank" rel="noopener noreferrer">Spec</a>')
      expect(cleaned).toContain('<th colspan="2">Head</th>')
      expect(cleaned).not.toContain('onerror')
      expect(cleaned).not.toContain('onclick')
    })
  })

  describe('sanitizeSafeUrl', () => {
    it('拒绝 javascript: / data: / vbscript: / 协议相对 URL，按选项放行 https/http/mailto/tel/相对路径/hash', () => {
      expect(sanitizeSafeUrl('javascript:alert(1)')).toBe('')
      expect(sanitizeSafeUrl('jav&#x61;script:alert(1)')).toBe('')
      expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBe('')
      expect(sanitizeSafeUrl('//evil.com/icon.png', { allowRelative: true })).toBe('')

      expect(sanitizeSafeUrl('https://wa.me/8613800000000')).toBe('https://wa.me/8613800000000')
      expect(sanitizeSafeUrl('/public/favicon.png', { allowRelative: true })).toBe('/public/favicon.png')
      expect(sanitizeSafeUrl('/public/favicon.png', { allowRelative: false })).toBe('')
      expect(sanitizeSafeUrl('mailto:sales@tradeflow.com', { allowMailto: true })).toBe('mailto:sales@tradeflow.com')
      expect(sanitizeSafeUrl('tel:+86 138-0000-0000', { allowTel: true })).toBe('tel:+86 138-0000-0000')
      expect(sanitizeSafeUrl('#inquiry-form', { allowHash: true })).toBe('#inquiry-form')
    })
  })

  describe('safeDecodeURIComponent, escapeHtml & resolveFallbackPage', () => {
    it('safeDecodeURIComponent 对畸形百分号序列 %E0%A4%A 不抛 URIError 并原样回退', () => {
      expect(safeDecodeURIComponent('%E0%A4%A')).toBe('%E0%A4%A')
      expect(safeDecodeURIComponent('%')).toBe('%')
      expect(safeDecodeURIComponent('fire%20backpack')).toBe('fire backpack')
    })

    it('escapeHtml 完整转义 & < > " \' 五类特殊字符', () => {
      expect(escapeHtml('A & B <script>"x"\'y\'</script>'))
        .toBe('A &amp; B &lt;script&gt;&quot;x&quot;&#39;y&#39;&lt;/script&gt;')
    })

    it('resolveFallbackPage 对 /privacy、/terms、/resources/:slug 中的动态 brand 与 formattedTopic 进行 HTML 转义并容忍畸形 URI', () => {
      const maliciousBrand = 'Brand <img src=x onerror=alert(1)> & Co'
      const privacyPage = resolveFallbackPage('/privacy', maliciousBrand)
      const privacyHtmlEn = String(privacyPage?.blocks[0]?.contentI18n?.en?.html || '')
      expect(privacyHtmlEn).not.toContain('<img')
      expect(privacyHtmlEn).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; Co')

      const termsPage = resolveFallbackPage('/terms', maliciousBrand)
      const termsHtmlZh = String(termsPage?.blocks[0]?.contentI18n?.['zh-CN']?.html || '')
      expect(termsHtmlZh).not.toContain('<img')
      expect(termsHtmlZh).toContain('&lt;img src=x onerror=alert(1)&gt;')

      // 1) 合法 URL 编码的反射 XSS 载荷应被安全解码并完成 HTML 实体转义
      const xssResourcePage = resolveFallbackPage('/resources/%3Csvg%20onload%3Dalert(1)%3E', maliciousBrand)
      const xssArticleBlock = xssResourcePage?.blocks.find(b => b.blockKey === 'resource-article-body')
      const xssArticleHtmlEn = String(xssArticleBlock?.contentI18n?.en?.html || '')
      expect(xssArticleHtmlEn).not.toContain('<svg')
      expect(xssArticleHtmlEn).toContain('&lt;svg onload=alert(1)&gt;')

      // 2) 畸形 URI 编码不应抛出 URIError，原样安全回退渲染
      const malformedResourcePage = resolveFallbackPage('/resources/guide-%E0%A4%A', maliciousBrand)
      const malformedArticleBlock = malformedResourcePage?.blocks.find(b => b.blockKey === 'resource-article-body')
      const malformedArticleHtmlEn = String(malformedArticleBlock?.contentI18n?.en?.html || '')
      expect(malformedArticleHtmlEn).toContain('Guide %E0%A4%A')
    })
  })

  describe('serializeJsonLd </SCRIPT> escape', () => {
    it('将所有 `<` 转义为 \\u003c，防止大写 </SCRIPT> 或 <!-- 逃逸闭合 script 标签', () => {
      const raw = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Bottle </SCRIPT><script>alert(1)</script> <!-- comment -->',
      }
      const serialized = serializeJsonLd(raw)
      expect(serialized).not.toContain('</SCRIPT>')
      expect(serialized).not.toContain('<script>')
      expect(serialized).not.toContain('<!--')
      expect(serialized).toContain('\\u003c/SCRIPT>')
      expect(JSON.parse(serialized)).toEqual(raw)
    })
  })

  describe('category-tree 防环保护、空分类返回 [] 与预览令牌防重复透传', () => {
    it('categoryTree / flattenCategories / categoryDescendants 遇到自环或互为父子的脏数据时永不死循环', () => {
      const cyclic = [
        { id: 'c1', slug: 'cat-a', name: 'Cat A', parentId: 'c2' },
        { id: 'c2', slug: 'cat-b', name: 'Cat B', parentId: 'c1' },
        { id: 'c3', slug: 'cat-self', name: 'Cat Self', parentId: 'c3' },
      ]
      const tree = categoryTree(cyclic)
      const flat = flattenCategories(tree)
      expect(flat.map(item => item.category.id)).toEqual(['c1', 'c2', 'c3'])
      expect(categoryDescendants(tree, 'cat-a').map(c => c.id)).toContain('c1')

      // 手工构造环形节点引用同样不会触发栈溢出
      const manualA: LegacyCategoryNode = { id: 'm1', slug: 'ma', name: 'MA', parentId: 'm2', children: [] }
      const manualB: LegacyCategoryNode = { id: 'm2', slug: 'mb', name: 'MB', parentId: 'm1', children: [manualA] }
      manualA.children.push(manualB)
      expect(flattenCategories([manualA]).map(i => i.category.id)).toEqual(['m1', 'm2'])
      expect(categoryDescendants([manualA], 'missing')).toEqual([])
    })

    it('filterCategoryProducts 在空分类下严格返回 []，绝不回退展示其他分类或未分类商品', () => {
      const categories: StorefrontCategory[] = [
        { id: 'cat-1', slug: 'bottles', nameI18n: { en: 'Bottles' }, parentId: null },
        { id: 'cat-2', slug: 'empty-accessories', nameI18n: { en: 'Accessories' }, parentId: null },
      ]
      const products: StorefrontProductSummary[] = [
        {
          id: 'sp-1',
          productId: 'p-1',
          siteSlug: 'thermos-500',
          spuCode: 'TH-500',
          titleI18n: { en: 'Thermos 500ml' },
          categoryIds: ['cat-1'],
          skus: [],
        },
        {
          id: 'sp-2',
          productId: 'p-2',
          siteSlug: 'uncategorized-cup',
          spuCode: 'UC-1',
          titleI18n: { en: 'Uncategorized Cup' },
          categoryIds: [],
          skus: [],
        },
      ]

      expect(filterCategoryProducts(products, categories[1], categories)).toEqual([])
      expect(filterCategoryProducts(products, categories[0], categories).map(p => p.id)).toEqual(['sp-1'])
    })

    it('appendPreviewTokenToPath 透传 preview_token 且不重复追加已有预览参数，国家候选列表覆盖主流外贸国家', () => {
      expect(appendPreviewTokenToPath('/en/products', 'tok-123')).toBe('/en/products?preview_token=tok-123')
      expect(appendPreviewTokenToPath('/zh-CN/products?preview_token=tok-123', 'tok-123'))
        .toBe('/zh-CN/products?preview_token=tok-123')
      expect(appendPreviewTokenToPath('/zh-CN/products?previewToken=tok-123', 'tok-123'))
        .toBe('/zh-CN/products?previewToken=tok-123')
      expect(COMMON_TRADING_COUNTRIES).toContain('United States')
      expect(COMMON_TRADING_COUNTRIES).toContain('United Kingdom')
      expect(COMMON_TRADING_COUNTRIES).toContain('United Arab Emirates')
    })
  })
})
