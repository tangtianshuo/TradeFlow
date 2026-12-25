/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（PIM）通用表格预检导入与单图异步转存重试接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** 导入批次状态：0=预检中，1=预检完成，2=导入中，3=已完成，4=部分成功，5=失败 */
export const PIM_IMPORT_BATCH_STATUS = {
  PRECHECKING: 0,
  PRECHECKED: 1,
  IMPORTING: 2,
  COMPLETED: 3,
  PARTIAL: 4,
  FAILED: 5,
} as const

export type PimImportBatchStatus =
  (typeof PIM_IMPORT_BATCH_STATUS)[keyof typeof PIM_IMPORT_BATCH_STATUS]

export function getImportBatchStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  switch (status) {
    case PIM_IMPORT_BATCH_STATUS.PRECHECKING:
      return { label: '预检中', tagType: 'primary' }
    case PIM_IMPORT_BATCH_STATUS.PRECHECKED:
      return { label: '预检完成', tagType: 'primary' }
    case PIM_IMPORT_BATCH_STATUS.IMPORTING:
      return { label: '导入中', tagType: 'warning' }
    case PIM_IMPORT_BATCH_STATUS.COMPLETED:
      return { label: '已完成', tagType: 'success' }
    case PIM_IMPORT_BATCH_STATUS.PARTIAL:
      return { label: '部分成功', tagType: 'warning' }
    case PIM_IMPORT_BATCH_STATUS.FAILED:
      return { label: '失败', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 预检行动作：1=CREATE，2=UPDATE，3=SKIP，4=ERROR */
export const PIM_IMPORT_ROW_ACTION = {
  CREATE: 1,
  UPDATE: 2,
  SKIP: 3,
  ERROR: 4,
} as const

export type PimImportRowAction =
  (typeof PIM_IMPORT_ROW_ACTION)[keyof typeof PIM_IMPORT_ROW_ACTION]

export function getImportRowActionMeta(action: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  switch (action) {
    case PIM_IMPORT_ROW_ACTION.CREATE:
      return { label: '新增 CREATE', tagType: 'success' }
    case PIM_IMPORT_ROW_ACTION.UPDATE:
      return { label: '更新 UPDATE', tagType: 'primary' }
    case PIM_IMPORT_ROW_ACTION.SKIP:
      return { label: '跳过 SKIP', tagType: 'info' }
    case PIM_IMPORT_ROW_ACTION.ERROR:
      return { label: '异常 ERROR', tagType: 'danger' }
    default:
      return { label: action === undefined ? '-' : `未知(${action})`, tagType: 'info' }
  }
}

/** 图片转存任务状态：0=待处理，1=处理中，2=成功，3=失败 */
export const PIM_MEDIA_TASK_STATUS = {
  PENDING: 0,
  PROCESSING: 1,
  SUCCEEDED: 2,
  FAILED: 3,
} as const

export type PimMediaTaskStatus =
  (typeof PIM_MEDIA_TASK_STATUS)[keyof typeof PIM_MEDIA_TASK_STATUS]

export interface PimMediaStatusOption {
  value: PimMediaTaskStatus
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const PIM_MEDIA_STATUS_OPTIONS: readonly PimMediaStatusOption[] = [
  { value: PIM_MEDIA_TASK_STATUS.PENDING, label: '待处理', tagType: 'primary' },
  { value: PIM_MEDIA_TASK_STATUS.PROCESSING, label: '处理中', tagType: 'warning' },
  { value: PIM_MEDIA_TASK_STATUS.SUCCEEDED, label: '已完成', tagType: 'success' },
  { value: PIM_MEDIA_TASK_STATUS.FAILED, label: '失败', tagType: 'danger' },
]

export function getMediaTaskStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  const matched = PIM_MEDIA_STATUS_OPTIONS.find(item => item.value === status)
  if (matched) {
    return { label: matched.label, tagType: matched.tagType }
  }
  return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
}

/** 仅失败状态允许人工重试 */
export function canRetryMediaTask(status: number): boolean {
  return status === PIM_MEDIA_TASK_STATUS.FAILED
}

/** 导入标准目标字段定义 */
export interface PimImportStandardField {
  key: string
  label: string
  required: boolean
  aliases: string[]
}

export const PIM_IMPORT_STANDARD_FIELDS: readonly PimImportStandardField[] = [
  {
    key: 'skuCode',
    label: 'SKU 编码',
    required: true,
    aliases: ['sku_code', 'skucode', 'sku', 'sku编码', '产品编码', '货号'],
  },
  {
    key: 'spuCode',
    label: 'SPU 编码（可选）',
    required: false,
    aliases: ['spu_code', 'spucode', 'spu', 'spu编码', '款号'],
  },
  {
    key: 'nameEn',
    label: '英文名称',
    required: false,
    aliases: ['name_en', 'nameen', 'english name', 'title_en', '英文名称', '英文名'],
  },
  {
    key: 'nameZh',
    label: '中文名称',
    required: false,
    aliases: ['name_zh', 'namezh', 'name', '产品名称', '商品名称', '中文名称', '中文名'],
  },
  {
    key: 'categoryPath',
    label: '类目路径 / 编码',
    required: false,
    aliases: ['category', 'category_path', 'category_code', '类目', '分类', '类目路径'],
  },
  {
    key: 'unit',
    label: '计量单位',
    required: false,
    aliases: ['unit', 'uom', '单位', '计量单位'],
  },
  {
    key: 'referencePrice',
    label: '参考单价',
    required: false,
    aliases: ['reference_price', 'price', 'fob_price', '单价', '参考价', '参考单价'],
  },
  {
    key: 'currency',
    label: '币种',
    required: false,
    aliases: ['currency', '币种'],
  },
  {
    key: 'moq',
    label: '最小起订量 MOQ',
    required: false,
    aliases: ['moq', '最小起订量', '起订量'],
  },
  {
    key: 'hsCode',
    label: '海关编码 HS Code',
    required: false,
    aliases: ['hs_code', 'hscode', '海关编码'],
  },
  {
    key: 'brandName',
    label: '品牌名称',
    required: false,
    aliases: ['brand_name', 'brandname', 'brand', '品牌', '品牌名称'],
  },
  {
    key: 'specs',
    label: '规格参数（JSON/文本）',
    required: false,
    aliases: ['specs', 'spec', 'specifications', '规格', '规格参数'],
  },
  {
    key: 'imageUrls',
    label: '远程图片 URL（逗号分隔）',
    required: false,
    aliases: ['image_urls', 'images', 'image', '图片', '图片链接', '主图'],
  },
]

/** 根据表格原始表头自动推导标准字段映射（不区分大小写与空格） */
export function buildAutoColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {}
  const normalizedHeaders = headers.map(header => ({
    raw: header,
    norm: header.trim().toLowerCase().replace(/[\s-]+/g, '_'),
  }))
  for (const field of PIM_IMPORT_STANDARD_FIELDS) {
    const matched = normalizedHeaders.find(item =>
      item.norm === field.key.toLowerCase()
      || field.aliases.some(alias => alias.toLowerCase().replace(/[\s-]+/g, '_') === item.norm),
    )
    if (matched) {
      mapping[field.key] = matched.raw
    }
  }
  return mapping
}

/** 校验导入批次是否可执行提交 */
export function canCommitImportBatch(
  batch: Pick<PimImportBatchVO, 'status' | 'errorCount' | 'createCount' | 'updateCount'> | null,
  skipErrors: boolean,
): boolean {
  if (!batch) {
    return false
  }
  if (batch.status !== PIM_IMPORT_BATCH_STATUS.PRECHECKED) {
    return false
  }
  if (batch.errorCount > 0 && !skipErrors) {
    return false
  }
  return batch.createCount + batch.updateCount > 0
}

export interface PimImportParseResult {
  fileName: string
  headers: string[]
  previewRows: Record<string, string>[]
  totalRows: number
}

export type PimImportParseHeadersResult = PimImportParseResult

export interface PimImportBatchVO {
  id: string
  sourceFileName: string
  sourceFileKey: string
  columnMapping: Record<string, string>
  status: PimImportBatchStatus
  totalRows: number
  createCount: number
  updateCount: number
  skipCount: number
  errorCount: number
  executedAt: number | null
  createTime: number
}

export interface PimImportRowVO {
  id: string
  batchId: string
  rowNo: number
  skuCode: string | null
  matchedSkuId: string | null
  matchedByAlias: boolean
  aliasHint?: string | null
  action: PimImportRowAction
  rawData: Record<string, unknown>
  normalizedData: Record<string, unknown> | null
  errorMessages: string[]
  resultStatus: number
}

export interface PimImportRowPageParam extends Partial<PageParam> {
  action?: PimImportRowAction
  resultStatus?: number
  keyword?: string
}

export interface PimImportCommitData {
  skipErrors?: boolean
}

export interface PimImportCommitResult {
  batch: PimImportBatchVO
  appliedCount: number
  mediaTaskCount: number
}

export interface PimMediaTaskVO {
  id: string
  batchId: string | null
  skuId: string
  skuCode?: string
  sourceUrl: string
  targetStorageKey: string | null
  status: PimMediaTaskStatus
  retryCount: number
  lastError: string | null
  outboxTaskId: string | null
  createTime: number
  updateTime?: number
}

export interface PimMediaTaskPageParam extends Partial<PageParam> {
  status?: PimMediaTaskStatus
  batchId?: string
  skuId?: string
}

/** 上传 CSV/XLSX 提取表头与样本预览 */
export async function parseImportHeadersApi(file: File): Promise<PimImportParseResult> {
  const formData = new FormData()
  formData.append('file', file)
  const { data } = await http.post<PimImportParseResult>(
    '/pim/imports/parse-headers',
    formData,
  )
  return data!
}

/** 提交文件与列映射执行预检 */
export async function precheckImportApi(
  file: File,
  columnMapping: Record<string, string>,
): Promise<PimImportBatchVO> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('columnMapping', JSON.stringify(columnMapping))
  const { data } = await http.post<PimImportBatchVO>('/pim/imports/precheck', formData)
  return data!
}

