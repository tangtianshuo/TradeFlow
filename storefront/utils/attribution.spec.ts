import { describe, expect, it } from 'vitest'

import {
  ATTRIBUTION_TTL_MS,
  extractWhitelistedAttributionParams,
  mergeAttributionState,
  parseAttributionState,
  serializeAttributionState,
} from './attribution'

describe('attribution', () => {
  it('应只提取白名单内的广告点击 ID 与 UTM 参数，忽略无关或空参数', () => {
    const result = extractWhitelistedAttributionParams({
      gclid: ' g-101 ',
      fbclid: 'fb-202',
      ttclid: 'tt-303',
      li_fat_id: 'li-404',
      msclkid: 'ms-505',
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'cnc_2026',
      utm_content: 'hero_a',
      utm_term: 'cnc lathe',
      tf_cid: 'lnk_999',
      preview_token: 'secret-token',
      unknown_param: 'drop-me',
      empty_param: '   ',
    })

    expect(result).toEqual({
      gclid: 'g-101',
      fbclid: 'fb-202',
      ttclid: 'tt-303',
      li_fat_id: 'li-404',
      msclkid: 'ms-505',
      utm_source: 'google',
      utm_medium: 'cpc',
      utm_campaign: 'cnc_2026',
      utm_content: 'hero_a',
      utm_term: 'cnc lathe',
      tf_cid: 'lnk_999',
    })
  })

  it('firstTouch 首次写入后不应被后续有来源访问覆盖，submitTouch 应更新为最新来源', () => {
    const first = mergeAttributionState(null, {
      url: 'https://brand-a.com/?utm_source=google&gclid=g-1&preview_token=secret',
      query: { utm_source: 'google', gclid: 'g-1', preview_token: 'secret' },
      referrer: 'https://www.google.com/',
      now: 1000,
    })

    expect(first.firstTouch?.gclid).toBe('g-1')
    expect(first.firstTouch?.first_landing_url).toBe('https://brand-a.com/?utm_source=google&gclid=g-1')
    expect(first.submitTouch?.gclid).toBe('g-1')

    const second = mergeAttributionState(first, {
      url: 'https://brand-a.com/products/lathe?utm_source=linkedin&li_fat_id=li-9&tf_cid=lnk_2',
      query: { utm_source: 'linkedin', li_fat_id: 'li-9', tf_cid: 'lnk_2' },
      referrer: 'https://www.linkedin.com/',
      now: 2000,
    })

    expect(second.firstTouch?.gclid).toBe('g-1')
    expect(second.firstTouch?.utm_source).toBe('google')
    expect(second.firstTouch?.captured_at).toBe(1000)

    expect(second.submitTouch?.utm_source).toBe('linkedin')
    expect(second.submitTouch?.li_fat_id).toBe('li-9')
    expect(second.submitTouch?.tf_cid).toBe('lnk_2')
    expect(second.submitTouch?.first_landing_url).toBe('https://brand-a.com/?utm_source=google&gclid=g-1')
    expect(second.submitTouch?.captured_at).toBe(2000)
  })

  it('站内无参页面跳转不应清除已捕获的 submitTouch 来源', () => {
    const attributed = mergeAttributionState(null, {
      url: 'https://brand-a.com/?fbclid=fb-88&utm_source=meta',
      query: { fbclid: 'fb-88', utm_source: 'meta' },
      now: 1000,
    })

    const internalClick = mergeAttributionState(attributed, {
      url: 'https://brand-a.com/products/cnc-500',
      query: {},
      referrer: 'https://brand-a.com/?fbclid=fb-88&utm_source=meta',
      now: 3000,
    })

    expect(internalClick.firstTouch?.fbclid).toBe('fb-88')
    expect(internalClick.submitTouch?.fbclid).toBe('fb-88')
    expect(internalClick.submitTouch?.utm_source).toBe('meta')
  })

  it('反序列化应处理过期记录与非法 JSON 并安全返回 null', () => {
    const state = mergeAttributionState(null, {
      url: 'https://brand-a.com/?tf_cid=lnk_1',
      query: { tf_cid: 'lnk_1' },
      now: 10_000,
    })
    const serialized = serializeAttributionState(state)

    expect(parseAttributionState(serialized, 20_000)?.firstTouch?.tf_cid).toBe('lnk_1')
    expect(parseAttributionState(serialized, 10_000 + ATTRIBUTION_TTL_MS + 1)).toBeNull()
    expect(parseAttributionState('{invalid-json', 20_000)).toBeNull()
  })
})
