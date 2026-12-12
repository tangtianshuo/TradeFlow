import { describe, expect, it } from 'vitest'

import { sanitizeRichTextHtml, StorefrontApiError, unwrapApiResponse } from './api'

describe('api utils', () => {
  it('应正确解包 code=0 响应，并在 code!==0 时抛出 StorefrontApiError', () => {
    expect(unwrapApiResponse({ code: 0, data: { status: 'OK' } })).toEqual({ status: 'OK' })
    expect(unwrapApiResponse({ status: 'OK' })).toEqual({ status: 'OK' })

    expect(() => unwrapApiResponse({ code: 400400000, message: '预览令牌无效' }))
      .toThrow(StorefrontApiError)
  })

  it('应过滤富文本中的脚本标签、内联事件与 javascript 伪协议', () => {
    const dirty = '<p onclick="alert(1)">Hello</p><script>steal()</script><a href="javascript:void(0)">Link</a>'
    const clean = sanitizeRichTextHtml(dirty)

    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('onclick=')
    expect(clean).not.toContain('javascript:')
    expect(clean).toContain('<p>Hello</p>')
  })
})
