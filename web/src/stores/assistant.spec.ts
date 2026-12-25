import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  dispatchAiConversationTaskApi,
  getAiChatMessagesApi,
  getAiConversationPageApi,
  issueAiStreamTicketApi,
  sendAiChatMessageApi,
  streamAiChatMessageApi,
} from '@/api/ai/chat'
import type { AiChatMessageVO, AiTypedCard } from '@/api/ai/chat'
import { ApiError } from '@/api/http'
import { useAssistantStore } from '@/stores/assistant'

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ token: 'token', permissions: [] }) }))
vi.mock('@/api/ai/chat', () => ({
  dispatchAiConversationTaskApi: vi.fn(),
  getAiChatMessagesApi: vi.fn(),
  getAiConversationPageApi: vi.fn(),
  issueAiStreamTicketApi: vi.fn(),
  parseAiAttachmentApi: vi.fn(),
  sendAiChatMessageApi: vi.fn(),
  streamAiChatMessageApi: vi.fn(),
}))

const message = (id: string, extra?: Partial<AiChatMessageVO>): AiChatMessageVO => ({
  id,
  content: { text: id },
  seq: 1,
  senderType: 0,
  senderId: null,
  contentType: 0,
  taskRef: null,
  createTime: 1,
  ...extra,
})
const page = (id: string) => ({ total: 1, list: [message(id)] })

