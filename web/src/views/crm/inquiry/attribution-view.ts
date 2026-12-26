/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 询盘来源归因与 OEM 定制诉求可读化解析器及 AI 预审状态/邮件正文视图辅助函数
 */
import type { CrmInquiryCustomizationMeta } from '@/api/crm/inquiry'

export type InquiryTagType = 'primary' | 'warning' | 'success' | 'danger' | 'info'

export interface ReadableAttributionView {
  channelLabel: string
  channelTagType: InquiryTagType
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmTerm: string | null
  landingPath: string | null
  submitPath: string | null
  referrerHost: string | null
  hasCustomization: boolean
  oemBadge: string | null
  estimatedQuantityText: string | null
  targetMarket: string | null
  customNotes: string | null
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function pickString(sources: Record<string, unknown>[], keys: string[]): string | null {
  for (const src of sources) {
    for (const key of keys) {
      const val = src[key]
      if (typeof val === 'string' && val.trim()) {
        return val.trim()
      }
    }
  }
  return null
}

function extractPathname(rawUrl: string | null): string | null {
  if (!rawUrl) {
    return null
  }
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return null
  }
  if (trimmed.startsWith('/')) {
    return trimmed.split('?')[0].split('#')[0] || '/'
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.pathname || '/'
  }
  catch {
    return trimmed.split('?')[0]
  }
}

function extractHost(rawUrl: string | null): string | null {
  if (!rawUrl) {
    return null
  }
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  }
  catch {
    return null
  }
}

function resolveSearchEngineName(host: string): string | null {
  if (host.includes('google.')) {
    return 'Google 自然搜索'
  }
  if (host.includes('bing.')) {
    return 'Bing 自然搜索'
  }
  if (host.includes('yahoo.')) {
    return 'Yahoo 自然搜索'
  }
  if (host.includes('duckduckgo.')) {
    return 'DuckDuckGo 自然搜索'
  }
  if (host.includes('baidu.')) {
    return '百度自然搜索'
  }
  if (host.includes('yandex.')) {
    return 'Yandex 自然搜索'
  }
  return null
}

function resolveChannel(
  gclid: string | null,
  fbclid: string | null,
  msclkid: string | null,
  utmSource: string | null,
  utmMedium: string | null,
  referrerHost: string | null,
): { label: string, tagType: InquiryTagType } {
  if (gclid) {
    return { label: 'Google Ads', tagType: 'warning' }
  }
  if (fbclid) {
    return { label: 'Meta Ads', tagType: 'warning' }
  }
  if (msclkid) {
    return { label: 'Microsoft Ads', tagType: 'warning' }
  }

  const mediumLower = (utmMedium || '').toLowerCase()
  const isPaidMedium = ['cpc', 'ppc', 'paid', 'ads', 'paid_social', 'paid_search'].includes(mediumLower)
  if (isPaidMedium) {
    const srcLabel = utmSource ? `${utmSource} 付费推广` : '付费广告'
    return { label: srcLabel, tagType: 'warning' }
  }

  if (referrerHost) {
    const engine = resolveSearchEngineName(referrerHost)
    if (engine) {
      return { label: engine, tagType: 'success' }
    }
    return { label: `外部引荐 (${referrerHost})`, tagType: 'primary' }
  }

  if (utmSource) {
    return { label: utmMedium ? `${utmSource} / ${utmMedium}` : utmSource, tagType: 'primary' }
  }

  return { label: '直接访问', tagType: 'info' }
}

