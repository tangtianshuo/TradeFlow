/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）产品 SPU、SKU、不可变版本快照与历史编码别名接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'
import type { I18nTextMap } from '@/api/pim/category'

/** 产品 / SKU 生命周期状态（0=草稿，1=在售，2=停用） */
export const PIM_ITEM_STATUS = {
  DRAFT: 0,
  ACTIVE: 1,
  DISABLED: 2,
} as const

export type PimItemStatus = (typeof PIM_ITEM_STATUS)[keyof typeof PIM_ITEM_STATUS]

export interface PimStatusOption {
  value: PimItemStatus
  label: string
  tagType: 'info' | 'success' | 'danger'
}

export const PIM_ITEM_STATUS_OPTIONS: readonly PimStatusOption[] = [
  { value: PIM_ITEM_STATUS.DRAFT, label: '草稿', tagType: 'info' },
  { value: PIM_ITEM_STATUS.ACTIVE, label: '在售', tagType: 'success' },
  { value: PIM_ITEM_STATUS.DISABLED, label: '停用', tagType: 'danger' },
]

const STATUS_META_MAP = new Map<number, PimStatusOption>(
  PIM_ITEM_STATUS_OPTIONS.map(item => [item.value, item]),
)

export function getPimItemStatusMeta(status: number | undefined): {
  label: string
  tagType: 'info' | 'success' | 'danger'
} {
  const matched = status !== undefined ? STATUS_META_MAP.get(status) : undefined
  if (matched) {
    return { label: matched.label, tagType: matched.tagType }
  }
  return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
}

/** SKU 历史编码别名（对应 pim_sku_code_alias） */
export interface PimSkuCodeAliasVO {
  id: string
  skuId: string
  aliasCode: string
  /** 1=历史改码留存，2=人工绑定外部别名 */
  aliasType: number
  reason: string | null
  createTime: number
}

/** 不可变 SKU 版本快照（对应 pim_sku_version） */
export interface PimSkuVersionVO {
  id: string
  skuId: string
  versionNo: number
  skuCodeSnapshot: string
  nameI18nSnapshot: I18nTextMap
  unitSnapshot: string
  moqSnapshot: number
  referencePriceSnapshot: string | number | null
  currencySnapshot: string
  hsCodeSnapshot: string | null
  specSnapshot: Record<string, unknown>
  imagesSnapshot: string[]
  contentHash: string
  changeNote: string | null
  creator?: string | null
  createTime: number
}

/** SKU 主档视图对象（对应 pim_sku） */
export interface PimSkuVO {
  id: string
  productId: string
  spuCode?: string
  skuCode: string
  nameI18n: I18nTextMap
  unit: string
  moq: number
  referencePrice: string | number | null
  currency: string
  hsCode: string | null
  specs: Record<string, unknown>
  images: string[]
  currentVersionId: string | null
  currentVersionNo: number
  status: PimItemStatus
  aliases?: PimSkuCodeAliasVO[]
  matchedByAlias?: boolean
  matchedAliasCode?: string | null
  createTime: number
  updateTime?: number
}

/** 产品主档 SPU 视图对象（对应 pim_product） */
export interface PimProductVO {
  id: string
  spuCode: string
  categoryId: string | null
  categoryName?: string | null
  nameI18n: I18nTextMap
  summaryI18n: I18nTextMap
  descriptionI18n: I18nTextMap
  brandName: string | null
  coverImageKey: string | null
  status: PimItemStatus
  skus?: PimSkuVO[]
  skuCount?: number
  createTime: number
  updateTime?: number
}

export interface PimProductPageParam extends Partial<PageParam> {
  keyword?: string
  spuCode?: string
  categoryId?: string
  status?: PimItemStatus
}

export interface PimProductCreateData {
  spuCode: string
  categoryId?: string | null
  nameI18n: I18nTextMap
  summaryI18n?: I18nTextMap
  descriptionI18n?: I18nTextMap
  brandName?: string
  coverImageKey?: string
  status?: PimItemStatus
}

export interface PimProductUpdateData {
  spuCode?: string
  categoryId?: string | null
  nameI18n?: I18nTextMap
  summaryI18n?: I18nTextMap
  descriptionI18n?: I18nTextMap
  brandName?: string
  coverImageKey?: string
  status?: PimItemStatus
}

export interface PimSkuPageParam extends Partial<PageParam> {
  keyword?: string
  skuCode?: string
  productId?: string
  status?: PimItemStatus
}

