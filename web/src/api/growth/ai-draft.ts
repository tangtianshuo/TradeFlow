/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（Growth）AI 提供商配置、文案草稿队列、人工降级编辑与采纳应用接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 草稿状态：0=排队中，1=AI已生成，2=AI失败待人工，3=人工已编辑，4=已采纳应用 */
export const GROWTH_AI_DRAFT_STATUS = {
  QUEUED: 0,
  GENERATED: 1,
  FAILED: 2,
  EDITED: 3,
  APPLIED: 4,
} as const

export type GrowthAiDraftStatus =
  (typeof GROWTH_AI_DRAFT_STATUS)[keyof typeof GROWTH_AI_DRAFT_STATUS]

export const GROWTH_AI_DRAFT_STATUS_OPTIONS: readonly {
  value: GrowthAiDraftStatus
  label: string
}[] = [
  { value: GROWTH_AI_DRAFT_STATUS.QUEUED, label: '排队中' },
  { value: GROWTH_AI_DRAFT_STATUS.GENERATED, label: 'AI 已生成' },
  { value: GROWTH_AI_DRAFT_STATUS.FAILED, label: 'AI 失败待人工' },
  { value: GROWTH_AI_DRAFT_STATUS.EDITED, label: '人工已编辑' },
  { value: GROWTH_AI_DRAFT_STATUS.APPLIED, label: '已采纳应用' },
]

