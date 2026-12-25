/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 站群管理（CMS）站点独立分类树与站点商品外链接口封装
 */
import { http } from '@/api/http'
import type { I18nTextMap } from '@/api/pim/category'

export interface CmsSiteCategoryVO {
  id: string
  siteId: string
  parentId: string | null
  slug: string
  nameI18n: I18nTextMap
  descriptionI18n: I18nTextMap
  imageAssetId: string | null
  seoI18n: Record<string, unknown>
  buyingGuideI18n: I18nTextMap
  comparisonParametersI18n: I18nTextMap
  sort: number
  isEnabled: boolean
  createTime: number
  updateTime?: number
}

export interface SaveSiteCategoryData {
  siteId?: string
  parentId?: string | null
  slug?: string
  nameI18n?: I18nTextMap
  descriptionI18n?: I18nTextMap
  imageAssetId?: string | null
  seoI18n?: Record<string, unknown>
  buyingGuideI18n?: I18nTextMap
  comparisonParametersI18n?: I18nTextMap
  sort?: number
  isEnabled?: boolean
}

export interface CmsSiteExternalLinkVO {
  id: string
  siteId: string
  productId: string
  skuId: string | null
  platform: string
  kind: 'product' | 'store'
  url: string
  enabled: boolean
  sort: number
  createTime: number
}

export interface SaveSiteExternalLinkData {
  siteId: string
  productId: string
  skuId?: string | null
  platform: string
  kind: 'product' | 'store'
  url: string
  enabled?: boolean
  sort?: number
}

/** 按站点查询分类列表 */
export async function listSiteCategoriesApi(siteId: string): Promise<CmsSiteCategoryVO[]> {
  const { data } = await http.get<CmsSiteCategoryVO[]>('/cms/site-categories', {
    params: { siteId },
  })
  return data ?? []
}

/** 新增站点分类 */
export async function createSiteCategoryApi(
  payload: SaveSiteCategoryData & { siteId: string; slug: string; nameI18n: I18nTextMap },
): Promise<CmsSiteCategoryVO> {
  const { data } = await http.post<CmsSiteCategoryVO>('/cms/site-categories', payload)
  return data!
}

/** 更新站点分类 */
export async function updateSiteCategoryApi(
  id: string,
  payload: SaveSiteCategoryData,
): Promise<CmsSiteCategoryVO> {
  const { data } = await http.put<CmsSiteCategoryVO>(`/cms/site-categories/${id}`, payload)
  return data!
}

/** 删除站点分类 */
export async function deleteSiteCategoryApi(id: string): Promise<void> {
  await http.delete<null>(`/cms/site-categories/${id}`)
}

/** 查询站点上架商品当前已绑定的分类 ID 列表 */
export async function listSiteProductCategoryIdsApi(
  siteId: string,
  siteProductId: string,
): Promise<string[]> {
  const { data } = await http.get<string[]>('/cms/site-categories/bindings/product', {
    params: { siteId, siteProductId },
  })
  return data ?? []
}

/** 绑定站点上架商品的站点分类列表 */
export async function bindSiteProductCategoriesApi(payload: {
  siteId: string
  siteProductId: string
  categoryIds: string[]
}): Promise<void> {
  await http.put<null>('/cms/site-categories/bindings/product', payload)
}

/** 按站点查询商品外链 */
export async function listSiteExternalLinksApi(
  siteId: string,
  productId?: string,
): Promise<CmsSiteExternalLinkVO[]> {
  const { data } = await http.get<CmsSiteExternalLinkVO[]>('/cms/site-external-links', {
    params: productId ? { siteId, productId } : { siteId },
  })
  return data ?? []
}

/** 新增站点商品外链 */
export async function createSiteExternalLinkApi(
  payload: SaveSiteExternalLinkData,
): Promise<CmsSiteExternalLinkVO> {
  const { data } = await http.post<CmsSiteExternalLinkVO>('/cms/site-external-links', payload)
  return data!
}

/** 删除站点商品外链 */
export async function deleteSiteExternalLinkApi(id: string): Promise<void> {
  await http.delete<null>(`/cms/site-external-links/${id}`)
}
