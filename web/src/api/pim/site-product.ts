/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）站点选品上架与双语 / SEO 覆写接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'
import type { I18nTextMap } from '@/api/pim/category'

/** 站点 SEO 覆写对象 */
export interface PimSiteProductSeoMap {
  [locale: string]: {
    title?: string
    description?: string
    keywords?: string
  }
}

export interface SiteProductFaqItem {
  question: I18nTextMap
  answer: I18nTextMap
}

/** 站点上架与覆写记录（对应 pim_site_product） */
export interface PimSiteProductVO {
  id: string
  siteId: string
  productId: string
  spuCode?: string
  productNameI18n?: I18nTextMap
  productStatus?: number
  isPublished: boolean
  publishedAt: number | null
  overrideTitleI18n: I18nTextMap | null
  overrideSummaryI18n: I18nTextMap | null
  overrideDescriptionI18n: I18nTextMap | null
  overrideSeoI18n: PimSiteProductSeoMap | null
  resolvedTitleI18n?: I18nTextMap
  siteSlug: string | null
  publicLocales?: string[]
  faqI18n?: SiteProductFaqItem[]
  homePromoted?: boolean
  whatsappOverride?: string | null
  whatsappOverrideRegion?: string | null
  enabledSkuIds?: string[]
  sort: number
  createTime: number
  updateTime?: number
}

export interface PimSiteProductPageParam extends Partial<PageParam> {
  siteId?: string
  keyword?: string
  isPublished?: boolean
}

export interface PimSiteProductBatchAssignData {
  siteId: string
  productIds: string[]
  isPublished?: boolean
}

export interface PimSiteProductBatchAssignResultVO {
  assignedCount: number
  skippedCount: number
  items: PimSiteProductVO[]
}

export interface PimSiteProductUpdateData {
  isPublished?: boolean
  overrideTitleI18n?: I18nTextMap | null
  overrideSummaryI18n?: I18nTextMap | null
  overrideDescriptionI18n?: I18nTextMap | null
  overrideSeoI18n?: PimSiteProductSeoMap | null
  siteSlug?: string | null
  enabledSkuIds?: string[]
  publicLocales?: string[]
  faqI18n?: SiteProductFaqItem[]
  homePromoted?: boolean
  whatsappOverride?: string | null
  whatsappOverrideRegion?: string | null
  sort?: number
}

/** 按站点分页查询上架与覆写列表 */
export async function getSiteProductPageApi(
  params: PimSiteProductPageParam,
): Promise<PageResult<PimSiteProductVO>> {
  const { data } = await http.get<PageResult<PimSiteProductVO>>('/pim/site-products', { params })
  return data
}

/** 批量将企业共享产品分配至指定站点 */
export async function batchAssignSiteProductsApi(
  payload: PimSiteProductBatchAssignData,
): Promise<PimSiteProductBatchAssignResultVO> {
  const { data } = await http.post<PimSiteProductBatchAssignResultVO>(
    '/pim/site-products/batch-assign',
    payload,
  )
  return data!
}

/** 维护站点覆写标题、卖点、详情、SEO、Slug 与上下架状态 */
export async function updateSiteProductApi(
  id: string,
  payload: PimSiteProductUpdateData,
): Promise<void> {
  await http.put<null>(`/pim/site-products/${id}`, payload)
}
