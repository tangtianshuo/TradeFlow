/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（Growth）Google Search Console 站点授权、页面聚合指标与 SEO 优化待办接口封装
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** GSC 同步状态：0=待同步，1=正常，2=授权/同步异常 */
export const GROWTH_GSC_SYNC_STATUS = {
  PENDING: 0,
  NORMAL: 1,
  ERROR: 2,
} as const

export function getGscSyncStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  switch (status) {
    case GROWTH_GSC_SYNC_STATUS.PENDING:
      return { label: '待同步', tagType: 'info' }
    case GROWTH_GSC_SYNC_STATUS.NORMAL:
      return { label: '同步正常', tagType: 'success' }
    case GROWTH_GSC_SYNC_STATUS.ERROR:
      return { label: '授权/同步异常', tagType: 'danger' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** SEO 待办问题类型：1=高展现低CTR，2=排名下滑，3=索引异常 */
export const GROWTH_SEO_TODO_ISSUE_TYPE = {
  HIGH_IMP_LOW_CTR: 1,
  RANK_DROP: 2,
  INDEX_ERROR: 3,
} as const

export const GROWTH_SEO_TODO_ISSUE_OPTIONS: readonly { value: number; label: string }[] = [
  { value: GROWTH_SEO_TODO_ISSUE_TYPE.HIGH_IMP_LOW_CTR, label: '高展现低 CTR' },
  { value: GROWTH_SEO_TODO_ISSUE_TYPE.RANK_DROP, label: '排名明显下滑' },
  { value: GROWTH_SEO_TODO_ISSUE_TYPE.INDEX_ERROR, label: '索引覆盖异常' },
]

export function getSeoTodoIssueMeta(issueType: number | undefined): {
  label: string
  tagType: 'warning' | 'danger' | 'info'
} {
  switch (issueType) {
    case GROWTH_SEO_TODO_ISSUE_TYPE.HIGH_IMP_LOW_CTR:
      return { label: '高展现低 CTR', tagType: 'warning' }
    case GROWTH_SEO_TODO_ISSUE_TYPE.RANK_DROP:
      return { label: '排名下滑', tagType: 'warning' }
    case GROWTH_SEO_TODO_ISSUE_TYPE.INDEX_ERROR:
      return { label: '索引异常', tagType: 'danger' }
    default:
      return { label: issueType === undefined ? '-' : `未知(${issueType})`, tagType: 'info' }
  }
}

/** SEO 待办优先级：1=高，2=中，3=低 */
export const GROWTH_SEO_TODO_SEVERITY = {
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
} as const

export function getSeoTodoSeverityMeta(severity: number | undefined): {
  label: string
  tagType: 'danger' | 'warning' | 'info'
} {
  switch (severity) {
    case GROWTH_SEO_TODO_SEVERITY.HIGH:
      return { label: '高优', tagType: 'danger' }
    case GROWTH_SEO_TODO_SEVERITY.MEDIUM:
      return { label: '中优', tagType: 'warning' }
    case GROWTH_SEO_TODO_SEVERITY.LOW:
      return { label: '低优', tagType: 'info' }
    default:
      return { label: severity === undefined ? '-' : `未知(${severity})`, tagType: 'info' }
  }
}

/** SEO 待办状态：0=待处理，1=处理中，2=已完成，3=已忽略 */
export const GROWTH_SEO_TODO_STATUS = {
  OPEN: 0,
  IN_PROGRESS: 1,
  RESOLVED: 2,
  IGNORED: 3,
} as const

export type GrowthSeoTodoStatus =
  (typeof GROWTH_SEO_TODO_STATUS)[keyof typeof GROWTH_SEO_TODO_STATUS]

export const GROWTH_SEO_TODO_STATUS_OPTIONS: readonly {
  value: GrowthSeoTodoStatus
  label: string
}[] = [
  { value: GROWTH_SEO_TODO_STATUS.OPEN, label: '待处理' },
  { value: GROWTH_SEO_TODO_STATUS.IN_PROGRESS, label: '处理中' },
  { value: GROWTH_SEO_TODO_STATUS.RESOLVED, label: '已完成' },
  { value: GROWTH_SEO_TODO_STATUS.IGNORED, label: '已忽略' },
]

export function getSeoTodoStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'info'
} {
  switch (status) {
    case GROWTH_SEO_TODO_STATUS.OPEN:
      return { label: '待处理', tagType: 'primary' }
    case GROWTH_SEO_TODO_STATUS.IN_PROGRESS:
      return { label: '处理中', tagType: 'warning' }
    case GROWTH_SEO_TODO_STATUS.RESOLVED:
      return { label: '已完成', tagType: 'success' }
    case GROWTH_SEO_TODO_STATUS.IGNORED:
      return { label: '已忽略', tagType: 'info' }
    default:
      return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
  }
}

/** 格式化 CTR 小数为百分比 */
export function formatCtrPercent(ctr: string | number | null | undefined): string {
  if (ctr === null || ctr === undefined || ctr === '') {
    return '-'
  }
  const num = Number(ctr)
  if (Number.isNaN(num)) {
    return String(ctr)
  }
  return `${(num * 100).toFixed(2)}%`
}

export interface GrowthGscConnectionVO {
  id: string
  siteId: string
  siteName?: string
  propertyUri: string
  /** 1=OAuth Refresh Token，2=Service Account JSON */
  authType: number
  syncStatus: number
  lastSyncedAt: number | null
  lastSyncDate: string | null
  lastError: string | null
  isEnabled: boolean
  createTime: number
}

export interface GrowthGscConnectionUpdateData {
  propertyUri: string
  authType: number
  credentials?: string
  isEnabled?: boolean
}

export interface GrowthGscPageMetricVO {
  id: string
  siteId: string
  connectionId: string
  metricDate: string
  pageUrl: string
  impressions: number
  clicks: number
  ctr: string | number
  avgPosition: string | number
  indexStatus: string | null
}

export interface GrowthGscMetricPageParam extends Partial<PageParam> {
  siteId?: string
  startDate?: string
  endDate?: string
  pageUrl?: string
}

export interface GrowthSeoTodoVO {
  id: string
  siteId: string
  siteName?: string
  connectionId: string
  pageUrl: string
  issueType: number
  severity: number
  summary: string
  metricsSnapshot: Record<string, unknown>
  assigneeId: string | null
  status: GrowthSeoTodoStatus
  resolvedAt: number | null
  createTime: number
}

export interface GrowthSeoTodoPageParam extends Partial<PageParam> {
  siteId?: string
  issueType?: number
  severity?: number
  status?: GrowthSeoTodoStatus
}

export interface GrowthSeoTodoUpdateData {
  status?: GrowthSeoTodoStatus
  assigneeId?: string | null
}

/** 查询站点 GSC 授权连接列表 */
export async function getGscConnectionsApi(
  params?: { siteId?: string },
): Promise<GrowthGscConnectionVO[]> {
  const { data } = await http.get<GrowthGscConnectionVO[]>('/growth/gsc/connections', { params })
  return data!
}

/** 配置或更新指定站点 GSC 授权连接 */
export async function saveGscConnectionApi(
  siteId: string,
  payload: GrowthGscConnectionUpdateData,
): Promise<void> {
  await http.put<null>(`/growth/gsc/connections/${siteId}`, payload)
}

/** 手动触发站点 GSC 页面聚合同步任务 */
export async function syncGscConnectionApi(siteId: string): Promise<void> {
  await http.post<null>(`/growth/gsc/connections/${siteId}/sync`)
}

/** 分页查询 GSC 页面聚合指标 */
export async function getGscMetricsApi(
  params: GrowthGscMetricPageParam,
): Promise<PageResult<GrowthGscPageMetricVO>> {
  const { data } = await http.get<PageResult<GrowthGscPageMetricVO>>(
    '/growth/gsc/metrics',
    { params },
  )
  return data
}

/** 分页查询 SEO 优化待办 */
export async function getSeoTodoPageApi(
  params: GrowthSeoTodoPageParam,
): Promise<PageResult<GrowthSeoTodoVO>> {
  const { data } = await http.get<PageResult<GrowthSeoTodoVO>>('/growth/seo-todos', { params })
  return data
}

/** 更新 SEO 优化待办状态或分派人 */
export async function updateSeoTodoApi(
  id: string,
  payload: GrowthSeoTodoUpdateData,
): Promise<void> {
  await http.put<null>(`/growth/seo-todos/${id}`, payload)
}
