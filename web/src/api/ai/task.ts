/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务接口封装：派单、分页、详情（事件流回放）与撤单；附状态与事件类型的展示元数据
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 任务状态（0=草稿，1=规划中，2=执行中，3=待审批，4=已完成，5=已失败，6=已取消） */
export const AI_TASK_STATUS = {
  DRAFT: 0,
  PLANNING: 1,
  RUNNING: 2,
  AWAITING_APPROVAL: 3,
  COMPLETED: 4,
  FAILED: 5,
  CANCELLED: 6,
} as const

export interface AiTaskStatusOption {
  value: number
  label: string
  tagType: 'info' | 'primary' | 'warning' | 'success' | 'danger'
}

export const AI_TASK_STATUS_OPTIONS: readonly AiTaskStatusOption[] = [
  { value: AI_TASK_STATUS.DRAFT, label: '草稿', tagType: 'info' },
  { value: AI_TASK_STATUS.PLANNING, label: '规划中', tagType: 'primary' },
  { value: AI_TASK_STATUS.RUNNING, label: '执行中', tagType: 'primary' },
  { value: AI_TASK_STATUS.AWAITING_APPROVAL, label: '待审批', tagType: 'warning' },
  { value: AI_TASK_STATUS.COMPLETED, label: '已完成', tagType: 'success' },
  { value: AI_TASK_STATUS.FAILED, label: '已失败', tagType: 'danger' },
  { value: AI_TASK_STATUS.CANCELLED, label: '已取消', tagType: 'info' },
]

const STATUS_META_MAP = new Map(AI_TASK_STATUS_OPTIONS.map(item => [item.value, item]))

/** 状态展示元数据（label + tag 颜色），未知值兜底灰色 */
export function getAiTaskStatusMeta(status: number | undefined): { label: string, tagType: AiTaskStatusOption['tagType'] } {
  const matched = status !== undefined ? STATUS_META_MAP.get(status) : undefined
  if (matched)
    return { label: matched.label, tagType: matched.tagType }
  return { label: status === undefined ? '-' : `未知(${status})`, tagType: 'info' }
}

/** 任务会话事件类型（0=文本，1=工具调用，2=工具结果，3=审批，4=错误，5=系统） */
export const AI_TASK_EVENT_TYPE = {
  TEXT: 0,
  TOOL_CALL: 1,
  TOOL_RESULT: 2,
  APPROVAL: 3,
  ERROR: 4,
  SYSTEM: 5,
} as const

export const AI_TASK_EVENT_TYPE_LABELS: Record<number, string> = {
  [AI_TASK_EVENT_TYPE.TEXT]: 'AI 输出',
  [AI_TASK_EVENT_TYPE.TOOL_CALL]: '工具调用',
  [AI_TASK_EVENT_TYPE.TOOL_RESULT]: '工具结果',
  [AI_TASK_EVENT_TYPE.APPROVAL]: '审批',
  [AI_TASK_EVENT_TYPE.ERROR]: '错误',
  [AI_TASK_EVENT_TYPE.SYSTEM]: '系统',
}

/** 任务触发源（0=手动，1=定时，2=事件） */
export const AI_TASK_TRIGGER_LABELS: Record<number, string> = {
  0: '手动',
  1: '定时',
  2: '事件',
}

/** 任务会话事件（回放数据源） */
export interface AiTaskEventVO {
  id: string
  seq: number
  eventType: number
  payload: Record<string, unknown>
  createTime: number
}

/** 任务审批单 */
export interface AiTaskApprovalVO {
  id: string
  actionSnapshot: Record<string, unknown>
  screenshotRef: string | null
  status: number
  approverId: string | null
  decidedAt: number | null
  comment: string | null
  createTime: number
}

/** AI 任务视图对象 */
export interface AiTaskVO {
  id: string
  workerId: string
  workerName: string
  title: string
  goal: string
  status: number
  triggerType: number
  bizRef: string | null
  requireApproval: boolean
  /** 长程编排：是否分解为子任务树执行（阶段二·子阶段 C） */
  orchestration: boolean
  parentTaskId: string | null
  planOrder: number | null
  resultSummary: string | null
  tokenInput: number
  tokenOutput: number
  stepCount: number
  finishedAt: number | null
  lastError: string | null
  createTime: number
  updateTime: number
}

/** 编排子任务摘要（父任务详情附带） */
export interface AiTaskChildVO {
  id: string
  title: string
  planOrder: number
  status: number
  resultSummary: string | null
}

/** 任务详情（附事件流、审批单与编排子任务树） */
export interface AiTaskDetailVO extends AiTaskVO {
  events: AiTaskEventVO[]
  approvals: AiTaskApprovalVO[]
  children: AiTaskChildVO[]
}

export interface AiTaskPageParam extends Partial<PageParam> {
  workerId?: string
  status?: number
  triggerType?: number
  keyword?: string
}

export interface AiTaskCreateData {
  workerId: string
  title: string
  goal: string
  requireApproval?: boolean
  bizRef?: string | null
}

/** 分页查询 AI 任务 */
export async function getAiTaskPageApi(params: AiTaskPageParam): Promise<PageResult<AiTaskVO>> {
  const { data } = await http.get<PageResult<AiTaskVO>>('/ai/tasks', { params })
  return data
}

/** 任务详情（事件流回放 + 审批单） */
export async function getAiTaskDetailApi(id: string): Promise<AiTaskDetailVO> {
  const { data } = await http.get<AiTaskDetailVO>(`/ai/tasks/${id}`)
  return data!
}

/** 派单 */
export async function createAiTaskApi(payload: AiTaskCreateData): Promise<string> {
  const { data } = await http.post<string>('/ai/tasks', payload)
  return data!
}

/** 撤单（仅草稿与待审批状态） */
export async function cancelAiTaskApi(id: string): Promise<void> {
  await http.post<null>(`/ai/tasks/${id}/cancel`)
}
