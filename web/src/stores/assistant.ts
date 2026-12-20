/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 助手全局状态：悬浮球状态机（idle/running/attention）、SSE 连接生命周期、气泡队列与未读计数
 */
import { defineStore } from 'pinia'
import { markRaw } from 'vue'

import type { AiChatMessageVO, AiConversationVO } from '@/api/ai/chat'
import { getAiChatMessagesApi, getAiConversationPageApi, issueAiStreamTicketApi, sendAiChatMessageApi } from '@/api/ai/chat'
import { getAiTaskPageApi, AI_TASK_STATUS } from '@/api/ai/task'
import { ApiError } from '@/api/http'
import { generateNonce } from '@/api/signature'
import { useAuthStore } from '@/stores/auth'

/** 悬浮球状态 */
export type OrbState = 'idle' | 'running' | 'attention'

/** 气泡通知项 */
export interface OrbBubble {
  id: number
  summary: string
  conversationId?: string
  taskId?: string
}

interface StreamEventPayload {
  type: 'message.created' | 'task.changed' | 'approval.pending'
  conversationId?: string
  taskId?: string
  summary: string
}

let bubbleSeq = 0
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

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
    /** 会话列表 */
    conversations: [] as AiConversationVO[],
    /** 当前打开的会话 id */
    activeConversationId: '' as string,
    /** 当前会话消息（升序） */
    messages: [] as AiChatMessageVO[],
    /** 消息加载中 */
    messagesLoading: false,
    /** 发送中（等待员工回复） */
    sending: false,
    /** 运行中任务数（以服务端统计为准） */
    runningCount: 0,
    /** 待审批/未读引发的注意态 */
    unreadCount: 0,
    /** 气泡队列（球上方轮播） */
    bubbles: [] as OrbBubble[],
    /** SSE 连接态 */
    streamConnected: false,
    source: null as EventSource | null,
  }),

  getters: {
    /** 球体状态：有未读/待办 > 运行中 > 空闲 */
    orbState(state): OrbState {
      if (state.unreadCount > 0 || state.pendingCount > 0)
        return 'attention'
      if (state.runningCount > 0)
        return 'running'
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

    /** 收起侧边栏（任务后台继续，仅收回观测窗口） */
    closePanel(): void {
      this.panelVisible = false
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

    async sendMessage(conversationId: string, content: string): Promise<void> {
      const session = this.session
      const id = this.retry?.conversationId === conversationId && this.retry.content === content
        ? this.retry.id : generateNonce()
      this.retry = { id, content, conversationId }
      this.sending = true
      try {
        const { userMessage, reply } = await sendAiChatMessageApi(conversationId, content, id)
        if (session !== this.session)
          return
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
        this.bubbles = this.bubbles.filter(item => item.id !== bubble.id)
      }, 4000)
    },

    /** 处理 SSE 事件：驱动气泡 / 未读 / 会话消息补齐 */
    handleStreamEvent(event: StreamEventPayload): void {
      if (event.type === 'task.changed' || event.type === 'approval.pending') {
        void this.refreshTaskCounts().catch(() => undefined)
        this.pushBubble({ summary: event.summary, conversationId: event.conversationId, taskId: event.taskId })
        return
      }

      // message.created：面板打开且正在看该会话 → 直接补消息；否则未读 + 气泡
      if (this.panelVisible && event.conversationId === this.activeConversationId) {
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
        for (const type of ['message.created', 'task.changed', 'approval.pending'] as const) {
          source.addEventListener(type, (event: MessageEvent) => {
            if (source !== this.source)
              return
            try {
              this.handleStreamEvent(JSON.parse(event.data) as StreamEventPayload)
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
      this.source?.close()
      if (reconnectTimer)
        clearTimeout(reconnectTimer)
      reconnectTimer = null
      this.$reset()
      this.session = next
    },
  },
})
