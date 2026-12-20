/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话接口封装：单聊创建、会话分页、消息分页与发送、流通道票据
 */
import type { PageParam, PageResult } from '@/api/http'
import { http } from '@/api/http'

/** AI 会话视图对象 */
export interface AiConversationVO {
  id: string
  type: number
  title: string
  ownerUserId: string
  lastMessageAt: number | null
  createTime: number
  workerId: string | null
  workerName: string | null
  workerRoleDesc: string | null
  workerStatus: boolean | null
}

/** AI 会话消息视图对象 */
export interface AiChatMessageVO {
  id: string
  seq: number
  /** 0=user 1=worker 2=router 3=system */
  senderType: number
  senderId: string | null
  /** 0=text 1=task_card 2=approval 3=notice */
  contentType: number
  content: Record<string, unknown>
  taskRef: string | null
  createTime: number
}

/** 创建单聊会话（同一员工幂等复用） */
export async function createAiConversationApi(workerId: string): Promise<AiConversationVO> {
  const { data } = await http.post<AiConversationVO>('/ai/conversations', { workerId })
  return data!
}

/** 创建群聊会话（至少两名员工） */
export async function createAiGroupConversationApi(title: string, workerIds: string[]): Promise<AiConversationVO> {
  const { data } = await http.post<AiConversationVO>('/ai/conversations/group', { title, workerIds })
  return data!
}

/** 我的会话分页 */
export async function getAiConversationPageApi(params: Partial<PageParam> & { keyword?: string }): Promise<PageResult<AiConversationVO>> {
  const { data } = await http.get<PageResult<AiConversationVO>>('/ai/conversations', { params })
  return data
}

/** 会话消息分页（seq 倒序取最近页，前端倒序渲染） */
export async function getAiChatMessagesApi(conversationId: string, params: Partial<PageParam>): Promise<PageResult<AiChatMessageVO>> {
  const { data } = await http.get<PageResult<AiChatMessageVO>>(`/ai/conversations/${conversationId}/messages`, { params })
  return data
}

/** 发送消息（同步等待员工回复） */
export async function sendAiChatMessageApi(conversationId: string, content: string, clientMessageId: string): Promise<{ userMessage: AiChatMessageVO, reply: AiChatMessageVO | null }> {
  const { data } = await http.post<{ userMessage: AiChatMessageVO, reply: AiChatMessageVO | null }>(`/ai/conversations/${conversationId}/messages`, { content, clientMessageId }, { timeout: 130_000, handleNetworkError: true })
  return data!
}

/** 签发一次性流通道票据（60s 有效） */
export async function issueAiStreamTicketApi(): Promise<string> {
  const { data } = await http.post<{ ticket: string }>('/ai/stream/ticket')
  return data!.ticket
}