export interface PimSkuCreateData {
  productId: string
  skuCode: string
  nameI18n: I18nTextMap
  unit: string
  moq?: number
  referencePrice?: string | number | null
  currency?: string
  hsCode?: string
  specs?: Record<string, unknown>
  images?: string[]
  status?: PimItemStatus
  changeNote?: string
}

export interface PimSkuUpdateData {
  nameI18n?: I18nTextMap
  unit?: string
  moq?: number
  referencePrice?: string | number | null
  currency?: string
  hsCode?: string
  specs?: Record<string, unknown>
  images?: string[]
  status?: PimItemStatus
  changeNote?: string
}

export interface PimSkuRenameCodeData {
  newSkuCode: string
  reason?: string
}

/** 格式化参考单价（保留 2~4 位小数，禁止科学计数） */
export function formatReferencePrice(
  price: string | number | null | undefined,
  currency = 'USD',
): string {
  if (price === null || price === undefined || price === '') {
    return '-'
  }
  const num = Number(price)
  if (Number.isNaN(num)) {
    return String(price)
  }
  return `${currency} ${num.toFixed(2)}`
}

/** 判断 SKU 是否允许加入新站点选品（停用态禁止） */
export function isSkuSelectableForSite(status: number): boolean {
  return status !== PIM_ITEM_STATUS.DISABLED
}

/** 分页查询产品主档 */
export async function getProductPageApi(
  params: PimProductPageParam,
): Promise<PageResult<PimProductVO>> {
  const { data } = await http.get<PageResult<PimProductVO>>('/pim/products', { params })
  return data
}

/** 查询产品详情（含下属 SKU 列表） */
export async function getProductDetailApi(id: string): Promise<PimProductVO> {
  const { data } = await http.get<PimProductVO>(`/pim/products/${id}`)
  return data!
}

/** 创建产品主档 */
export async function createProductApi(payload: PimProductCreateData): Promise<string> {
  const { data } = await http.post<string>('/pim/products', payload)
  return data!
}

/** 更新产品主档 */
export async function updateProductApi(
  id: string,
  payload: PimProductUpdateData,
): Promise<void> {
  await http.put<null>(`/pim/products/${id}`, payload)
}

/** 软删产品主档 */
export async function deleteProductApi(id: string): Promise<void> {
  await http.delete<null>(`/pim/products/${id}`)
}

/** 分页检索 SKU（支持现行编码与历史别名联合匹配） */
export async function getSkuPageApi(params: PimSkuPageParam): Promise<PageResult<PimSkuVO>> {
  const { data } = await http.get<PageResult<PimSkuVO>>('/pim/skus', { params })
  return data
}

/** 获取单条 SKU 详情 */
export async function getSkuDetailApi(id: string): Promise<PimSkuVO> {
  const { data } = await http.get<PimSkuVO>(`/pim/skus/${id}`)
  return data!
}

/** 创建 SKU（自动生成 v1 不可变快照） */
export async function createSkuApi(payload: PimSkuCreateData): Promise<string> {
  const { data } = await http.post<string>('/pim/skus', payload)
  return data!
}

/** 更新 SKU（关键规格变更自动生成新不可变版本快照） */
export async function updateSkuApi(id: string, payload: PimSkuUpdateData): Promise<void> {
  await http.put<null>(`/pim/skus/${id}`, payload)
}

/** SKU 改码（旧码自动沉淀为历史别名并生成新版本快照） */
export async function renameSkuCodeApi(
  id: string,
  payload: PimSkuRenameCodeData,
): Promise<void> {
  await http.post<null>(`/pim/skus/${id}/rename-code`, payload)
}

/** 上架/停用 SKU */
export async function updateSkuStatusApi(id: string, status: PimItemStatus): Promise<void> {
  await http.put<null>(`/pim/skus/${id}/status`, { status })
}

/** 查询 SKU 不可变版本历史列表 */
export async function getSkuVersionsApi(id: string): Promise<PimSkuVersionVO[]> {
  const { data } = await http.get<PimSkuVersionVO[]>(`/pim/skus/${id}/versions`)
  return data!
}

/** 按 versionId 还原不可变 SKU 快照详情 */
export async function getSkuVersionDetailApi(versionId: string): Promise<PimSkuVersionVO> {
  const { data } = await http.get<PimSkuVersionVO>(`/pim/skus/versions/${versionId}`)
  return data!
}