export function getAiDraftStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  switch (status) {
    case GROWTH_AI_DRAFT_STATUS.QUEUED:
      return { label: '排队中', tagType: 'primary' }
    case GROWTH_AI_DRAFT_STATUS.GENERATED:
      return { label: 'AI 已生成', tagType: 'success' }
    case GROWTH_AI_DRAFT_STATUS.FAILED:
      return { label: 'AI 失败待人工', tagType: 'danger' }
    case GROWTH_AI_DRAFT_STATUS.EDITED:
      return { label: '人工已编辑', tagType: 'warning' }
    case GROWTH_AI_DRAFT_STATUS.APPLIED:
      return { label: '已采纳应用', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 草稿类型：1=产品详情，2=SEO Meta，3=社媒推广包 */
export const GROWTH_AI_DRAFT_TYPE = {
  PRODUCT_DETAIL: 1,
  SEO_META: 2,
  SOCIAL_PACK: 3,
} as const

export type GrowthAiDraftType =
  (typeof GROWTH_AI_DRAFT_TYPE)[keyof typeof GROWTH_AI_DRAFT_TYPE]

export const GROWTH_AI_DRAFT_TYPE_OPTIONS: readonly {
  value: GrowthAiDraftType
  label: string
}[] = [
  { value: GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL, label: '产品详情' },
  { value: GROWTH_AI_DRAFT_TYPE.SEO_META, label: 'SEO Meta' },
  { value: GROWTH_AI_DRAFT_TYPE.SOCIAL_PACK, label: '社媒推广包' },
]

export function getAiDraftTypeLabel(draftType: number | undefined): string {
  const matched = GROWTH_AI_DRAFT_TYPE_OPTIONS.find(item => item.value === draftType)
  return matched ? matched.label : `类型(${draftType ?? '-'})`
}

/** 内容来源类型：1=AI 生成，2=AI+人工修订，3=纯人工降级撰写 */
export const GROWTH_AI_SOURCE_TYPE = {
  AI: 1,
  AI_EDITED: 2,
  MANUAL_FALLBACK: 3,
} as const

export function getAiSourceTypeLabel(sourceType: number | undefined): string {
  switch (sourceType) {
    case GROWTH_AI_SOURCE_TYPE.AI:
      return 'AI 生成'
    case GROWTH_AI_SOURCE_TYPE.AI_EDITED:
      return 'AI + 人工修订'
    case GROWTH_AI_SOURCE_TYPE.MANUAL_FALLBACK:
      return '纯人工降级撰写'
    default:
      return sourceType === undefined ? '-' : `未知(${sourceType})`
  }
}

/** 判断草稿是否允许重试 AI 生成（仅 FAILED 状态） */
export function canRetryAiDraft(status: number): boolean {
  return status === GROWTH_AI_DRAFT_STATUS.FAILED
}

/** 判断草稿是否允许人工编辑（AI 失败时也可直接降级编写，排队中与已采纳外均可编辑） */
export function canEditAiDraft(status: number): boolean {
  return (
    status === GROWTH_AI_DRAFT_STATUS.GENERATED
    || status === GROWTH_AI_DRAFT_STATUS.FAILED
    || status === GROWTH_AI_DRAFT_STATUS.EDITED
  )
}

/** 判断草稿是否允许确认采纳（需有有效正文且状态为 AI 已生成 / 人工已编辑） */
export function canApplyAiDraft(
  draft: Pick<GrowthAiDraftVO, 'status' | 'finalContent'> | null,
): boolean {
  if (!draft) {
    return false
  }
  const allowedStatus =
    draft.status === GROWTH_AI_DRAFT_STATUS.GENERATED
    || draft.status === GROWTH_AI_DRAFT_STATUS.EDITED
  if (!allowedStatus || !draft.finalContent) {
    return false
  }
  const { title, summary, body, seoTitle, seoDescription } = draft.finalContent
  return Boolean(
    title?.trim()
    || summary?.trim()
    || body?.trim()
    || seoTitle?.trim()
    || seoDescription?.trim(),
  )
}

export interface GrowthAiProviderVO {
  id: string
  name: string
  providerType: string
  baseUrl: string
  modelName: string
  apiKeyMasked: string
  isDefault: boolean
  /** 1=启用，0=停用 */
  status: number
  createTime: number
}

export interface GrowthAiProviderCreateData {
  name: string
  providerType: string
  baseUrl: string
  modelName: string
  apiKey: string
  isDefault?: boolean
  status?: number
}

export interface GrowthAiProviderUpdateData {
  name?: string
  providerType?: string
  baseUrl?: string
  modelName?: string
  apiKey?: string
  isDefault?: boolean
  status?: number
}

export interface GrowthAiDraftContent {
  title?: string
  summary?: string
  body?: string
  seoTitle?: string
  seoDescription?: string
  seoKeywords?: string
  socialPosts?: string[]
}

export interface GrowthAiDraftVO {
  id: string
  siteId: string
  siteName?: string
  productId: string | null
  productName?: string | null
  skuVersionId: string | null
  providerId: string | null
  locale: string
  draftType: GrowthAiDraftType
  sourceType: number
  promptInputs: Record<string, unknown>
  aiOutput: GrowthAiDraftContent | null
  finalContent: GrowthAiDraftContent | null
  status: GrowthAiDraftStatus
  lastError: string | null
  appliedTarget: string | null
  appliedAt: number | null
  createTime: number
  updateTime?: number
}

export interface GrowthAiDraftPageParam extends Partial<PageParam> {
  siteId?: string
  status?: GrowthAiDraftStatus
  draftType?: GrowthAiDraftType
  locale?: string
}

export interface GrowthAiDraftGenerateData {
  siteId: string
  productId?: string | null
  skuVersionId?: string | null
  providerId?: string | null
  locale: string
  draftType: GrowthAiDraftType
  promptInputs?: Record<string, unknown>
  manualFallback?: boolean
  finalContent?: GrowthAiDraftContent
}

export interface GrowthAiDraftUpdateData {
  finalContent: GrowthAiDraftContent
}

export interface GrowthAiDraftApplyData {
  targetType: 'pim_site_product' | 'cms_page_block'
  targetId: string
}

/** 获取 AI 模型提供商配置列表（API Key 仅返掩码，兼容后端分页包裹结构） */
export async function getAiProviderListApi(): Promise<GrowthAiProviderVO[]> {
  const { data } = await http.get<GrowthAiProviderVO[] | PageResult<GrowthAiProviderVO>>('/growth/ai-providers', {
    params: { pageNo: 1, pageSize: 50 },
  })
  return Array.isArray(data) ? data : (data?.list ?? [])
}

/** 新增 AI 模型配置 */
export async function createAiProviderApi(payload: GrowthAiProviderCreateData): Promise<string> {
  const { data } = await http.post<string>('/growth/ai-providers', payload)
  return data!
}

/** 修改 AI 模型配置 */
export async function updateAiProviderApi(
  id: string,
  payload: GrowthAiProviderUpdateData,
): Promise<void> {
  await http.put<null>(`/growth/ai-providers/${id}`, payload)
}

/** 分页查询 AI 文案草稿队列 */
export async function getAiDraftPageApi(
  params: GrowthAiDraftPageParam,
): Promise<PageResult<GrowthAiDraftVO>> {
  const { data } = await http.get<PageResult<GrowthAiDraftVO>>('/growth/ai-drafts', { params })
  return data
}

/** 获取草稿详情与 AI/人工对比 */
export async function getAiDraftDetailApi(id: string): Promise<GrowthAiDraftVO> {
  const { data } = await http.get<GrowthAiDraftVO>(`/growth/ai-drafts/${id}`)
  return data!
}

/** 发起 AI 草稿生成（或直接创建纯人工草稿） */
export async function generateAiDraftApi(
  payload: GrowthAiDraftGenerateData,
): Promise<GrowthAiDraftVO> {
  const { data } = await http.post<GrowthAiDraftVO>('/growth/ai-drafts/generate', payload)
  return data!
}

/** 重试失败的 AI 草稿生成任务 */
export async function retryAiDraftApi(id: string): Promise<void> {
  await http.post<null>(`/growth/ai-drafts/${id}/retry`)
}

/** 人工审校与降级编辑草稿内容 */
export async function updateAiDraftApi(
  id: string,
  payload: GrowthAiDraftUpdateData,
): Promise<void> {
  await http.put<null>(`/growth/ai-drafts/${id}`, payload)
}

/** 采纳并应用草稿到站点商品或页面区块 */
export async function applyAiDraftApi(
  id: string,
  payload: GrowthAiDraftApplyData,
): Promise<void> {
  await http.post<null>(`/growth/ai-drafts/${id}/apply`, payload)
}