/** 将双触点或历史扁平 sourceSnapshot 与 customizationMeta 解析为可读归因视图 */
export function parseReadableAttribution(
  sourceSnapshot?: Record<string, unknown> | null,
  customizationMeta?: CrmInquiryCustomizationMeta | null,
): ReadableAttributionView {
  const root = asRecord(sourceSnapshot)
  const firstTouch = asRecord(root.firstTouch ?? root.first_touch)
  const submitTouch = asRecord(root.submitTouch ?? root.submit_touch)

  const firstPriority = [firstTouch, root, submitTouch]
  const submitPriority = [submitTouch, root, firstTouch]

  const gclid = pickString(firstPriority, ['gclid', 'gbraid', 'wbraid'])
  const fbclid = pickString(firstPriority, ['fbclid'])
  const msclkid = pickString(firstPriority, ['msclkid'])
  const utmSource = pickString(firstPriority, ['utm_source', 'utmSource'])
  const utmMedium = pickString(firstPriority, ['utm_medium', 'utmMedium'])
  const utmCampaign = pickString(firstPriority, ['utm_campaign', 'utmCampaign'])
  const utmTerm = pickString(firstPriority, ['utm_term', 'utmTerm'])
  const rawReferrer = pickString(firstPriority, ['referrer', 'referer'])
  const referrerHost = extractHost(rawReferrer)

  const rawLanding = pickString(firstPriority, [
    'landingUrl',
    'landing_url',
    'landingPage',
    'landing_page',
    'firstLandingPage',
  ])
  const rawSubmit = pickString(submitPriority, [
    'submitUrl',
    'submit_url',
    'pageUrl',
    'page_url',
    'submitPage',
  ])

  const channel = resolveChannel(gclid, fbclid, msclkid, utmSource, utmMedium, referrerHost)

  let oemBadge: string | null = null
  if (customizationMeta?.customizationType === 'oem') {
    oemBadge = 'OEM 代工'
  }
  else if (customizationMeta?.customizationType === 'odm') {
    oemBadge = 'ODM 研发定制'
  }
  else if (customizationMeta?.customizationType === 'undecided') {
    oemBadge = '待确认定制方案'
  }

  const estimatedQuantity = customizationMeta?.estimatedQuantity
  const estimatedQuantityText
    = typeof estimatedQuantity === 'number' && Number.isFinite(estimatedQuantity) && estimatedQuantity > 0
      ? `预估 ${estimatedQuantity.toLocaleString('en-US')}`
      : null

  const targetMarket = customizationMeta?.targetMarket?.trim() || null
  const customNotes = customizationMeta?.customNotes?.trim() || null
  const hasCustomization = Boolean(oemBadge || estimatedQuantityText || targetMarket || customNotes)

  return {
    channelLabel: channel.label,
    channelTagType: channel.tagType,
    utmSource,
    utmMedium,
    utmCampaign,
    utmTerm,
    landingPath: extractPathname(rawLanding),
    submitPath: extractPathname(rawSubmit),
    referrerHost,
    hasCustomization,
    oemBadge,
    estimatedQuantityText,
    targetMarket,
    customNotes,
  }
}

/** 询盘 AI 预审状态元信息 */
export function getAiTriageStatusMeta(status: number | undefined): {
  label: string
  tagType: InquiryTagType
} {
  switch (status) {
    case 0:
      return { label: '未触发', tagType: 'info' }
    case 1:
      return { label: '分析中', tagType: 'warning' }
    case 2:
      return { label: '已就绪', tagType: 'success' }
    case 3:
      return { label: '分析失败', tagType: 'danger' }
    default:
      return { label: '未触发', tagType: 'info' }
  }
}

/** 垃圾询盘风险等级元信息 */
export function getSpamRiskMeta(risk: string | undefined): {
  label: string
  tagType: InquiryTagType
} {
  switch (risk) {
    case 'LOW':
      return { label: '低风险', tagType: 'success' }
    case 'MEDIUM':
      return { label: '中风险', tagType: 'warning' }
    case 'HIGH':
      return { label: '高风险垃圾', tagType: 'danger' }
    default:
      return { label: '未评估', tagType: 'info' }
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 若输入为纯文本则按段落包裹为干净 HTML；若已含块级 HTML 标签则直接保留 */
export function normalizeReplyBodyHtml(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    return ''
  }
  if (/<(?:p|div|br|table|ul|ol|li|h[1-6]|blockquote)\b/i.test(trimmed)) {
    return trimmed
  }
  return trimmed
    .split(/\n{2,}/)
    .map(para => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('')
}
