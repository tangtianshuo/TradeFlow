import { describe, expect, it } from 'vitest'

import {
  getAiTriageStatusMeta,
  getSpamRiskMeta,
  normalizeReplyBodyHtml,
  parseReadableAttribution,
} from './attribution-view'

describe('parseReadableAttribution', () => {
  it('classifies Google Ads via gclid with UTM campaign, term, landing and submit paths', () => {
    const result = parseReadableAttribution(
      {
        firstTouch: {
          gclid: 'CjwKCAjw-test-123',
          utm_source: 'google',
          utm_medium: 'cpc',
          utm_campaign: 'oem_bedding_us',
          utm_term: 'silk pillowcase oem',
          landingUrl: 'https://poenyhome.com/en/oem-odm?gclid=CjwKCAjw-test-123',
          referrer: 'https://www.google.com/',
        },
        submitTouch: {
          pageUrl: 'https://poenyhome.com/en/products/mulberry-silk-pillowcase',
        },
      },
      {
        customizationType: 'oem',
        estimatedQuantity: 2000,
        targetMarket: 'US',
        customNotes: 'Custom gift box + woven label',
      },
    )

    expect(result.channelLabel).toBe('Google Ads')
    expect(result.channelTagType).toBe('warning')
    expect(result.utmCampaign).toBe('oem_bedding_us')
    expect(result.utmTerm).toBe('silk pillowcase oem')
    expect(result.landingPath).toBe('/en/oem-odm')
    expect(result.submitPath).toBe('/en/products/mulberry-silk-pillowcase')
    expect(result.oemBadge).toBe('OEM 代工')
    expect(result.estimatedQuantityText).toBe('预估 2,000')
    expect(result.targetMarket).toBe('US')
    expect(result.customNotes).toBe('Custom gift box + woven label')
    expect(result.hasCustomization).toBe(true)
  })

  it('classifies Meta Ads via fbclid and supports snake_case legacy snapshots', () => {
    const result = parseReadableAttribution({
      first_touch: {
        fbclid: 'IwAR-meta-999',
        utm_campaign: 'safety_backpack_eu',
        landing_url: '/en/collections/high-vis',
      },
      submit_url: '/en/contact',
    })

    expect(result.channelLabel).toBe('Meta Ads')
    expect(result.channelTagType).toBe('warning')
    expect(result.utmCampaign).toBe('safety_backpack_eu')
    expect(result.landingPath).toBe('/en/collections/high-vis')
    expect(result.submitPath).toBe('/en/contact')
    expect(result.hasCustomization).toBe(false)
  })

  it('classifies organic search from search engine referrer', () => {
    const result = parseReadableAttribution({
      referrer: 'https://www.google.co.uk/search?q=reflective+backpack',
      landingUrl: 'https://safetybackpack.com/en/products/sb-01',
    })

    expect(result.channelLabel).toBe('Google 自然搜索')
    expect(result.channelTagType).toBe('success')
    expect(result.landingPath).toBe('/en/products/sb-01')
  })

  it('classifies external referral when non-search referrer is present', () => {
    const result = parseReadableAttribution({
      firstTouch: {
        referrer: 'https://www.alibaba.com/product-detail/123.html',
        landingPage: '/en/oem-odm',
      },
    })

    expect(result.channelLabel).toBe('外部引荐 (www.alibaba.com)')
    expect(result.channelTagType).toBe('primary')
    expect(result.landingPath).toBe('/en/oem-odm')
  })

  it('falls back safely to direct visit on empty or malformed snapshots', () => {
    const result = parseReadableAttribution(null, null)

    expect(result.channelLabel).toBe('直接访问')
    expect(result.channelTagType).toBe('info')
    expect(result.utmCampaign).toBeNull()
    expect(result.utmTerm).toBeNull()
    expect(result.landingPath).toBeNull()
    expect(result.submitPath).toBeNull()
    expect(result.hasCustomization).toBe(false)
  })

  it('handles ODM customization badge cleanly', () => {
    const result = parseReadableAttribution(undefined, {
      customizationType: 'odm',
      estimatedQuantity: 500,
    })

    expect(result.oemBadge).toBe('ODM 研发定制')
    expect(result.estimatedQuantityText).toBe('预估 500')
    expect(result.hasCustomization).toBe(true)
  })
})

describe('AI triage & reply helpers', () => {
  it('maps AI triage statuses and spam risk levels to tags', () => {
    expect(getAiTriageStatusMeta(0)).toEqual({ label: '未触发', tagType: 'info' })
    expect(getAiTriageStatusMeta(1)).toEqual({ label: '分析中', tagType: 'warning' })
    expect(getAiTriageStatusMeta(2)).toEqual({ label: '已就绪', tagType: 'success' })
    expect(getAiTriageStatusMeta(3)).toEqual({ label: '分析失败', tagType: 'danger' })

    expect(getSpamRiskMeta('LOW')).toEqual({ label: '低风险', tagType: 'success' })
    expect(getSpamRiskMeta('MEDIUM')).toEqual({ label: '中风险', tagType: 'warning' })
    expect(getSpamRiskMeta('HIGH')).toEqual({ label: '高风险垃圾', tagType: 'danger' })
  })

  it('wraps plain text into safe HTML paragraphs and preserves existing HTML', () => {
    expect(normalizeReplyBodyHtml('Hello Alice,\n\nThanks for your inquiry.')).toBe(
      '<p>Hello Alice,</p><p>Thanks for your inquiry.</p>',
    )
    expect(normalizeReplyBodyHtml('<p>Already <strong>HTML</strong></p>')).toBe(
      '<p>Already <strong>HTML</strong></p>',
    )
  })
})
