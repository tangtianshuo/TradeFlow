import { describe, expect, it } from '@jest/globals'

import { CMS_URL_LOCALE_MODE } from './cms.constants'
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

  it('prefix 模式输出路径前缀 /{locale}/... 且 x-default 指向 en', () => {
    expect(
      buildHreflangLinks('poenyhome.com', '/', ['zh-CN', 'en'], 'zh-CN', CMS_URL_LOCALE_MODE.PREFIX),
    ).toEqual([
      { locale: 'zh-CN', url: 'https://poenyhome.com/zh-CN' },
      { locale: 'en', url: 'https://poenyhome.com/en' },
      { locale: 'x-default', url: 'https://poenyhome.com/en' },
    ])

    expect(
      buildHreflangLinks(
        'safetybackpack.com',
        '/products/eyewash-01',
        ['en', 'zh-CN'],
        'en',
        CMS_URL_LOCALE_MODE.PREFIX,
      ),
    ).toEqual([
      { locale: 'en', url: 'https://safetybackpack.com/en/products/eyewash-01' },
      { locale: 'zh-CN', url: 'https://safetybackpack.com/zh-CN/products/eyewash-01' },
      { locale: 'x-default', url: 'https://safetybackpack.com/en/products/eyewash-01' },
    ])
  })
})
