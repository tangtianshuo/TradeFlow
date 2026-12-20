/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 技能接口封装：分页/详情/创建/更新/删除、员工装载分配、生成器起草
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 技能视图对象 */
export interface AiSkillVO {
  id: string
  name: string
  title: string
  description: string
  instructions: string
  version: number
  /** builtin / generated / imported */
  source: string
  status: boolean
  createTime: number
}

/** 技能草稿（生成器产出） */
export interface AiSkillDraft {
  name: string
  title: string
  description: string
  instructions: string
}

export async function getAiSkillPageApi(params: Partial<PageParam> & { keyword?: string }): Promise<PageResult<AiSkillVO>> {
  const { data } = await http.get<PageResult<AiSkillVO>>('/ai/skills', { params })
  return data
}

export async function createAiSkillApi(payload: { name: string, title: string, description?: string, instructions: string, source?: string }): Promise<string> {
  const { data } = await http.post<string>('/ai/skills', payload)
  return data!
}

export async function updateAiSkillApi(id: string, payload: { title?: string, description?: string, instructions?: string, status?: boolean }): Promise<void> {
  await http.put<null>(`/ai/skills/${id}`, payload)
}

export async function deleteAiSkillApi(id: string): Promise<void> {
  await http.delete<null>(`/ai/skills/${id}`)
}

export async function assignAiSkillApi(workerId: string, skillIds: string[]): Promise<void> {
  await http.put<null>('/ai/skills/assign', { workerId, skillIds })
}

export async function generateAiSkillApi(requirement: string): Promise<AiSkillDraft> {
  const { data } = await http.post<AiSkillDraft>('/ai/skills/generate', { requirement })
  return data!
}
