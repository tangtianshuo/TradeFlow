/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工卡接口封装：分页、详情、增改删与授权重绑
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 员工卡视图对象（对应 ai_workers） */
export interface AiWorkerVO {
  id: string
  name: string
  roleDesc: string
  avatar: string | null
  ownerUserId: string
  ownerName: string | null
  username: string
  modelProviderId: string | null
  monthlyBudget: number | null
  status: boolean
  /** 代码执行能力开关（开启后 run_script 工具可见，脚本仍须逐次审批） */
  enableCodeExec: boolean
  enableTaskOrchestration: boolean
  createTime: number
  updateTime: number
}

/** AI 员工详情（附授权清单） */
export interface AiWorkerDetailVO extends AiWorkerVO {
  grantedCodes: string[]
}

export interface AiWorkerPageParam extends Partial<PageParam> {
  keyword?: string
  status?: boolean
}

export interface AiWorkerCreateData {
  name: string
  roleDesc?: string
  avatar?: string | null
  ownerUserId: string
  modelProviderId?: string | null
  monthlyBudget?: number | null
  enableCodeExec?: boolean
  enableTaskOrchestration?: boolean
  permissionCodes: string[]
}

export interface AiWorkerUpdateData {
  name: string
  roleDesc?: string
  avatar?: string | null
  modelProviderId?: string | null
  monthlyBudget?: number | null
  status: boolean
  enableCodeExec?: boolean
  enableTaskOrchestration?: boolean
}

/** 分页查询 AI 员工 */
export async function getAiWorkerPageApi(params: AiWorkerPageParam): Promise<PageResult<AiWorkerVO>> {
  const { data } = await http.get<PageResult<AiWorkerVO>>('/ai/workers', { params })
  return data
}

/** 查询 AI 员工详情（附授权清单） */
export async function getAiWorkerDetailApi(id: string): Promise<AiWorkerDetailVO> {
  const { data } = await http.get<AiWorkerDetailVO>(`/ai/workers/${id}`)
  return data!
}

/** 创建 AI 员工（联动建服务账号与专属角色） */
export async function createAiWorkerApi(payload: AiWorkerCreateData): Promise<string> {
  const { data } = await http.post<string>('/ai/workers', payload)
  return data!
}

/** 编辑 AI 员工 */
export async function updateAiWorkerApi(id: string, payload: AiWorkerUpdateData): Promise<void> {
  await http.put<null>(`/ai/workers/${id}`, payload)
}

/** 全量重绑授权（必须为主人权限的子集） */
export async function grantAiWorkerApi(id: string, permissionCodes: string[]): Promise<void> {
  await http.put<null>(`/ai/workers/${id}/grant`, { permissionCodes })
}

/** 软删 AI 员工 */
export async function deleteAiWorkerApi(id: string): Promise<void> {
  await http.delete<null>(`/ai/workers/${id}`)
}
