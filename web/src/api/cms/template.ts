/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（CMS）站点模板（含影响预览与同步）及产品集合接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 站点模板（对应 cms_template） */
export interface CmsTemplateVO {
  id: string
  code: string
  name: string
  description: string | null
  templateVersion: number
  themeTokens: Record<string, unknown>
  defaultPagesSchema: unknown[]
  /** 1=启用，0=停用 */
  status: number
  createTime: number
  updateTime?: number
}

export interface CmsTemplateCreateData {
  code: string
  name: string
  description?: string
  themeTokens?: Record<string, unknown>
  defaultPagesSchema?: unknown[]
  status?: number
}

export interface CmsTemplateUpdateData {
  name?: string
  description?: string
  themeTokens?: Record<string, unknown>
  defaultPagesSchema?: unknown[]
  status?: number
}

export interface CmsTemplateBlockRefVO {
  pageSlug: string
  blockKey: string
  blockType: string
}

export interface CmsTemplateImpactSiteVO {
  siteId: string
  siteCode: string
  siteName: string
  syncedTemplateVersion: number
  latestTemplateVersion: number
  needsSync: boolean
  themeOverridden: boolean
  overriddenBlocks: CmsTemplateBlockRefVO[]
  syncableBlocks: CmsTemplateBlockRefVO[]
  missingPages: string[]
  missingBlocks: CmsTemplateBlockRefVO[]
}

export interface CmsTemplateImpactPreviewVO {
  templateId: string
  templateCode: string
  templateVersion: number
  affectedSiteCount: number
  sites: CmsTemplateImpactSiteVO[]
}

export interface CmsTemplateSyncSitesData {
  siteIds: string[]
  forceOverride?: boolean
}

export interface CmsTemplateSyncSiteDetailVO {
  siteId: string
  siteCode: string
  addedPages: number
  addedBlocks: number
  updatedBlocks: number
  skippedOverriddenBlocks: number
  themeUpdated: boolean
}

export interface CmsTemplateSyncResultVO {
  templateId: string
  templateVersion: number
  forceOverride: boolean
  syncedSiteCount: number
  details: CmsTemplateSyncSiteDetailVO[]
}

/** 产品集合选品模式：1=静态选品，2=规则筛选 */
export const CMS_COLLECTION_MODE = {
  STATIC: 1,
  RULE: 2,
} as const

export type CmsCollectionMode =
  (typeof CMS_COLLECTION_MODE)[keyof typeof CMS_COLLECTION_MODE]

export interface CmsCollectionVO {
  id: string
  code: string
  name: string
  selectionMode: CmsCollectionMode
  productIds: string[]
  filterRule: Record<string, unknown>
  status: number
  createTime: number
  updateTime?: number
}

export interface CmsCollectionCreateData {
  code: string
  name: string
  selectionMode: CmsCollectionMode
  productIds?: string[]
  filterRule?: Record<string, unknown>
  status?: number
}

export interface CmsCollectionUpdateData {
  name?: string
  selectionMode?: CmsCollectionMode
  productIds?: string[]
  filterRule?: Record<string, unknown>
  status?: number
}

export interface CmsTemplateQueryParam extends Partial<PageParam> {
  keyword?: string
  status?: number
}

export interface CmsCollectionQueryParam extends Partial<PageParam> {
  keyword?: string
  status?: number
}

/** 查询站点模板列表 */
export async function getTemplateListApi(
  params?: CmsTemplateQueryParam,
): Promise<PageResult<CmsTemplateVO> | CmsTemplateVO[]> {
  const { data } = await http.get<PageResult<CmsTemplateVO> | CmsTemplateVO[]>(
    '/cms/templates',
    { params },
  )
  return data!
}

/** 创建站点模板 */
export async function createTemplateApi(payload: CmsTemplateCreateData): Promise<string> {
  const { data } = await http.post<string>('/cms/templates', payload)
  return data!
}

/** 修改站点模板 */
export async function updateTemplateApi(
  id: string,
  payload: CmsTemplateUpdateData,
): Promise<void> {
  await http.put<null>(`/cms/templates/${id}`, payload)
}

/** 预览模板变更对各关联站点页面 / 区块的影响 */
export async function getTemplateImpactPreviewApi(
  id: string,
): Promise<CmsTemplateImpactPreviewVO> {
  const { data } = await http.get<CmsTemplateImpactPreviewVO>(
    `/cms/templates/${id}/impact-preview`,
  )
  return data!
}

/** 向选定站点批量同步模板更新 */
export async function syncTemplateToSitesApi(
  id: string,
  payload: CmsTemplateSyncSitesData,
): Promise<CmsTemplateSyncResultVO> {
  const { data } = await http.post<CmsTemplateSyncResultVO>(
    `/cms/templates/${id}/sync-sites`,
    payload,
  )
  return data!
}

/** 查询产品集合列表 */
export async function getCollectionListApi(
  params?: CmsCollectionQueryParam,
): Promise<PageResult<CmsCollectionVO> | CmsCollectionVO[]> {
  const { data } = await http.get<PageResult<CmsCollectionVO> | CmsCollectionVO[]>(
    '/cms/collections',
    { params },
  )
  return data!
}

/** 创建产品集合 */
export async function createCollectionApi(payload: CmsCollectionCreateData): Promise<string> {
  const { data } = await http.post<string>('/cms/collections', payload)
  return data!
}

/** 修改产品集合 */
export async function updateCollectionApi(
  id: string,
  payload: CmsCollectionUpdateData,
): Promise<void> {
  await http.put<null>(`/cms/collections/${id}`, payload)
}
