/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 异步任务队列（Outbox）运维接口封装：状态概览 / 分页查询 / 详情 / 重放 / 单条取消 / 批量取消
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** Outbox 任务状态码（对齐 server/src/worker/entities/outbox-task.entity.ts） */
export const OUTBOX_TASK_STATUS = {
  PENDING: 0,
  PROCESSING: 1,
  SUCCEEDED: 2,
  FAILED: 3,
  UNKNOWN: 4,
  DEAD: 5,
  CANCELLED: 6,
} as const

export type OutboxTaskStatus = (typeof OUTBOX_TASK_STATUS)[keyof typeof OUTBOX_TASK_STATUS]

export interface OutboxStatusOption {
  value: OutboxTaskStatus
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
}

export const OUTBOX_STATUS_OPTIONS: readonly OutboxStatusOption[] = [
  { value: OUTBOX_TASK_STATUS.PENDING, label: '待执行', tagType: 'primary' },
  { value: OUTBOX_TASK_STATUS.PROCESSING, label: '执行中', tagType: 'warning' },
  { value: OUTBOX_TASK_STATUS.SUCCEEDED, label: '已完成', tagType: 'success' },
  { value: OUTBOX_TASK_STATUS.FAILED, label: '终态失败', tagType: 'danger' },
  { value: OUTBOX_TASK_STATUS.UNKNOWN, label: '结果未知', tagType: 'warning' },
  { value: OUTBOX_TASK_STATUS.DEAD, label: '死信队列', tagType: 'danger' },
  { value: OUTBOX_TASK_STATUS.CANCELLED, label: '已取消', tagType: 'info' },
]

const STATUS_META_MAP = new Map<number, OutboxStatusOption>(
  OUTBOX_STATUS_OPTIONS.map(item => [item.value, item]),
)

export function getOutboxStatusMeta(status: number | undefined): {
  label: string
  tagType: 'primary' | 'warning' | 'success' | 'danger' | 'info'
} {
  const matched = status !== undefined ? STATUS_META_MAP.get(status) : undefined
  if (matched) {
    return { label: matched.label, tagType: matched.tagType }
  }
  return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
}

/** 允许重放的状态：DEAD(5) / UNKNOWN(4) */
export function canReplayOutboxTask(status: number): boolean {
  return status === OUTBOX_TASK_STATUS.DEAD || status === OUTBOX_TASK_STATUS.UNKNOWN
}

/** 允许人工取消的状态：PENDING(0) / UNKNOWN(4) / DEAD(5) */
export function canCancelOutboxTask(status: number): boolean {
  return (
    status === OUTBOX_TASK_STATUS.PENDING
    || status === OUTBOX_TASK_STATUS.UNKNOWN
    || status === OUTBOX_TASK_STATUS.DEAD
  )
}

/** 各状态任务计数 */
export interface OutboxStatusCounts {
  pending: number
  processing: number
  unknown: number
  dead: number
  succeeded24h: number
  cancelled24h: number
}

/** Outbox 队列运行状态概览 */
export interface OutboxStatusVO {
  /** 是否已暂停对外投递（来自 worker.pauseOutbound / WORKER_PAUSE_OUTBOUND） */
  pauseOutbound: boolean
  counts: OutboxStatusCounts
  oldestPendingAt: number | null
  oldestExceptionAt: number | null
}

/** Outbox 列表行结构 */
export interface OutboxTaskVO {
  id: string
  taskType: string
  idempotencyKey: string
  connectionKey: string | null
  isOutbound: boolean
  status: OutboxTaskStatus
  attempts: number
  maxAttempts: number
  nextRunAt: number
  leaseOwner: string | null
  leaseUntil: number | null
  lastError: string | null
  resolvedAt: number | null
  createTime: number
  updateTime?: number
}

/** Outbox 任务详情结构 */
export interface OutboxTaskDetailVO extends OutboxTaskVO {
  payload: Record<string, unknown>
  result: Record<string, unknown> | null
}

/** Outbox 任务分页查询条件 */
export interface OutboxTaskPageParam extends Partial<PageParam> {
  status?: OutboxTaskStatus
  taskType?: string
  connectionKey?: string
  isOutbound?: boolean
  idempotencyKey?: string
}

/** 批量取消请求体 */
export interface OutboxBatchCancelData {
  ids?: string[]
  status?: OutboxTaskStatus
  taskType?: string
  connectionKey?: string
  isOutbound?: boolean
  createdBefore?: number
  reason: string
}

/** 获取队列运行状态与各状态积压统计 */
export async function getOutboxStatusApi(): Promise<OutboxStatusVO> {
  const { data } = await http.get<OutboxStatusVO>('/system/outbox/status')
  return data!
}

/** 分页查询异步任务 */
export async function getOutboxTaskPageApi(
  params: OutboxTaskPageParam,
): Promise<PageResult<OutboxTaskVO>> {
  const { data } = await http.get<PageResult<OutboxTaskVO>>('/system/outbox/tasks', { params })
  return data
}

/** 查询单条异步任务详情 */
export async function getOutboxTaskDetailApi(id: string): Promise<OutboxTaskDetailVO> {
  const { data } = await http.get<OutboxTaskDetailVO>(`/system/outbox/tasks/${id}`)
  return data!
}

/** 人工核查后重放 DEAD / UNKNOWN 任务 */
export async function replayOutboxTaskApi(id: string): Promise<void> {
  await http.post<null>(`/system/outbox/tasks/${id}/replay`)
}

/** 人工取消单条任务（强制携带取消原因） */
export async function cancelOutboxTaskApi(id: string, reason: string): Promise<void> {
  await http.post<null>(`/system/outbox/tasks/${id}/cancel`, { reason })
}

/** 批量取消历史任务（按 ID 列表或筛选条件，强制携带取消原因） */
export async function batchCancelOutboxTasksApi(
  payload: OutboxBatchCancelData,
): Promise<{ cancelledCount?: number } | void> {
  const { data } = await http.post<{ cancelledCount?: number } | null>(
    '/system/outbox/tasks/batch-cancel',
    payload,
  )
  return data ?? undefined
}
