/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话接口封装：单聊/群聊创建、会话分页、消息分页、同步/SSE 流式发送、多模态附件解析、会话内一键派单与流通道票据
 */
import type { ApiResponse, PageParam, PageResult } from '@/api/http'
import { ApiError, http } from '@/api/http'
import { resolveSignPath, serializeBody, signRequest } from '@/api/signature'
import { removeToken } from '@/utils/auth'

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

/** 多模态附件分类 */
export type AiAttachmentKind = 'spreadsheet' | 'pdf' | 'document' | 'image'

/** 多模态附件上传解析结果 */
export interface AiParsedAttachmentVo {
  id: string
  fileName: string
  mimeType: string
  size: number
  kind: AiAttachmentKind
  summary: string
  sheetNames?: string[]
  columns?: string[]
  rowCount?: number
  previewRows?: Record<string, string>[]
  pageCount?: number
  excerpt?: string
  width?: number
  height?: number
  previewDataUrl?: string
}

/** 工具调用步骤轨迹项 */
export interface AiToolStepItem {
  stepId: string
  tool: string
  label: string
  status: 'running' | 'done' | 'error'
  argsSummary?: string
  durationMs?: number
  resultSummary?: string
}

/** 业务结构化卡片联合类型 */
export type AiTypedCard =
  | {
    kind: 'file_parse'
    attachmentId: string
    fileName: string
    fileKind: AiAttachmentKind
    size: number
    summary: string
    columns?: string[]
    rowCount?: number
    previewRows?: Record<string, string>[]
    pageCount?: number
    excerpt?: string
    previewDataUrl?: string
  }
  | {
    kind: 'site_ops'
    summary: { totalSites: number, activeSites: number, dnsAbnormalSites: number, tlsAlertSites: number }
    sites: {
      code: string
      name: string
      status: number
      primaryHost: string | null
      isAbnormal: boolean
      hasDnsAlert: boolean
      hasTlsAlert: boolean
      publishedAt: string | number | null
    }[]
  }
  | {
    kind: 'site_preview'
    siteCode: string
    siteName: string
    primaryHost: string | null
    passed: boolean
    blockingCount: number
    warningCount: number
    warnings: { key?: string, title?: string, detail?: string }[]
    blockingFailures: { key?: string, title?: string, detail?: string }[]
    previewUrl: string | null
    previewExpiresAt: string | number | null
  }
  | {
    kind: 'outbox_health'
    statusSummary: Record<string, number>
    abnormalTasks: { id: string, taskType: string, status: string, attempts: string, lastError: string | null }[]
  }
  | {
    kind: 'product_spec'
    products: {
      id?: string
      spuCode: string
      nameEn?: string
      nameZh?: string
      brandName?: string | null
      material?: string | null
      status?: number
      skuCount?: number
      topParameters?: { label: string, value: string }[]
      publishedSites?: string[]
    }[]
  }
  | {
    kind: 'worker_created'
    action: 'created' | 'updated'
    worker: {
      id: string
      name: string
      username: string
      roleDesc: string
      modelName: string
      monthlyBudget: number | null
      enableCodeExec: boolean
      enableTaskOrchestration: boolean
      grantedPermissionCount: number
    }
    skills: {
      id: string
      name: string
      title: string
      description: string
      tools: string[]
      isNew: boolean
    }[]
  }

/** 对话 SSE 流事件回调集合 */
export interface AiChatStreamCallbacks {
  onUserMessage?: (payload: { userMessage: AiChatMessageVO }) => void
  onReasoningDelta?: (payload: { delta: string }) => void
  onToolStart?: (payload: { stepId: string, tool: string, label: string, argsSummary?: string }) => void
  onToolEnd?: (payload: {
    stepId: string
    tool: string
    label: string
    status: 'done' | 'error'
    durationMs?: number
    resultSummary?: string
    cards?: AiTypedCard[]
  }) => void
  onTextDelta?: (payload: { delta: string }) => void
  onDone?: (payload: { reply: AiChatMessageVO | null }) => void
  onError?: (payload: { message: string, reply?: AiChatMessageVO | null }) => void
}

export interface StreamAiChatMessageParams {
  conversationId: string
  content: string
  clientMessageId: string
  attachmentIds?: string[]
  signal?: AbortSignal
  callbacks?: AiChatStreamCallbacks
}

export interface AiDispatchConversationTaskPayload {
  title?: string
  goal: string
  attachmentIds?: string[]
  requireApproval?: boolean
}

export interface AiDispatchConversationTaskResult {
  userMessage: AiChatMessageVO
  taskCard: AiChatMessageVO
  taskId: string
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
export async function sendAiChatMessageApi(
  conversationId: string,
  content: string,
  clientMessageId: string,
  attachmentIds?: string[],
): Promise<{ userMessage: AiChatMessageVO, reply: AiChatMessageVO | null }> {
  const body = {
    content,
    clientMessageId,
    ...(attachmentIds?.length ? { attachmentIds } : {}),
  }
  const { data } = await http.post<{ userMessage: AiChatMessageVO, reply: AiChatMessageVO | null }>(
    `/ai/conversations/${conversationId}/messages`,
    body,
    { timeout: 130_000, handleNetworkError: true },
  )
  return data!
}

/** 上传并结构化解析多模态附件（后端 @SkipSignature 豁免签名） */
export async function parseAiAttachmentApi(file: File): Promise<AiParsedAttachmentVo> {
  const formData = new FormData()
  formData.append('file', file)
  const { data } = await http.post<AiParsedAttachmentVo>('/ai/attachments/parse', formData, { timeout: 60_000 })
  return data!
}

/** 会话内一键转派后台异步任务（AiTask） */
export async function dispatchAiConversationTaskApi(
  conversationId: string,
  payload: AiDispatchConversationTaskPayload,
): Promise<AiDispatchConversationTaskResult> {
  const { data } = await http.post<AiDispatchConversationTaskResult>(
    `/ai/conversations/${conversationId}/dispatch-task`,
    payload,
    { timeout: 60_000 },
  )
  return data!
}

/** 分发单帧 SSE 事件至对应回调 */
function dispatchSseFrame(eventName: string, rawData: string, callbacks?: AiChatStreamCallbacks): void {
  if (!rawData)
    return
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(rawData) as Record<string, unknown>
  }
  catch {
    return
  }

