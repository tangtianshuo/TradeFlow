/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 审批单接口封装：分页检索与决议（批准 / 拒绝）
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 审批单视图对象 */
export interface AiApprovalVO {
  id: string
  taskId: string
  taskTitle: string
  workerId: string
  workerName: string
  actionSnapshot: Record<string, unknown>
  screenshotRef: string | null
  status: number
  approverId: string | null
  decidedAt: number | null
  comment: string | null
  createTime: number
}

export interface AiApprovalPageParam extends Partial<PageParam> {
  status?: number
  workerId?: string
}

export interface AiApprovalHandleData {
  action: 'approve' | 'reject'
  comment?: string
}

/** 分页查询审批单（默认查待审） */
export async function getAiApprovalPageApi(params: AiApprovalPageParam): Promise<PageResult<AiApprovalVO>> {
  const { data } = await http.get<PageResult<AiApprovalVO>>('/ai/approvals', { params })
  return data
}

/** 决议审批（批准 = 任务完成采纳产出；拒绝 = 任务取消） */
export async function handleAiApprovalApi(id: string, payload: AiApprovalHandleData): Promise<void> {
  await http.post<null>(`/ai/approvals/${id}/handle`, payload)
}
