/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）产品 SPU、SKU、不可变版本快照、历史编码别名与动态规格辅助工具封装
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

/** 产品级有序双语技术参数项 */
export interface PimProductParameterItem {
  name: I18nTextMap
  value: I18nTextMap
  unit?: string
}

/** SKU 可视化变体规格行 */
export interface PimSkuSpecRow {
  labelEn: string
  labelZh: string
  value: string
  unit: string
}

/** 常用材质预设（支持下拉选择或自由输入） */
export const PIM_MATERIAL_PRESETS: readonly string[] = [
  '304 Stainless Steel',
  '316 Stainless Steel',
  'Cordura / TPU',
  'TPU / Polyester',
  'PVC / High-Tenacity Polyester',
  'ABS / Brass',
  'Silicone / PP',
  'Aramid / Nomex',
]

/** 常用应用场景预设（支持多选或自由输入创建） */
export const PIM_APPLICATION_PRESETS: readonly string[] = [
  'Wildland Firefighting',
  'Emergency Rescue',
  'Industrial PPE',
  'Water Rescue',
  'Outdoor & Camping',
  'Daily Commute',
  'Sports & Fitness',
  'Corporate Gift / OEM',
]

/** SPU 品类技术参数快捷模板（仅追加未填写的参数名，不覆盖已有值） */
export interface PimParameterTemplatePreset {
  key: string
  label: string
  items: readonly { nameEn: string; nameZh: string; unit: string; placeholder: string }[]
}

export const PIM_PARAMETER_TEMPLATES: readonly PimParameterTemplatePreset[] = [
  {
    key: 'firefighting',
    label: '消防与应急救援装备常用参数',
    items: [
      { nameEn: 'Capacity', nameZh: '水箱/容积', unit: 'L', placeholder: '如 18' },
      { nameEn: 'Spray Range', nameZh: '有效射程', unit: 'm', placeholder: '如 ≥12' },
      { nameEn: 'Hose Length', nameZh: '软管/水带长度', unit: 'm', placeholder: '如 1.5' },
      { nameEn: 'Working Pressure', nameZh: '工作压力', unit: 'MPa', placeholder: '如 0.8' },
      { nameEn: 'Weight', nameZh: '净重/空重', unit: 'kg', placeholder: '如 2.4' },
      { nameEn: 'Dimensions', nameZh: '外形尺寸', unit: 'mm', placeholder: '如 600 × 420 × 150' },
    ],
  },
  {
    key: 'drinkware',
    label: '保温杯与日用器皿常用参数',
    items: [
      { nameEn: 'Capacity', nameZh: '容量', unit: 'mL', placeholder: '如 450' },
      { nameEn: 'Thermal Insulation', nameZh: '保温效能', unit: '', placeholder: '如 ≥65°C (6h)' },
      { nameEn: 'Cold Retention', nameZh: '保冷效能', unit: '', placeholder: '如 ≤8°C (6h)' },
      { nameEn: 'Dimensions', nameZh: '杯身尺寸', unit: 'mm', placeholder: '如 Φ72 × 210' },
      { nameEn: 'Weight', nameZh: '单杯净重', unit: 'g', placeholder: '如 265' },
      { nameEn: 'Mouth Diameter', nameZh: '杯口口径', unit: 'mm', placeholder: '如 53' },
    ],
  },
]

/** SKU 变体规格常用属性预设 */
export const PIM_SKU_SPEC_PRESETS: readonly { labelEn: string; labelZh: string }[] = [
  { labelEn: 'Color', labelZh: '颜色' },
  { labelEn: 'Cap material', labelZh: '杯盖材质' },
  { labelEn: 'Capacity', labelZh: '容量' },
  { labelEn: 'Size', labelZh: '尺寸/尺码' },
  { labelEn: 'Length', labelZh: '长度' },
  { labelEn: 'Material', labelZh: '材质' },
  { labelEn: 'Package', labelZh: '包装规格' },
]

const SKU_LABEL_ZH_HINT_MAP = new Map<string, string>(
  PIM_SKU_SPEC_PRESETS.map(item => [item.labelEn.toLowerCase(), item.labelZh]),
)

/**
 * 将后端 SKU specs JSON 解析为可视化行列表，同时保留未纳入 _parameters 的扩展键值
 */
