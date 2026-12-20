import { describe, expect, it } from '@jest/globals'

import { buildHreflangLinks } from './cms.utils'

describe('独立站语言互链', () => {
  it.each(['/', '/about', '/products/cup'])('%s 保留原路由，以 lang 选择非默认语种', (slug) => {
    const links = buildHreflangLinks('brand.example', slug, ['en', 'zh-CN'], 'en')
    const canonical = `https://brand.example${slug}`
    expect(links).toEqual([
      { locale: 'en', url: canonical },
      { locale: 'zh-CN', url: `${canonical}?lang=zh-CN` },
      { locale: 'x-default', url: canonical },
    ])
  })
})
