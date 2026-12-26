/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 助手全局状态：悬浮球状态机（idle/running/attention）、宽屏工作台模式、对话流式推理草稿态、后台任务实时步骤追踪与全局 SSE 连接
 */
import { defineStore } from 'pinia'
import { markRaw } from 'vue'

import type {
  AiChatMessageVO,
  AiConversationVO,
  AiDispatchConversationTaskPayload,
  AiDispatchConversationTaskResult,
  AiParsedAttachmentVo,
  AiToolStepItem,
  AiTypedCard,
} from '@/api/ai/chat'
import {
  dispatchAiConversationTaskApi,
  getAiChatMessagesApi,
  getAiConversationPageApi,
  issueAiStreamTicketApi,
  sendAiChatMessageApi,
  streamAiChatMessageApi,
} from '@/api/ai/chat'
import { AI_TASK_STATUS, getAiTaskPageApi } from '@/api/ai/task'
import { ApiError } from '@/api/http'
import { generateNonce } from '@/api/signature'
import { useAuthStore } from '@/stores/auth'

/** 悬浮球状态 */
export type OrbState = 'idle' | 'running' | 'attention'
export type OrbExpression = 'idle' | 'attention' | 'curious' | 'deep' | 'inspect' | 'done'
type OrbActivity = 'waiting' | 'reasoning' | 'tool' | 'writing'

/** 气泡通知项 */
export interface OrbBubble {
  id: number
  summary: string
  conversationId?: string
  taskId?: string
}

/** 当前流式推理中的实时草稿态 */
export interface AssistantStreamingState {
  active: boolean
  conversationId: string
  phase?: 'reasoning' | 'writing'
  reasoning: string
  text: string
  steps: AiToolStepItem[]
  cards: AiTypedCard[]
}

/** 会话内后台任务实时进度缓存项 */
export interface TaskLiveProgressItem {
  /** 仅表示当前进度，区别于任务卡保留的上次工具名称 */
  executingTool?: boolean
  status?: number
  stepCount?: number
  tool?: string
  summary: string
  updatedAt?: number
}

export interface StreamEventPayload {
  type: 'message.created' | 'task.changed' | 'approval.pending' | 'task.progress'
  conversationId?: string
  taskId?: string
  status?: number
  stepCount?: number
  tool?: string
  summary: string
}

const WIDE_MODE_STORAGE_KEY = 'AI_ASSISTANT_WIDE_MODE'

let bubbleSeq = 0
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

function loadWideMode(): boolean {
  try {
    return localStorage.getItem(WIDE_MODE_STORAGE_KEY) === '1'
  }
  catch {
    return false
  }
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted)
    return true
  return err instanceof Error && err.name === 'AbortError'
}

