/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 凭据保管库接口封装：分页（仅元数据）、录入与更新（明文只进不回）、删除
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 凭据视图对象（不含任何密文与明文） */
export interface AiCredentialVO {
  id: string
  workerId: string
  platform: string
  keyVersion: number
  createTime: number
  updateTime: number
}

export interface AiCredentialPageParam extends Partial<PageParam> {
  workerId?: string
}

export interface AiCredentialCreateData {
  workerId: string
  platform: string
  payload: Record<string, unknown>
}

/** 分页查询凭据（仅元数据） */
export async function getAiCredentialPageApi(params: AiCredentialPageParam): Promise<PageResult<AiCredentialVO>> {
  const { data } = await http.get<PageResult<AiCredentialVO>>('/ai/credentials', { params })
  return data
}

/** 录入凭据（加密落库，永不回显） */
export async function createAiCredentialApi(payload: AiCredentialCreateData): Promise<string> {
  const { data } = await http.post<string>('/ai/credentials', payload)
  return data!
}

/** 更新凭据载荷（全量覆盖重加密） */
export async function updateAiCredentialApi(id: string, payload: Record<string, unknown>): Promise<void> {
  await http.put<null>(`/ai/credentials/${id}`, { payload })
}

/** 删除凭据 */
export async function deleteAiCredentialApi(id: string): Promise<void> {
  await http.delete<null>(`/ai/credentials/${id}`)
}
