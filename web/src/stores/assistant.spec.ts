import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getAiChatMessagesApi, issueAiStreamTicketApi, sendAiChatMessageApi } from '@/api/ai/chat'
import type { AiChatMessageVO } from '@/api/ai/chat'
import { ApiError } from '@/api/http'
import { useAssistantStore } from '@/stores/assistant'

vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ token: 'token', permissions: [] }) }))
vi.mock('@/api/ai/chat', () => ({
  getAiChatMessagesApi: vi.fn(),
  issueAiStreamTicketApi: vi.fn(),
  sendAiChatMessageApi: vi.fn(),
}))

const message = (id: string): AiChatMessageVO => ({
  id, content: { text: id }, seq: 1, senderType: 0, senderId: null, contentType: 0, taskRef: null, createTime: 1,
})
const page = (id: string) => ({ total: 1, list: [message(id)] })

describe('助手会话隔离', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('较早的读取和发送回执均不能污染新会话', async () => {
    const store = useAssistantStore()
    let finishRead!: (result: ReturnType<typeof page>) => void
    let finishSend!: (result: { userMessage: AiChatMessageVO, reply: AiChatMessageVO }) => void
    vi.mocked(getAiChatMessagesApi).mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve }))
      .mockResolvedValueOnce(page('B'))
    vi.mocked(sendAiChatMessageApi).mockImplementation(() => new Promise(resolve => { finishSend = resolve }))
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
})
