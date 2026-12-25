/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（CMS）双语页面与区块编排接口封装
 */
import { http } from '@/api/http'
import type { I18nTextMap } from '@/api/pim/category'

/** 页面类型：1=首页，2=产品列表，3=关于我们，4=联系我们，5=专题落地页 */
export const CMS_PAGE_TYPE = {
  HOME: 1,
  PRODUCT_LIST: 2,
  ABOUT: 3,
  CONTACT: 4,
  LANDING: 5,
} as const

export type CmsPageType = (typeof CMS_PAGE_TYPE)[keyof typeof CMS_PAGE_TYPE]

export const CMS_PAGE_TYPE_OPTIONS: readonly { value: CmsPageType; label: string }[] = [
  { value: CMS_PAGE_TYPE.HOME, label: '首页 (HOME)' },
  { value: CMS_PAGE_TYPE.PRODUCT_LIST, label: '产品列表 (PRODUCT_LIST)' },
  { value: CMS_PAGE_TYPE.ABOUT, label: '关于我们 (ABOUT)' },
  { value: CMS_PAGE_TYPE.CONTACT, label: '联系我们 (CONTACT)' },
  { value: CMS_PAGE_TYPE.LANDING, label: '专题落地页 (LANDING)' },
]

export function getCmsPageTypeLabel(pageType: number | undefined): string {
  const matched = CMS_PAGE_TYPE_OPTIONS.find(item => item.value === pageType)
  return matched ? matched.label : `类型(${pageType ?? '-'})`
}

/** 区块类型选项 */
export const CMS_BLOCK_TYPE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'HERO', label: '首屏主视觉 (HERO)' },
  { value: 'PRODUCT_GRID', label: '产品推荐网格 (PRODUCT_GRID)' },
  { value: 'FEATURE_LIST', label: '核心优势列表 (FEATURE_LIST)' },
  { value: 'FAQ', label: '常见问题 (FAQ)' },
  { value: 'INQUIRY_FORM', label: '询盘联系表单 (INQUIRY_FORM)' },
  { value: 'RICH_TEXT', label: '富文本内容 (RICH_TEXT)' },
]

/** 区块编排单元（对应 cms_page_block） */
export interface CmsPageBlockVO {
  id?: string
  siteId?: string
  pageId?: string
  blockKey: string
  blockType: string
  isOverridden: boolean
  config: Record<string, unknown>
  contentI18n: Record<string, unknown>
  sort: number
  isVisible: boolean
}

/** 站内页面（对应 cms_page） */
export interface CmsPageVO {
  id: string
  siteId: string
  slug: string
  pageType: CmsPageType
  titleI18n: I18nTextMap
  seoI18n: Record<string, { title?: string; description?: string; ogImage?: string }>
  isEnabled: boolean
  sort: number
  blocks?: CmsPageBlockVO[]
  createTime: number
  updateTime?: number
}

export interface CmsPageCreateData {
  slug: string
  pageType: CmsPageType
  titleI18n: I18nTextMap
  seoI18n?: Record<string, { title?: string; description?: string; ogImage?: string }>
  isEnabled?: boolean
  sort?: number
}

export interface CmsPageUpdateData {
  slug?: string
  pageType?: CmsPageType
  titleI18n?: I18nTextMap
  seoI18n?: Record<string, { title?: string; description?: string; ogImage?: string }>
  isEnabled?: boolean
  sort?: number
}

/** 获取指定站点下的页面列表（含区块编排） */
export async function getSitePagesApi(siteId: string): Promise<CmsPageVO[]> {
  const { data } = await http.get<CmsPageVO[]>(`/cms/sites/${siteId}/pages`)
  return data!
}

/** 新建站内页面 */
export async function createSitePageApi(
  siteId: string,
  payload: CmsPageCreateData,
): Promise<string> {
  const { data } = await http.post<string>(`/cms/sites/${siteId}/pages`, payload)
  return data!
}

/** 更新站内页面基础信息与 SEO */
export async function updatePageApi(
  pageId: string,
  payload: CmsPageUpdateData,
): Promise<void> {
  await http.put<null>(`/cms/pages/${pageId}`, payload)
}

/** 区块编排保存入参（严格对齐后端 PageBlockInputDto 白名单字段） */
export interface CmsPageBlockInputData {
  blockKey: string
  blockType: string
  config?: Record<string, unknown>
  contentI18n?: Record<string, unknown>
  sort?: number
  isVisible?: boolean
}

/** 保存页面区块编排与双语文案 */
export async function savePageBlocksApi(
  pageId: string,
  blocks: CmsPageBlockInputData[],
): Promise<CmsPageBlockVO[]> {
  const { data } = await http.put<CmsPageBlockVO[]>(`/cms/pages/${pageId}/blocks`, { blocks })
  return data!
}
