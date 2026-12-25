import { describe, expect, it } from 'vitest'

import { escapeHtml, renderSafeMarkdown } from './ai-markdown'

describe('AI 安全 Markdown 渲染器', () => {
  it('严格转义一切原始 HTML 标签与事件属性，彻底阻断 XSS', () => {
    const malicious = [
      '<script>alert("xss")</script>',
      '<img src="https://evil.example/a.png" onerror="alert(\'pwn\')">',
      '[点击领奖](javascript:alert(1))',
      '[伪造数据](data:text/html,<script>alert(1)</script>)',
    ].join('\n\n')

    const html = renderSafeMarkdown(malicious)

    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('onerror="')
    expect(html).not.toContain('href="javascript:')
    expect(html).not.toContain('href="data:')
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
    expect(html).toContain('点击领奖')
    expect(escapeHtml('<a href="x">\'&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;')
  })

  it('支持围栏代码块（含流式未闭合态）且代码块内部语法不被二次解析', () => {
    const closed = '```ts\nconst x = a < b && c > d ? "**raw**" : "https://example.com"\n```'
    const html = renderSafeMarkdown(closed)

    expect(html).toContain('class="ai-md-code-block" data-lang="ts"')
    expect(html).toContain('<span class="ai-md-code-lang">ts</span>')
    expect(html).toContain('a &lt; b &amp;&amp; c &gt; d')
    expect(html).not.toContain('<strong>raw</strong>')
    expect(html).not.toContain('<a ')

    // 流式输出尚未收到闭合 ``` 时依然正常渲染代码块
    const streaming = '```json\n{"site":"poenyhome"}'
    expect(renderSafeMarkdown(streaming)).toContain('class="ai-md-code-block" data-lang="json"')
  })

  it('正确渲染 GFM 表格与列对齐样式', () => {
    const md = [
      '| 站点编码 | 主域名 | 状态 |',
      '| :--- | :---: | ---: |',
      '| `poenyhome` | **poenyhome.com** | 正常 |',
      '| `safetybackpack` | safetybackpack.com | 告警 |',
    ].join('\n')

    const html = renderSafeMarkdown(md)

    expect(html).toContain('<div class="ai-md-table-wrap"><table class="ai-md-table">')
    expect(html).toContain('<th style="text-align:left">站点编码</th>')
    expect(html).toContain('<th style="text-align:center">主域名</th>')
    expect(html).toContain('<th style="text-align:right">状态</th>')
    expect(html).toContain('<code class="ai-md-inline-code">poenyhome</code>')
    expect(html).toContain('<strong>poenyhome.com</strong>')
  })

  it('支持标题、无序/有序列表、引用块、分割线与安全外链', () => {
    const md = [
      '### 巡检报告',
      '',
      '> 以下链接30分钟内有效',
      '',
      '- 预览地址：[打开草稿](https://preview.poenyhome.com/draft?token=1&lang=en)',
      '- 直链访问 https://safetybackpack.com/products，请核查。',
      '',
      '1. 第一步',
      '2. 第二步',
      '',
      '---',
    ].join('\n')

    const html = renderSafeMarkdown(md)

    expect(html).toContain('<h3 class="ai-md-h ai-md-h3">巡检报告</h3>')
    expect(html).toContain('<blockquote class="ai-md-quote">以下链接30分钟内有效</blockquote>')
    expect(html).toContain('href="https://preview.poenyhome.com/draft?token=1&amp;lang=en" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('href="https://safetybackpack.com/products" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('，请核查。')
    expect(html).toContain('<ul class="ai-md-list ai-md-ul">')
    expect(html).toContain('<ol class="ai-md-list ai-md-ol">')
    expect(html).toContain('<hr class="ai-md-hr" />')
  })
})