/** 查看导入批次详情 */
export async function getImportBatchApi(batchId: string): Promise<PimImportBatchVO> {
  const { data } = await http.get<PimImportBatchVO>(`/pim/imports/${batchId}`)
  return data!
}

/** 分页查询预检行明细 */
export async function getImportRowsApi(
  batchId: string,
  params: PimImportRowPageParam,
): Promise<PageResult<PimImportRowVO>> {
  const { data } = await http.get<PageResult<PimImportRowVO>>(
    `/pim/imports/${batchId}/rows`,
    { params },
  )
  return data
}

/** 确认执行增量导入 */
export async function commitImportApi(
  batchId: string,
  payload: PimImportCommitData = {},
): Promise<PimImportCommitResult> {
  const { data } = await http.post<PimImportCommitResult>(
    `/pim/imports/${batchId}/commit`,
    payload,
  )
  return data!
}

/** 分页查看图片转存队列 */
export async function getMediaTaskPageApi(
  params: PimMediaTaskPageParam,
): Promise<PageResult<PimMediaTaskVO>> {
  const { data } = await http.get<PageResult<PimMediaTaskVO>>('/pim/media-tasks', { params })
  return data
}

/** 单条重试失败图片任务 */
export async function retryMediaTaskApi(id: string): Promise<void> {
  await http.post<null>(`/pim/media-tasks/${id}/retry`)
}

/** 批量重试失败图片任务 */
export async function batchRetryMediaTasksApi(ids: string[]): Promise<void> {
  await http.post<null>('/pim/media-tasks/batch-retry', { ids })
}
