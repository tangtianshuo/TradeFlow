/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（Growth）推广活动、标准 UTM 追踪链接生成与归因汇总接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 推广活动状态：0=草稿，1=进行中，2=已暂停，3=已结束 */
export const GROWTH_CAMPAIGN_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  PAUSED: 2,
  ENDED: 3,
} as const

export type GrowthCampaignStatus =
  (typeof GROWTH_CAMPAIGN_STATUS)[keyof typeof GROWTH_CAMPAIGN_STATUS]

export interface GrowthStatusMeta {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const GROWTH_CAMPAIGN_STATUS_OPTIONS: readonly {
  value: GrowthCampaignStatus
  label: string
}[] = [
  { value: GROWTH_CAMPAIGN_STATUS.DRAFT, label: '草稿' },
  { value: GROWTH_CAMPAIGN_STATUS.ACTIVE, label: '进行中' },
  { value: GROWTH_CAMPAIGN_STATUS.PAUSED, label: '已暂停' },
  { value: GROWTH_CAMPAIGN_STATUS.ENDED, label: '已结束' },
]

export function getCampaignStatusMeta(status: number | undefined): GrowthStatusMeta {
  switch (status) {
    case GROWTH_CAMPAIGN_STATUS.DRAFT:
      return { label: '草稿', tagType: 'info' }
    case GROWTH_CAMPAIGN_STATUS.ACTIVE:
      return { label: '进行中', tagType: 'success' }
    case GROWTH_CAMPAIGN_STATUS.PAUSED:
      return { label: '已暂停', tagType: 'warning' }
    case GROWTH_CAMPAIGN_STATUS.ENDED:
      return { label: '已结束', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 推广渠道枚举 */
export const GROWTH_CHANNEL_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'google_ads', label: 'Google Ads' },
  { value: 'meta', label: 'Meta Ads' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'seo', label: 'SEO 自然流量' },
  { value: 'edm', label: 'EDM 邮件营销' },
  { value: 'other', label: '其他渠道' },
]

export function getGrowthChannelLabel(channel: string | undefined): string {
  if (!channel) {
    return '-'
  }
  const matched = GROWTH_CHANNEL_OPTIONS.find(item => item.value === channel)
  return matched ? matched.label : channel
}

/** 校验站内落地路径是否合法（必须以 / 开头，禁止协议注入或 // 开放重定向） */
export function isValidLandingPath(landingPath: string): boolean {
  const trimmed = landingPath.trim()
  if (!trimmed.startsWith('/')) {
    return false
  }
  if (trimmed.startsWith('//') || trimmed.includes('://')) {
    return false
  }
  return true
}

/** 拼装标准 UTM 追踪链接（含 tf_cid 内部活动识别码，防开放重定向） */
export function buildStandardUtmUrl(params: {
  primaryHost: string
  landingPath: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmContent?: string
  linkCode?: string
}): string {
  const host = params.primaryHost.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
  const safePath = isValidLandingPath(params.landingPath) ? params.landingPath.trim() : '/'
  const url = new URL(`https://${host || 'example.com'}${safePath}`)
  if (params.utmSource.trim()) {
    url.searchParams.set('utm_source', params.utmSource.trim())
  }
  if (params.utmMedium.trim()) {
    url.searchParams.set('utm_medium', params.utmMedium.trim())
  }
  if (params.utmCampaign.trim()) {
    url.searchParams.set('utm_campaign', params.utmCampaign.trim())
  }
  if (params.utmContent?.trim()) {
    url.searchParams.set('utm_content', params.utmContent.trim())
  }
  if (params.linkCode?.trim()) {
    url.searchParams.set('tf_cid', params.linkCode.trim())
  }
  return url.toString()
}

export interface GrowthCampaignVO {
  id: string
  siteId: string | null
  siteName?: string | null
  code: string
  name: string
  channel: string
  budgetAmount: string | number | null
  budgetCurrency: string
  startAt: number | null
  endAt: number | null
  status: GrowthCampaignStatus
  remark: string | null
  createTime: number
  updateTime?: number
}

export interface GrowthCampaignPageParam extends Partial<PageParam> {
  siteId?: string
  channel?: string
  status?: GrowthCampaignStatus
  keyword?: string
}

export interface GrowthCampaignCreateData {
  siteId?: string | null
  code: string
  name: string
  channel: string
  budgetAmount?: string | number | null
  budgetCurrency?: string
  startAt?: number | null
  endAt?: number | null
  status?: GrowthCampaignStatus
  remark?: string
}

export interface GrowthCampaignUpdateData {
  siteId?: string | null
  name?: string
  channel?: string
  budgetAmount?: string | number | null
  budgetCurrency?: string
  startAt?: number | null
  endAt?: number | null
  status?: GrowthCampaignStatus
  remark?: string
}

export interface GrowthTrackingLinkVO {
  id: string
  campaignId: string
  campaignName?: string
  siteId: string
  siteName?: string
  linkCode: string
  label: string
  landingPath: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmContent: string | null
  fullUrl: string
  createTime: number
}

export interface GrowthTrackingLinkPageParam extends Partial<PageParam> {
  campaignId?: string
  siteId?: string
  keyword?: string
}

export interface GrowthTrackingLinkCreateData {
  campaignId: string
  siteId: string
  label: string
  landingPath: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmContent?: string
}

export interface GrowthAttributionChannelRow {
  channel: string
  campaignId: string | null
  campaignName: string | null
  verifiableSubmissions: number
  leadClicks: number
  whatsappClicks: number
  mailtoClicks: number
}

export interface GrowthAttributionSummaryVO {
  totalVerifiableSubmissions: number
  unknownSourceSubmissions: number
  totalLeadClicks: number
  rows: GrowthAttributionChannelRow[]
}

export interface GrowthAttributionQueryParam {
  siteId?: string
  campaignId?: string
  startAt?: number
  endAt?: number
}

/** 分页查询推广活动 */
export async function getCampaignPageApi(
  params: GrowthCampaignPageParam,
): Promise<PageResult<GrowthCampaignVO>> {
  const { data } = await http.get<PageResult<GrowthCampaignVO>>('/growth/campaigns', { params })
  return data
}

/** 新增推广活动 */
export async function createCampaignApi(payload: GrowthCampaignCreateData): Promise<string> {
  const { data } = await http.post<string>('/growth/campaigns', payload)
  return data!
}

/** 修改推广活动 */
export async function updateCampaignApi(
  id: string,
  payload: GrowthCampaignUpdateData,
): Promise<void> {
  await http.put<null>(`/growth/campaigns/${id}`, payload)
}

/** 分页查询追踪链接 */
export async function getTrackingLinkPageApi(
  params: GrowthTrackingLinkPageParam,
): Promise<PageResult<GrowthTrackingLinkVO>> {
  const { data } = await http.get<PageResult<GrowthTrackingLinkVO>>(
    '/growth/tracking-links',
    { params },
  )
  return data
}

/** 生成标准 UTM 追踪链接 */
export async function createTrackingLinkApi(
  payload: GrowthTrackingLinkCreateData,
): Promise<GrowthTrackingLinkVO> {
  const { data } = await http.post<GrowthTrackingLinkVO>('/growth/tracking-links', payload)
  return data!
}

/** 删除追踪链接 */
export async function deleteTrackingLinkApi(id: string): Promise<void> {
  await http.delete<null>(`/growth/tracking-links/${id}`)
}

/** 查询归因汇总（严格独立于 GSC 口径） */
export async function getAttributionSummaryApi(
  params?: GrowthAttributionQueryParam,
): Promise<GrowthAttributionSummaryVO> {
  const { data } = await http.get<GrowthAttributionSummaryVO>(
    '/growth/attribution/summary',
    { params },
  )
  return data!
}