describe('助手会话隔离', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('较早的读取和发送回执均不能污染新会话', async () => {
    const store = useAssistantStore()
    let finishRead!: (result: ReturnType<typeof page>) => void
    let finishSend!: (result: { userMessage: AiChatMessageVO, reply: AiChatMessageVO }) => void
    vi.mocked(getAiChatMessagesApi).mockImplementationOnce(() => new Promise((resolve) => { finishRead = resolve }))
      .mockResolvedValueOnce(page('B'))
    vi.mocked(sendAiChatMessageApi).mockImplementation(() => new Promise((resolve) => { finishSend = resolve }))
    const read = store.loadMessages('A')
    const send = store.sendMessage('A', 'hi')
    await store.loadMessages('B')
    finishRead(page('A'))
    finishSend({ userMessage: message('A'), reply: message('A-reply') })
    await Promise.all([read, send])
    expect(store.messages.map(row => row.id)).toEqual(['B'])
  })

  it('并发取票只建立一条连接，退出后丢弃旧回调和缓存', async () => {
    const store = useAssistantStore()
    const close = vi.fn()
    const add = vi.fn()
    vi.stubGlobal('EventSource', class { close = close; addEventListener = add })
    vi.mocked(issueAiStreamTicketApi).mockResolvedValue('test')
    await Promise.all([store.connectStream(), store.connectStream()])
    expect(issueAiStreamTicketApi).toHaveBeenCalledTimes(1)
    store.messages = [message('A')]
    store.disconnectStream()
    add.mock.calls[0]![1]({ data: JSON.stringify({ type: 'message.created', summary: 'old' }) })
    expect(close).toHaveBeenCalledTimes(1)
    expect(store.messages).toEqual([])
    expect(store.bubbles).toEqual([])
    const late = store.connectStream()
    store.disconnectStream()
    await late
    expect(store.source).toBeNull()
  })

  it('超时后已查到对应的用户消息，不报错也不再重发', async () => {
    const store = useAssistantStore()
    store.activeConversationId = 'A'
    const send = vi.mocked(sendAiChatMessageApi).mockRejectedValueOnce(new ApiError('timeout', -1))
    vi.mocked(getAiChatMessagesApi).mockImplementationOnce(async () => ({
      total: 1, list: [{ ...message('hi'), content: { clientMessageId: send.mock.calls[0]![2] } }],
    }))
    await store.sendMessage('A', 'hi')
    expect(send).toHaveBeenCalledTimes(1)
    expect(store.retry).toBeNull()
    expect(store.messages).toHaveLength(1)
  })

  it('网络中断后先补查，未找到消息时重试沿用同一编号', async () => {
    const store = useAssistantStore()
    store.activeConversationId = 'A'
    const send = vi.mocked(sendAiChatMessageApi)
    send.mockRejectedValueOnce(new ApiError('timeout', -1)).mockResolvedValueOnce({ userMessage: message('a'), reply: null })
    vi.mocked(getAiChatMessagesApi).mockResolvedValue({ total: 0, list: [] })
    await expect(store.sendMessage('A', 'hi')).rejects.toThrow('timeout')
    await store.sendMessage('A', 'hi')
    expect(send.mock.calls[0]![2]).toMatch(/^[a-f0-9]{32}$/)
    expect(send.mock.calls[0]![2]).toBe(send.mock.calls[1]![2])
  })

  it('流式发送实时累积思维链、工具轨迹与类型卡片，完成后落入消息列表', async () => {
    const store = useAssistantStore()
    store.activeConversationId = 'conv-1'
    vi.mocked(getAiConversationPageApi).mockResolvedValue({ total: 0, list: [] })

    const siteCard: AiTypedCard = {
      kind: 'site_ops',
      summary: { totalSites: 2, activeSites: 2, dnsAbnormalSites: 0, tlsAlertSites: 0 },
      sites: [],
    }

    vi.mocked(streamAiChatMessageApi).mockImplementationOnce(async ({ callbacks }) => {
      callbacks?.onUserMessage?.({ userMessage: message('u-1') })
      callbacks?.onReasoningDelta?.({ delta: '先检查双站运维健康…' })
      callbacks?.onToolStart?.({ stepId: 's1', tool: 'inspect_sites_ops', label: '巡检站群健康' })
      expect(store.streamingState?.active).toBe(true)
      expect(store.streamingState?.steps[0]?.status).toBe('running')

      callbacks?.onToolEnd?.({
        stepId: 's1',
        tool: 'inspect_sites_ops',
        label: '巡检站群健康',
        status: 'done',
        durationMs: 126,
        resultSummary: '2 个站点正常',
        cards: [siteCard],
      })
      callbacks?.onTextDelta?.({ delta: '双站运行**一切正常**。' })
      expect(store.streamingState?.steps[0]?.durationMs).toBe(126)
      expect(store.streamingState?.cards).toHaveLength(1)

      callbacks?.onDone?.({
        reply: message('r-1', { senderType: 1, content: { text: '双站运行**一切正常**。' } }),
      })
    })

    await store.sendMessageStream('conv-1', '巡检双站')

    expect(store.streamingState).toBeNull()
    expect(store.sending).toBe(false)
    expect(store.messages.map(m => m.id)).toEqual(['u-1', 'r-1'])
    const reply = store.messages[1]!
    expect(reply.content.reasoning).toBe('先检查双站运维健康…')
    expect(reply.content.cards).toEqual([siteCard])
  })

  it('主动调用 stopStreaming 时中止流并保留已输出片段', async () => {
    const store = useAssistantStore()
    store.activeConversationId = 'conv-stop'

    vi.mocked(streamAiChatMessageApi).mockImplementationOnce(async ({ signal, callbacks }) => {
      callbacks?.onUserMessage?.({ userMessage: message('u-stop') })
      callbacks?.onTextDelta?.({ delta: '已输出前半段内容' })
      store.stopStreaming()
      expect(signal?.aborted).toBe(true)
      const abortErr = new Error('The operation was aborted')
      abortErr.name = 'AbortError'
      throw abortErr
    })

    await store.sendMessageStream('conv-stop', '长文本生成')

    expect(store.streamingState).toBeNull()
    expect(store.sending).toBe(false)
    expect(store.messages).toHaveLength(2)
    expect(String(store.messages[1]?.content.text)).toContain('已输出前半段内容')
  })

  it('会话内一键派单与 task.progress / task.changed 实时进度追踪', async () => {
    const store = useAssistantStore()
    store.activeConversationId = 'conv-task'
    vi.mocked(getAiConversationPageApi).mockResolvedValue({ total: 0, list: [] })
    vi.mocked(dispatchAiConversationTaskApi).mockResolvedValueOnce({
      taskId: 'task-99',
      userMessage: message('u-task'),
      taskCard: message('card-task', { senderType: 1, contentType: 1, taskRef: 'task-99', content: { title: '批量上架', status: 0 } }),
    })

    const res = await store.dispatchTaskInChat('conv-task', { goal: '按表格批量上架保温杯' })
    expect(res.taskId).toBe('task-99')
    expect(store.messages.map(m => m.id)).toEqual(['u-task', 'card-task'])
    expect(store.taskLiveProgress['task-99']?.status).toBe(0)

    store.handleStreamEvent({
      type: 'task.progress',
      taskId: 'task-99',
      status: 2,
      stepCount: 3,
      tool: 'upsert_product',
      summary: '正在写入第 3 款商品规格',
    })
    expect(store.taskLiveProgress['task-99']).toMatchObject({
      status: 2,
      stepCount: 3,
      tool: 'upsert_product',
      summary: '正在写入第 3 款商品规格',
    })

    store.toggleWideMode(true)
    expect(store.wideMode).toBe(true)
    expect(localStorage.getItem('AI_ASSISTANT_WIDE_MODE')).toBe('1')
  })
})