export const useAssistantStore = defineStore('assistant', {
  state: () => ({
    session: 0,
    loadSeq: 0,
    listSeq: 0,
    statusSeq: 0,
    connecting: false,
    pendingCount: 0,
    retry: null as { id: string, conversationId: string, content: string } | null,
    /** 面板展开态 */
    panelVisible: false,
    /** 右侧抽屉是否启用宽屏双栏工作台（940px） */
    wideMode: loadWideMode(),
    /** 独立全屏路由工作台 /ai/workbench 是否处于激活态 */
    workbenchActive: false,
    /** 会话列表 */
    conversations: [] as AiConversationVO[],
    /** 当前打开的会话 id */
    activeConversationId: '' as string,
    /** 当前会话消息（升序） */
    messages: [] as AiChatMessageVO[],
    /** 消息加载中 */
    messagesLoading: false,
    /** 发送中（等待员工回复或派单中） */
    sending: false,
    /** 流式生成中的临时消息草稿态 */
    streamingState: null as AssistantStreamingState | null,
    /** 流式请求取消控制器 */
    abortController: null as AbortController | null,
    /** 会话内任务卡实时执行步骤与状态映射（按 taskId 索引） */
    taskLiveProgress: {} as Record<string, TaskLiveProgressItem>,
    /** 运行中任务数（以服务端统计为准） */
    runningCount: 0,
    /** 悬浮球完成表情的触发序号，空回执、停止或失败时不递增 */
    orbCompletionSeq: 0,
    /** 待审批/未读引发的注意态 */
    unreadCount: 0,
    /** 气泡队列（球上方轮播） */
    bubbles: [] as OrbBubble[],
    /** SSE 连接态 */
    streamConnected: false,
    source: null as EventSource | null,
  }),

  getters: {
    orbTaskActivity(state): OrbActivity | null {
      const tasks = Object.values(state.taskLiveProgress)
      if (tasks.some(task => task.status === AI_TASK_STATUS.RUNNING && task.executingTool))
        return 'tool'
      return tasks.some(task => task.status === AI_TASK_STATUS.PLANNING || task.status === AI_TASK_STATUS.RUNNING)
        ? 'reasoning'
        : null
    },
    /** 优先跟随当前对话，其次展示后台执行步骤；不从消息文案推断状态。 */
    orbActivity(): OrbActivity | null {
      const stream = this.streamingState
      if (stream?.active) {
        if (stream.steps.some(step => step.status === 'running'))
          return 'tool'
        return stream.phase ?? 'waiting'
      }
      if (this.sending)
        return 'waiting'
      return this.orbTaskActivity ?? (this.runningCount > 0 ? 'waiting' : null)
    },
    orbState(): OrbState {
      if (this.orbActivity)
        return 'running'
      if (this.unreadCount > 0 || this.pendingCount > 0
        || Object.values(this.taskLiveProgress).some(task => task.status === AI_TASK_STATUS.AWAITING_APPROVAL))
        return 'attention'
      return 'idle'
    },
    activeConversation(state): AiConversationVO | null {
      return state.conversations.find(item => item.id === state.activeConversationId) ?? null
    },
  },

  actions: {
    /** 展开侧边栏（定位到指定会话可选） */
    openPanel(conversationId?: string): void {
      this.panelVisible = true
      this.unreadCount = 0
      void this.loadConversations()
      if (conversationId)
        void this.loadMessages(conversationId)
    },

    /** 收起侧边栏（任务与流式生成后台继续，仅收回观测窗口） */
    closePanel(): void {
      this.panelVisible = false
    },

    /** 切换右侧抽屉宽屏双栏 / 标准单栏模式 */
    toggleWideMode(force?: boolean): void {
      const next = typeof force === 'boolean' ? force : !this.wideMode
      this.wideMode = next
      try {
        localStorage.setItem(WIDE_MODE_STORAGE_KEY, next ? '1' : '0')
      }
      catch {
        // 忽略存储受限环境
      }
    },

    /** 标记独立全屏工作台激活态 */
    setWorkbenchActive(active: boolean): void {
      this.workbenchActive = active
      if (active)
        this.unreadCount = 0
    },

    async loadConversations(): Promise<void> {
      const session = this.session
      const seq = ++this.listSeq
      const result = await getAiConversationPageApi({ pageNo: 1, pageSize: 50 })
      if (session === this.session && seq === this.listSeq)
        this.conversations = result.list
    },

    async loadMessages(conversationId: string): Promise<void> {
      const session = this.session
      const seq = ++this.loadSeq
      if (conversationId !== this.activeConversationId)
        this.messages = []
      this.activeConversationId = conversationId
      this.messagesLoading = true
      try {
        const result = await getAiChatMessagesApi(conversationId, { pageNo: 1, pageSize: 50 })
        // seq 倒序返回 → 前端转升序渲染
        if (session === this.session && seq === this.loadSeq && this.activeConversationId === conversationId)
          this.messages = [...result.list].reverse()
      }
      finally {
        if (session === this.session && seq === this.loadSeq)
          this.messagesLoading = false
      }
    },

    /** 追加消息（发送回执 / SSE 到达时避免重复，按 id 去重） */
    appendMessage(message: AiChatMessageVO): void {
      if (this.messages.some(item => item.id === message.id))
        return
      this.messages.push(message)
    },

    /** 传统同步发送消息（保留向后兼容与降级兜底） */
    async sendMessage(conversationId: string, content: string): Promise<void> {
      const session = this.session
      const id = this.retry?.conversationId === conversationId && this.retry.content === content
        ? this.retry.id
        : generateNonce()
      this.retry = { id, content, conversationId }
      this.sending = true
      try {
        const { userMessage, reply } = await sendAiChatMessageApi(conversationId, content, id)
        if (session !== this.session)
          return
        if (reply?.senderType === 1)
          this.orbCompletionSeq++
        this.retry = null
        if (this.activeConversationId !== conversationId)
          return
        this.appendMessage(userMessage)
        if (reply)
          this.appendMessage(reply)
      }
      catch (err) {
        if (session !== this.session || this.activeConversationId !== conversationId)
          return
        if (err instanceof ApiError && err.code === -1) {
          await this.loadMessages(conversationId)
          if (session !== this.session || this.activeConversationId !== conversationId)
            return
          if (this.messages.some(m => m.content.clientMessageId === id)) {
            this.retry = null
            return
          }
        }
        throw err
      }
      finally {
        if (session === this.session)
          this.sending = false
      }
    },

    /**
     * 流式发送对话消息：实时驱动思维链、工具执行耗时轨迹、结构化业务卡片与 Markdown 逐字输出
     */
    async sendMessageStream(
      conversationId: string,
      content: string,
      attachments: AiParsedAttachmentVo[] = [],
    ): Promise<void> {
      const session = this.session
      const attachmentIds = attachments.map(item => item.id)
      const id = this.retry?.conversationId === conversationId && this.retry.content === content
        ? this.retry.id
        : generateNonce()
      this.retry = { id, content, conversationId }

      const controller = markRaw(new AbortController())
      this.abortController?.abort()
      this.abortController = controller
      this.sending = true
      this.streamingState = {
        active: true,
        conversationId,
        reasoning: '',
        text: '',
        steps: [],
        cards: [],
      }

      // 停止后可以立即再发，同一会话的旧回调不能改写新一轮输出阶段。
      const ownsStream = () => session === this.session && this.abortController === controller
      const acceptsEvents = () => ownsStream() && !controller.signal.aborted
      let streamErrorMessage = ''

      try {
        await streamAiChatMessageApi({
          conversationId,
          content,
          clientMessageId: id,
          attachmentIds: attachmentIds.length > 0 ? attachmentIds : undefined,
          signal: controller.signal,
          callbacks: {
            onUserMessage: ({ userMessage }) => {
              if (!acceptsEvents())
                return
              this.retry = null
              if (this.activeConversationId !== conversationId)
                return
              // 若本地带有图片缩略 previewDataUrl 或附件摘要而回执做了精简，补充至前端内存态以便即时展示
              const msgContent = { ...userMessage.content }
              if (attachments.length > 0) {
                const serverAttachments = Array.isArray(msgContent.attachments)
                  ? (msgContent.attachments as Record<string, unknown>[])
                  : null
                if (!serverAttachments) {
                  msgContent.attachments = attachments
                }
                else {
                  msgContent.attachments = serverAttachments.map((srv) => {
                    const matched = attachments.find(a => a.id === srv.id)
                    return matched ? { ...matched, ...srv, previewDataUrl: srv.previewDataUrl ?? matched.previewDataUrl } : srv
                  })
                }
              }
              this.appendMessage({ ...userMessage, content: msgContent })
            },
            onReasoningDelta: ({ delta }) => {
              if (!acceptsEvents() || this.streamingState?.conversationId !== conversationId)
                return
              if (delta)
                this.streamingState.phase = 'reasoning'
              this.streamingState.reasoning += delta
            },
            onToolStart: ({ stepId, tool, label, argsSummary }) => {
              if (!acceptsEvents() || this.streamingState?.conversationId !== conversationId)
                return
              const existing = this.streamingState.steps.find(item => item.stepId === stepId)
              if (existing) {
                existing.status = 'running'
                existing.label = label || existing.label
                existing.argsSummary = argsSummary ?? existing.argsSummary
              }
              else {
                this.streamingState.steps.push({
                  stepId,
                  tool,
                  label: label || tool,
                  status: 'running',
                  argsSummary,
                })
              }
            },
            onToolEnd: ({ stepId, tool, label, status, durationMs, resultSummary, cards }) => {
              if (!acceptsEvents() || this.streamingState?.conversationId !== conversationId)
                return
              const existing = this.streamingState.steps.find(item => item.stepId === stepId)
              this.streamingState.phase = 'reasoning'
              const finalStatus = status === 'error' ? 'error' : 'done'
              if (existing) {
                existing.status = finalStatus
                if (label)
                  existing.label = label
                if (durationMs !== undefined)
                  existing.durationMs = durationMs
                if (resultSummary !== undefined)
                  existing.resultSummary = resultSummary
              }
              else {
                this.streamingState.steps.push({
                  stepId,
                  tool,
                  label: label || tool,
                  status: finalStatus,
                  durationMs,
                  resultSummary,
                })
              }
              if (Array.isArray(cards) && cards.length > 0)
                this.streamingState.cards.push(...cards)
            },
            onTextDelta: ({ delta }) => {
              if (!acceptsEvents() || this.streamingState?.conversationId !== conversationId)
                return
              if (delta)
                this.streamingState.phase = 'writing'
              this.streamingState.text += delta
            },
            onDone: ({ reply }) => {
              if (!acceptsEvents())
                return
              if (reply?.senderType === 1 && !streamErrorMessage)
                this.orbCompletionSeq++
              this.retry = null
              if (reply && this.activeConversationId === conversationId) {
                const enrichedContent = { ...reply.content }
                if (this.streamingState?.conversationId === conversationId) {
                  if (!enrichedContent.reasoning && this.streamingState.reasoning)
                    enrichedContent.reasoning = this.streamingState.reasoning
                  if (!enrichedContent.steps && this.streamingState.steps.length > 0)
                    enrichedContent.steps = [...this.streamingState.steps]
                  if (!enrichedContent.cards && this.streamingState.cards.length > 0)
                    enrichedContent.cards = [...this.streamingState.cards]
                }
                this.appendMessage({ ...reply, content: enrichedContent })
              }
              if (this.streamingState?.conversationId === conversationId)
                this.streamingState = null
              void this.loadConversations().catch(() => undefined)
            },
            onError: ({ message, reply }) => {
              if (!acceptsEvents())
                return
              this.retry = null
              if (reply && this.activeConversationId === conversationId)
                this.appendMessage(reply)
              streamErrorMessage = message || 'AI 回复生成失败'
            },
          },
        })

        if (streamErrorMessage)
          throw new ApiError(streamErrorMessage, -1)
      }
      catch (err) {
        if (!ownsStream())
          return

        // 用户主动点击「停止生成」：保留已流式输出的片段并优雅收尾
        if (isAbortError(err, controller.signal)) {
          const snapshot = this.streamingState
          this.retry = null
          if (
            snapshot
            && snapshot.conversationId === conversationId
            && this.activeConversationId === conversationId
            && (snapshot.text || snapshot.cards.length > 0 || snapshot.steps.length > 0)
          ) {
            this.appendMessage({
              id: `local-stopped-${Date.now()}`,
              seq: (this.messages[this.messages.length - 1]?.seq ?? 0) + 1,
              senderType: 1,
              senderId: null,
              contentType: 0,
              content: {
                text: snapshot.text ? `${snapshot.text}\n\n*(已手动停止生成)*` : '*(已手动停止生成)*',
                reasoning: snapshot.reasoning || undefined,
                steps: snapshot.steps.map(s => (s.status === 'running' ? { ...s, status: 'done' as const } : s)),
                cards: snapshot.cards,
              },
              taskRef: null,
              createTime: Date.now(),
            })
          }
          return
        }

        // 若服务端未开启流式路由（404/405），自动优雅回退到同步消息接口
        if (err instanceof ApiError && (err.code === 404 || err.code === 405)) {
          const { userMessage, reply } = await sendAiChatMessageApi(conversationId, content, id, attachmentIds)
          if (!acceptsEvents())
            return
          if (reply?.senderType === 1)
            this.orbCompletionSeq++
          this.retry = null
          if (this.activeConversationId === conversationId) {
            this.appendMessage(userMessage)
            if (reply)
              this.appendMessage(reply)
          }
          return
        }

        if (this.activeConversationId !== conversationId)
          return

        if (err instanceof ApiError && err.code === -1 && !streamErrorMessage) {
          await this.loadMessages(conversationId)
          if (!acceptsEvents() || this.activeConversationId !== conversationId)
            return
          if (this.messages.some(m => m.content.clientMessageId === id)) {
            this.retry = null
            return
          }
        }
        throw err
      }
      finally {
        if (ownsStream()) {
          this.abortController = null
          this.sending = false
          if (this.streamingState?.conversationId === conversationId)
            this.streamingState = null
        }
      }
    },

    /** 中止当前正在进行的流式回复生成 */
    stopStreaming(): void {
      this.abortController?.abort()
    },

    /** 会话内一键转派后台任务，将用户消息与任务进度卡直接推入当前会话流 */
    async dispatchTaskInChat(
      conversationId: string,
      payload: AiDispatchConversationTaskPayload,
    ): Promise<AiDispatchConversationTaskResult> {
      const session = this.session
      this.sending = true
      try {
        const result = await dispatchAiConversationTaskApi(conversationId, payload)
        if (session === this.session) {
          const initialStatus = typeof result.taskCard.content?.status === 'number'
            ? result.taskCard.content.status
            : AI_TASK_STATUS.DRAFT
          this.taskLiveProgress[result.taskId] = {
            status: initialStatus,
            stepCount: 0,
            summary: '任务已派发至后台执行队列…',
            updatedAt: Date.now(),
          }
          if (this.activeConversationId === conversationId) {
            this.appendMessage(result.userMessage)
            this.appendMessage(result.taskCard)
          }
          void this.refreshTaskCounts().catch(() => undefined)
          void this.loadConversations().catch(() => undefined)
        }
        return result
      }
      finally {
        if (session === this.session)
          this.sending = false
      }
    },

    async refreshTaskCounts() {
      if (!useAuthStore().permissions.includes('ai:task:query'))
        return
      const session = this.session
      const seq = ++this.statusSeq
      const [running, pending] = await Promise.all([AI_TASK_STATUS.RUNNING, AI_TASK_STATUS.AWAITING_APPROVAL]
        .map(status => getAiTaskPageApi({ pageNo: 1, pageSize: 1, status })))
      if (session === this.session && seq === this.statusSeq) {
        this.runningCount = running.total
        this.pendingCount = pending.total
      }
    },

    /** 弹气泡 */
    pushBubble(item: Omit<OrbBubble, 'id'>): void {
      const bubble: OrbBubble = { id: ++bubbleSeq, ...item }
      this.bubbles.push(bubble)
      // 4s 自动收起
      setTimeout(() => {
        this.bubbles = this.bubbles.filter( current => current.id !== bubble.id)
      }, 4000)
    },

    /** 处理全局 SSE 事件：驱动任务实时步骤进度 / 气泡通知 / 未读与会话消息补齐 */
    handleStreamEvent(event: StreamEventPayload): void {
      if (event.type === 'task.progress') {
        if (event.taskId) {
          const prev = this.taskLiveProgress[event.taskId]
          this.taskLiveProgress[event.taskId] = {
            status: event.status ?? prev?.status ?? AI_TASK_STATUS.RUNNING,
            executingTool: Boolean(event.tool),
            stepCount: event.stepCount ?? prev?.stepCount,
            tool: event.tool ?? prev?.tool,
            summary: event.summary || prev?.summary || '',
            updatedAt: Date.now(),
          }
        }
        return
      }

      if (event.type === 'task.changed' || event.type === 'approval.pending') {
        if (event.taskId) {
          const prev = this.taskLiveProgress[event.taskId]
          const fallbackStatus = event.type === 'approval.pending' ? AI_TASK_STATUS.AWAITING_APPROVAL : prev?.status
          this.taskLiveProgress[event.taskId] = {
            status: event.status ?? fallbackStatus,
            stepCount: event.stepCount ?? prev?.stepCount,
            tool: event.tool ?? prev?.tool,
            summary: event.summary || prev?.summary || '',
            updatedAt: Date.now(),
          }
          if (event.type === 'task.changed' && event.status === AI_TASK_STATUS.COMPLETED
            && prev?.status !== event.status && !this.sending && !this.orbTaskActivity)
            this.orbCompletionSeq++
        }
        void this.refreshTaskCounts().catch(() => undefined)
        this.pushBubble({ summary: event.summary, conversationId: event.conversationId, taskId: event.taskId })
        return
      }

      // message.created：面板或全屏工作台打开且正在看该会话 → 非流式进行中时补齐消息；否则未读 + 气泡
      if ((this.panelVisible || this.workbenchActive) && event.conversationId === this.activeConversationId) {
        if (!this.streamingState?.active || this.streamingState.conversationId !== this.activeConversationId)
          void this.loadMessages(this.activeConversationId)
        return
      }
      this.unreadCount += 1
      this.pushBubble({ summary: event.summary, conversationId: event.conversationId })
    },

    /** 同一次登录只允许一条连接，旧票据和旧连接的回调在退出后失效。 */
    async connectStream(): Promise<void> {
      const auth = useAuthStore()
      if (!auth.token || this.connecting || this.source)
        return
      const session = this.session
      const reconnect = () => {
        if (session !== this.session || !auth.token || reconnectTimer)
          return
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null
          void this.connectStream()
        }, 5000)
      }
      this.connecting = true
      try {
        const ticket = await issueAiStreamTicketApi()
        if (session !== this.session || !auth.token)
          return
        const source = markRaw(new EventSource(`${import.meta.env.VITE_API_BASE_URL || '/api'}/ai/stream?ticket=${ticket}`))
        this.source = source
        for (const type of ['message.created', 'task.changed', 'approval.pending', 'task.progress'] as const) {
          source.addEventListener(type, (event: MessageEvent) => {
            if (source !== this.source)
              return
            try {
              const parsed = JSON.parse(event.data) as Omit<StreamEventPayload, 'type'> & { type?: StreamEventPayload['type'] }
              this.handleStreamEvent({ ...parsed, type: parsed.type ?? type })
            }
            catch {
              // 忽略非 JSON 帧
            }
          })
        }
        source.onopen = () => {
          if (source !== this.source)
            return
          this.streamConnected = true
          void this.refreshTaskCounts().catch(() => undefined)
          if (this.panelVisible)
            this.openPanel(this.activeConversationId)
        }
        source.onerror = () => {
          source.close()
          if (source !== this.source)
            return
          this.streamConnected = false
          this.source = null
          reconnect()
        }
      }
      catch {
        reconnect()
      }
      finally {
        if (session === this.session)
          this.connecting = false
      }
    },

    disconnectStream(): void {
      const next = this.session + 1
      this.abortController?.abort()
      this.source?.close()
      if (reconnectTimer)
        clearTimeout(reconnectTimer)
      reconnectTimer = null
      this.$reset()
      this.session = next
    },
  },
})