  switch (eventName) {
    case 'user_message':
      if (parsed.userMessage)
        callbacks?.onUserMessage?.(parsed as unknown as { userMessage: AiChatMessageVO })
      break
    case 'reasoning_delta':
      callbacks?.onReasoningDelta?.({ delta: String(parsed.delta ?? '') })
      break
    case 'tool_start':
      callbacks?.onToolStart?.(parsed as unknown as { stepId: string, tool: string, label: string, argsSummary?: string })
      break
    case 'tool_end':
      callbacks?.onToolEnd?.(parsed as unknown as {
        stepId: string
        tool: string
        label: string
        status: 'done' | 'error'
        durationMs?: number
        resultSummary?: string
        cards?: AiTypedCard[]
      })
      break
    case 'text_delta':
      callbacks?.onTextDelta?.({ delta: String(parsed.delta ?? '') })
      break
    case 'done':
      callbacks?.onDone?.({ reply: (parsed.reply as AiChatMessageVO | null | undefined) ?? null })
      break
    case 'error':
      callbacks?.onError?.({
        message: typeof parsed.message === 'string' ? parsed.message : '流式回复发生异常',
        reply: (parsed.reply as AiChatMessageVO | null | undefined) ?? null,
      })
      break
  }
}

/**
 * 流式发送对话消息（POST fetch + HMAC-SHA256 请求体签名 + ReadableStream 跨 chunk SSE 帧解析）
 */
export async function streamAiChatMessageApi(params: StreamAiChatMessageParams): Promise<void> {
  const { conversationId, content, clientMessageId, attachmentIds, signal, callbacks } = params
  const baseURL = import.meta.env.VITE_API_BASE_URL || '/api'
  const relativeUrl = `/ai/conversations/${conversationId}/messages/stream`
  const requestUrl = `${baseURL.replace(/\/+$/, '')}${relativeUrl}`

  const payload = {
    content,
    clientMessageId,
    ...(attachmentIds?.length ? { attachmentIds } : {}),
  }
  const bodyText = serializeBody(payload)
  const signPath = resolveSignPath(baseURL, relativeUrl)
  const { headers: signHeaders } = signRequest('POST', signPath, bodyText)

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    sign: signHeaders.sign,
    timestamp: signHeaders.timestamp,
    noncestr: signHeaders.noncestr,
  }
  const token = localStorage.getItem('N1_TOKEN')
  if (token)
    headers.Authorization = `Bearer ${token}`

  const response = await fetch(requestUrl, {
    method: 'POST',
    headers,
    body: bodyText,
    signal,
  })

  if (!response.ok) {
    let errCode = response.status
    let errMessage = `请求失败 (${response.status})`
    try {
      const errBody = await response.json() as Partial<ApiResponse>
      if (typeof errBody.code === 'number')
        errCode = errBody.code
      if (typeof errBody.message === 'string' && errBody.message)
        errMessage = errBody.message
    }
    catch {
      // 非 JSON 错误体时保留 HTTP 状态兜底文案
    }
    if (response.status === 401) {
      removeToken()
      throw new ApiError('登录已失效，请重新登录', 401)
    }
    throw new ApiError(errMessage, errCode)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/event-stream')) {
    // 兼容非流式 JSON 降级或 HTTP 200 业务错误包
    const json = await response.json() as ApiResponse<{ userMessage?: AiChatMessageVO, reply?: AiChatMessageVO | null }>
    if (typeof json.code === 'number' && json.code !== 0)
      throw new ApiError(json.message || '请求失败', json.code)
    if (json.data?.userMessage)
      callbacks?.onUserMessage?.({ userMessage: json.data.userMessage })
    callbacks?.onDone?.({ reply: json.data?.reply ?? null })
    return
  }

  if (!response.body)
    throw new ApiError('流式响应通道为空', -1)

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let lineBuffer = ''
  let currentEvent = 'message'
  let dataLines: string[] = []

  const flushFrame = () => {
    if (dataLines.length > 0) {
      dispatchSseFrame(currentEvent, dataLines.join('\n'), callbacks)
      dataLines = []
    }
    currentEvent = 'message'
  }

  const processChunkText = (chunkText: string, isFinal = false) => {
    lineBuffer += chunkText
    const lines = lineBuffer.split('\n')
    lineBuffer = isFinal ? '' : (lines.pop() ?? '')
    for (const rawLine of lines) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
      if (line === '') {
        flushFrame()
        continue
      }
      if (line.startsWith(':'))
        continue
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim() || 'message'
      }
      else if (line.startsWith('data:')) {
        const value = line.slice(5)
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value)
      }
    }
    if (isFinal)
      flushFrame()
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        processChunkText(decoder.decode(), true)
        break
      }
      processChunkText(decoder.decode(value, { stream: true }), false)
    }
  }
  finally {
    reader.releaseLock()
  }
}

/** 签发一次性流通道票据（60s 有效） */
export async function issueAiStreamTicketApi(): Promise<string> {
  const { data } = await http.post<{ ticket: string }>('/ai/stream/ticket')
  return data!.ticket
}
