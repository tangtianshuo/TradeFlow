import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { getAiConversationPageApi, streamAiChatMessageApi } from '@/api/ai/chat'
import { AI_TASK_STATUS } from '@/api/ai/task'
import { useAssistantStore } from '@/stores/assistant'

import AiFloatingOrb from './AiFloatingOrb.vue'

vi.mock('vue-router', () => ({ useRouter: () => ({}) }))
vi.mock('./AiChatWorkspace.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ permissions: [] }) }))
vi.mock('@/api/ai/chat', () => ({
  streamAiChatMessageApi: vi.fn(),
  getAiConversationPageApi: vi.fn(),
}))

enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  vi.mocked(getAiConversationPageApi).mockResolvedValue({ list: [], total: 0 })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('青碧悬浮助手', () => {
  it('拖动只移动悬浮球，不误开侧栏，保存的位置不受气泡偏移影响', async () => {
    localStorage.setItem('AI_ORB_POS', JSON.stringify({ x: 100, y: 100 }))
    const wrapper = mount(AiFloatingOrb)
    const orb = wrapper.get('.ai-orb')
    vi.spyOn(orb.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 54, 54))
    orb.element.dispatchEvent(new PointerEvent('pointerdown', { clientX: 110, clientY: 110 }))
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 180, clientY: 200 }))
    window.dispatchEvent(new PointerEvent('pointerup'))
    await orb.trigger('click')
    expect(useAssistantStore().panelVisible).toBe(false)
    expect((orb.element as HTMLElement).style.left).toBe('170px')
    expect((orb.element as HTMLElement).style.top).toBe('190px')
    expect((orb.element as HTMLElement).style.transform).toBe('')
    expect(JSON.parse(localStorage.getItem('AI_ORB_POS')!)).toEqual({ x: 170, y: 190 })
  })

  it('猫耳固定显示，眼神跟随并在离开窗口时回正，展开后停止跟踪', async () => {
    const wrapper = mount(AiFloatingOrb)
    const avatar = wrapper.get('.orb-avatar')
    expect(avatar.findAll('use[href="#tf-orb-ear"]')).toHaveLength(2)
    const rect = vi.spyOn(avatar.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 54, 54))
    const eyes = wrapper.get('.orb-eyes').element as SVGGElement
    const move = (x: number) => {
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 127, pointerType: 'mouse' }))
      vi.advanceTimersToNextFrame()
    }
    move(0)
    expect(eyes.style.transform).toMatch(/^translate\(-/)
    move(300)
    expect(eyes.style.transform).toMatch(/^translate\([1-9]/)
    document.documentElement.dispatchEvent(new Event('pointerleave'))
    expect(eyes.style.transform).toBe('')
    await wrapper.get('.ai-orb').trigger('click')
    expect(useAssistantStore().panelVisible).toBe(true)
    expect(wrapper.find('.orb-avatar').exists()).toBe(false)
    rect.mockClear()
    move(0)
    expect(rect).not.toHaveBeenCalled()
    useAssistantStore().closePanel()
    await nextTick()
    expect(wrapper.find('.orb-avatar').exists()).toBe(true)
  })

  it('未读数不遮蔽思考状态，收到真实员工输出后亮起星星眼并恢复提醒', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    store.unreadCount = 101
    vi.mocked(streamAiChatMessageApi).mockImplementationOnce(async ({ callbacks }) => {
      callbacks?.onTextDelta?.({ delta: '完成' })
      await nextTick()
      expect(wrapper.get('.orb-badge').text()).toBe('99+')
      expect(wrapper.find('.orb-ring').exists()).toBe(true)
      expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe('curious')
      callbacks?.onDone?.({
        reply: { id: 'm', senderType: 1, contentType: 0, content: { text: '完成' }, seq: 1, taskRef: null, senderId: 'w', createTime: 1 },
      })
    })
    await store.sendMessageStream('A', '整理询盘')
    await nextTick()
    expect(wrapper.find('.orb-done').exists()).toBe(true)
    expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe('done')
    expect(wrapper.findAll('use[href="#tf-orb-spark-eye"]')).toHaveLength(2)
    expect(wrapper.find('.orb-bulb').exists()).toBe(true)
    expect(wrapper.find('.orb-ring').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(wrapper.find('.orb-attention').exists()).toBe(true)
    expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe('attention')
  })

  it('按真实流式阶段切换，只有等待时轮换，两项工具全部结束后恢复沉思', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    const face = async (expected: string) => {
      await nextTick()
      expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe(expected)
    }
    vi.mocked(streamAiChatMessageApi).mockImplementationOnce(async ({ callbacks }) => {
      await face('curious')
      await vi.advanceTimersByTimeAsync(3200)
      await face('deep')
      await vi.advanceTimersByTimeAsync(3200)
      await face('curious')
      callbacks?.onReasoningDelta?.({ delta: '检查资料' })
      await face('deep')
      await vi.advanceTimersByTimeAsync(7000)
      await face('deep')
      const tool = { tool: 'search', label: '检索' }
      callbacks?.onToolStart?.({ ...tool, stepId: 'a' })
      callbacks?.onToolStart?.({ ...tool, stepId: 'b' })
      await face('inspect')
      callbacks?.onToolEnd?.({ ...tool, stepId: 'a', status: 'done' })
      await face('inspect')
      callbacks?.onToolEnd?.({ ...tool, stepId: 'b', status: 'error' })
      await face('deep')
      callbacks?.onTextDelta?.({ delta: '这是总结' })
      await face('curious')
      callbacks?.onDone?.({ reply: null })
    })
    await store.sendMessageStream('A', '查询')
    await face('idle')
  })

  it('后台工具、审批和并发任务不会覆盖前台输出，也不会提前庆祝', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    const face = async (expected: string) => {
      await nextTick()
      expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe(expected)
    }
    store.handleStreamEvent({ type: 'task.progress', taskId: 'a', status: AI_TASK_STATUS.PLANNING, summary: '规划' })
    await face('deep')
    store.handleStreamEvent({ type: 'task.progress', taskId: 'b', tool: 'search', summary: '检索' })
    await face('inspect')
    vi.mocked(streamAiChatMessageApi).mockImplementationOnce(async ({ callbacks }) => {
      callbacks?.onReasoningDelta?.({ delta: '推理' })
      await face('deep')
      callbacks?.onDone?.({ reply: null })
    })
    await store.sendMessageStream('A', '你好')
    await face('inspect')
    store.handleStreamEvent({ type: 'task.changed', taskId: 'a', status: AI_TASK_STATUS.COMPLETED, summary: '成功' })
    await face('inspect')
    store.handleStreamEvent({ type: 'approval.pending', taskId: 'b', summary: '待确认' })
    await face('attention')
    store.handleStreamEvent({ type: 'task.changed', taskId: 'b', status: AI_TASK_STATUS.CANCELLED, summary: '取消' })
    await face('idle')
  })

  it('同一会话重新发送后，上一轮的迟到事件与收尾不能打断新一轮观察', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    let finishOld!: () => void
    let finishNew!: () => void
    vi.mocked(streamAiChatMessageApi)
      .mockImplementationOnce(({ callbacks }) => new Promise<void>((resolve) => {
        finishOld = () => {
          callbacks?.onDone?.({ reply: null })
          resolve()
        }
      }))
      .mockImplementationOnce(({ callbacks }) => new Promise<void>((resolve) => {
        callbacks?.onToolStart?.({ stepId: 's', tool: 'search', label: '检索' })
        finishNew = resolve
      }))
    const old = store.sendMessageStream('A', '第一轮')
    store.stopStreaming()
    const current = store.sendMessageStream('A', '第二轮')
    finishOld()
    await old
    await nextTick()
    expect(wrapper.get('.orb-avatar').attributes('data-face')).toBe('inspect')
    expect(store.sending).toBe(true)
    finishNew()
    await current
    expect(store.orbState).toBe('idle')
  })

  it('空回执、停止和生成失败都不会触发完成表情', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    vi.mocked(streamAiChatMessageApi)
      .mockImplementationOnce(async ({ callbacks }) => callbacks?.onDone?.({ reply: null }))
      .mockImplementationOnce(async () => {
        store.stopStreaming()
        throw new DOMException('已停止', 'AbortError')
      })
      .mockImplementationOnce(async ({ callbacks }) => callbacks?.onError?.({ message: '生成失败' }))
    store.activeConversationId = 'A'
    await store.sendMessageStream('A', '空')
    await store.sendMessageStream('A', '停止')
    await expect(store.sendMessageStream('A', '失败')).rejects.toThrow('生成失败')
    expect(wrapper.find('.orb-idle').exists()).toBe(true)
    expect(store.orbCompletionSeq).toBe(0)
  })

  it('后台任务根据进度和终态切换，失败与取消不庆祝', async () => {
    const store = useAssistantStore()
    const wrapper = mount(AiFloatingOrb)
    const emit = async (status: number) => {
      store.handleStreamEvent({
        type: status === AI_TASK_STATUS.RUNNING ? 'task.progress' : 'task.changed',
        taskId: 't', status, summary: '任务进度',
      })
      await nextTick()
    }
    for (const end of [AI_TASK_STATUS.FAILED, AI_TASK_STATUS.CANCELLED, AI_TASK_STATUS.COMPLETED]) {
      await emit(AI_TASK_STATUS.RUNNING)
      expect(wrapper.find('.orb-running').exists()).toBe(true)
      await emit(end)
      expect(wrapper.find('.orb-done').exists()).toBe(end === AI_TASK_STATUS.COMPLETED)
    }
  })
})
