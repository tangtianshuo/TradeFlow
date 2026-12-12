/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）类目树接口封装与多语言展示辅助
 */
import { http } from '@/api/http'

/** 双语文本映射（如 { en: '...', 'zh-CN': '...' }） */
export type I18nTextMap = Record<string, string>

/** 产品类目节点（对应后端 pim_category） */
export interface PimCategoryVO {
  id: string
  parentId: string | null
  code: string
  nameI18n: I18nTextMap
  sort: number
  /** 1=启用，0=停用 */
  status: number
  children?: PimCategoryVO[]
  createTime: number
  updateTime?: number
}

/** 创建类目载荷 */
export interface PimCategoryCreateData {
  parentId?: string | null
  code: string
  nameI18n: I18nTextMap
  sort?: number
  status?: number
}

/** 更新类目载荷 */
export interface PimCategoryUpdateData {
  parentId?: string | null
  code?: string
  nameI18n?: I18nTextMap
  sort?: number
  status?: number
}

/** 读取双语映射首选展示文案（优先 zh-CN，其次 en，再次任意非空值） */
export function formatI18nText(
  map: I18nTextMap | null | undefined,
  preferredLocale: 'zh-CN' | 'en' = 'zh-CN',
  fallback = '-',
): string {
  if (!map) {
    return fallback
  }
  const preferred = map[preferredLocale]?.trim()
  if (preferred) {
    return preferred
  }
  const altLocale = preferredLocale === 'zh-CN' ? 'en' : 'zh-CN'
  const alt = map[altLocale]?.trim()
  if (alt) {
    return alt
  }
  const first = Object.values(map).find(val => typeof val === 'string' && val.trim().length > 0)
  return first?.trim() || fallback
}

/** 获取产品类目树 */
export async function getCategoryTreeApi(): Promise<PimCategoryVO[]> {
  const { data } = await http.get<PimCategoryVO[]>('/pim/categories/tree')
  return data!
}

/** 新增产品类目 */
export async function createCategoryApi(payload: PimCategoryCreateData): Promise<string> {
  const { data } = await http.post<string>('/pim/categories', payload)
  return data!
}

/** 修改产品类目 */
export async function updateCategoryApi(
  id: string,
  payload: PimCategoryUpdateData,
): Promise<void> {
  await http.put<null>(`/pim/categories/${id}`, payload)
}

/** 删除产品类目 */
export async function deleteCategoryApi(id: string): Promise<void> {
  await http.delete<null>(`/pim/categories/${id}`)
}