export function parseSkuSpecRows(specs: Record<string, unknown> | null | undefined): {
  rows: PimSkuSpecRow[]
  extraFields: Record<string, unknown>
} {
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) {
    return { rows: [], extraFields: {} }
  }

  const rawParams = specs._parameters
  if (Array.isArray(rawParams) && rawParams.length > 0) {
    const knownEnKeys = new Set<string>()
    const rows: PimSkuSpecRow[] = []
    for (const raw of rawParams) {
      if (!raw || typeof raw !== 'object')
        continue
      const item = raw as {
        labelI18n?: Record<string, string>
        value?: unknown
        unit?: unknown
      }
      const labelEn = (item.labelI18n?.en ?? '').trim()
      const labelZh = (
        item.labelI18n?.['zh-CN']
        ?? (labelEn ? (SKU_LABEL_ZH_HINT_MAP.get(labelEn.toLowerCase()) ?? '') : '')
      ).trim()
      const value = item.value === null || item.value === undefined ? '' : String(item.value).trim()
      const unit = typeof item.unit === 'string' ? item.unit.trim() : ''
      if (!labelEn && !labelZh && !value)
        continue
      if (labelEn)
        knownEnKeys.add(labelEn)
      rows.push({ labelEn, labelZh, value, unit })
    }

    const extraFields: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(specs)) {
      if (k === '_parameters' || knownEnKeys.has(k))
        continue
      extraFields[k] = v
    }
    return { rows, extraFields }
  }

  const rows: PimSkuSpecRow[] = []
  const extraFields: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(specs)) {
    if (k === '_parameters')
      continue
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      const labelEn = k.trim()
      rows.push({
        labelEn,
        labelZh: SKU_LABEL_ZH_HINT_MAP.get(labelEn.toLowerCase()) ?? '',
        value: String(v).trim(),
        unit: '',
      })
    }
    else if (v !== null && v !== undefined) {
      extraFields[k] = v
    }
  }
  return { rows, extraFields }
}

/**
 * 将可视化 SKU 变体规格行序列化为兼容独立站双语渲染与后台平铺检索的 specs 对象
 */
export function buildSkuSpecsPayload(
  rows: PimSkuSpecRow[],
  extraFields: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...extraFields }
  const parameterList: {
    labelI18n: Record<string, string>
    value: string
    unit: string
  }[] = []

  for (const row of rows) {
    const labelEn = row.labelEn.trim()
    const labelZh = row.labelZh.trim()
    const value = row.value.trim()
    const unit = row.unit.trim()
    if (!labelEn && !labelZh && !value)
      continue
    const effectiveEn = labelEn || labelZh
    const labelI18n: Record<string, string> = {}
    if (effectiveEn)
      labelI18n.en = effectiveEn
    if (labelZh)
      labelI18n['zh-CN'] = labelZh
    if (effectiveEn)
      out[effectiveEn] = value
    parameterList.push({
      labelI18n,
      value,
      unit,
    })
  }

  if (parameterList.length > 0) {
    out._parameters = parameterList
  }
  return out
}

/**
 * 将 SKU specs 格式化为适合运营阅读的单行摘要（如 "颜色: Green · 杯盖材质: Silicone"）
 */
export function formatSkuSpecsSummary(
  specs: Record<string, unknown> | null | undefined,
  preferLocale: 'zh-CN' | 'en' = 'zh-CN',
): string {
  const { rows } = parseSkuSpecRows(specs)
  if (rows.length === 0)
    return '-'
  return rows
    .map((row) => {
      const label = preferLocale === 'zh-CN'
        ? (row.labelZh || row.labelEn)
        : (row.labelEn || row.labelZh)
      const valWithUnit = row.unit ? `${row.value} ${row.unit}`.trim() : row.value
      return `${label}: ${valWithUnit || '-'}`
    })
    .join(' · ')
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
  model?: string | null
  manufacturerModel?: string | null
  material?: string | null
  featuresI18n?: I18nTextMap[]
  applications?: string[]
  parameters?: PimProductParameterItem[]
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
  brandName?: string | null
  model?: string | null
  manufacturerModel?: string | null
  material?: string | null
  featuresI18n?: I18nTextMap[]
  applications?: string[]
  parameters?: PimProductParameterItem[]
  coverImageKey?: string | null
  status?: PimItemStatus
}

export interface PimProductUpdateData {
  spuCode?: string
  categoryId?: string | null
  nameI18n?: I18nTextMap
  summaryI18n?: I18nTextMap
  descriptionI18n?: I18nTextMap
  brandName?: string | null
  model?: string | null
  manufacturerModel?: string | null
  material?: string | null
  featuresI18n?: I18nTextMap[]
  applications?: string[]
  parameters?: PimProductParameterItem[]
  coverImageKey?: string | null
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
