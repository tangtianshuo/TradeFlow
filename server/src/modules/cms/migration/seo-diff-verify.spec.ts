import { describe, expect, it } from '@jest/globals'

import {
  compareUrlSeoSignals,
  extractPathsFromSitemapXml,
  extractSeoSignals,
} from './seo-diff-verify'

describe('UAT A06 逐 URL SEO 等价校验工具', () => {
  it('从 Sitemap XML 精确提取去重后的公开路径', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://poenyhome.com/en</loc></url>
        <url><loc>https://poenyhome.com/en/products/tumbler-01</loc></url>
        <url><loc>https://poenyhome.com/en</loc></url>
      </urlset>`
    expect(extractPathsFromSitemapXml(xml)).toEqual(['/en', '/en/products/tumbler-01'])
  })

  it('等价页面校验通过，拦截状态码回归、错误 noindex 泄漏与缺失 canonical/hreflang', () => {
    const goodHtml = `
      <html><head>
        <title>Insulated Tumbler | Poenyhome</title>
        <meta name="description" content="OEM drinkware" />
        <link rel="canonical" href="https://poenyhome.com/en/products/tumbler-01" />
        <link rel="alternate" hreflang="en" href="https://poenyhome.com/en/products/tumbler-01" />
        <script type="application/ld+json">{"@type":"Product","name":"Tumbler"}</script>
      </head><body><h1>Insulated Tumbler</h1></body></html>`

    const legacy = extractSeoSignals(goodHtml, 200, null)
    const targetGood = extractSeoSignals(goodHtml, 200, null)
    expect(legacy.jsonLdTypes).toEqual(['Product'])
    expect(compareUrlSeoSignals('/en/products/tumbler-01', legacy, targetGood).passed).toBe(true)

    // 模拟目标站错误返回 X-Robots-Tag: noindex 且 404
    const targetBad = extractSeoSignals('<html><head></head><body>Not found</body></html>', 404, 'noindex, nofollow')
    const diff = compareUrlSeoSignals('/en/resources/wildland-firefighting-equipment-faq', legacy, targetBad)
    expect(diff.passed).toBe(false)
    expect(diff.issues.some(i => i.includes('状态码回归'))).toBe(true)
    expect(diff.issues.some(i => i.includes('错误 noindex 泄漏'))).toBe(true)
    expect(diff.issues.some(i => i.includes('canonical'))).toBe(true)
  })
})
