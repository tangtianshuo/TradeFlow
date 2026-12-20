<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 助手全局悬浮球与侧边栏：立体球体（状态环/角标/气泡/拖拽）点击后 FLIP 动效展开为右侧玻璃拟态面板，
        收起动效收缩回球体；面板内为 IM 式会话（M1 单聊），任务后台运行不受面板开合影响
-->
<template>
  <div class="ai-assistant-root">
    <!-- 悬浮球：立体球体（三层渐变构造）+ 状态环 + 角标，可拖拽 -->
    <div
      v-show="!store.panelVisible"
      ref="orbRef"
      class="ai-orb"
      :class="[`orb-${orbState}`, { dragging }]"
      :style="{ ...orbStyle, ...bubbleAnchorStyle }"
      role="button"
      aria-label="AI 助手"
      @click="expand()"
      @pointerdown="onDragStart"
    >
      <span v-if="orbState === 'running'" class="orb-ring" />
      <span v-if="store.unreadCount > 0" class="orb-badge">{{ store.unreadCount > 99 ? '99+' : store.unreadCount }}</span>
      <svg
        class="orb-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="rgba(255,255,255,.92)"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    </div>

    <!-- 气泡通知层（球体上方轮播） -->
    <TransitionGroup
      v-if="!store.panelVisible && bubbles.length"
      name="bubble"
      tag="div"
      class="orb-bubbles"
      :style="bubbleAnchorStyle"
    >
      <div
        v-for="bubble in bubbles"
        :key="bubble.id"
        class="orb-bubble"
        role="button"
        @click="expand(bubble.conversationId)"
      >
        <span class="bubble-dot" />
        <span class="bubble-text">{{ bubble.summary }}</span>
      </div>
    </TransitionGroup>

    <!-- 侧边栏面板（FLIP 动效目标） -->
    <div
      v-show="store.panelVisible"
      ref="panelRef"
      class="ai-panel"
      :style="panelAnimStyle"
      @transitionend="onPanelTransitionEnd"
    >
      <header class="panel-header">
        <button v-if="activeId" class="header-btn" aria-label="返回会话列表" @click="activeId = ''">
          ←
        </button>
        <span class="header-title">{{ activeId ? (activeTitle || '会话') : 'AI 助手' }}</span>
        <button class="header-btn" aria-label="收起" @click="collapse">
          ✕
        </button>
      </header>

      <!-- 会话列表视图 -->
      <div v-if="!activeId" class="conversation-list">
        <div class="list-toolbar">
          <button class="new-chat" @click="showWorkerPicker = !showWorkerPicker">
            + 新会话
          </button>
        </div>
        <div v-if="showWorkerPicker" class="worker-picker">
          <label class="group-toggle">
            <input v-model="groupMode" type="checkbox">
            群聊模式（勾选 2+ 名员工组建群聊，路由派单）
          </label>
          <button
            v-for="worker in availableWorkers"
            :key="worker.id"
            class="worker-option"
            :class="{ picked: groupMode && pickedWorkers.includes(worker.id) }"
            @click="groupMode ? togglePick(worker.id) : startConversation(worker.id)"
          >
            {{ worker.name }}
            <span class="worker-option-desc">{{ worker.roleDesc || 'AI 员工' }}</span>
          </button>
          <button
            v-if="groupMode && pickedWorkers.length >= 2"
            class="group-create"
            @click="createGroup"
          >
            创建群聊（{{ pickedWorkers.length }} 名成员）
          </button>
          <div v-if="availableWorkers.length === 0" class="picker-empty">
            暂无可用员工，请先在「AI员工 → 员工管理」创建。
          </div>
        </div>
        <div v-if="store.conversations.length === 0 && !showWorkerPicker" class="list-empty">
          还没有会话，点上方「+ 新会话」选择 AI 员工开始对话。
        </div>
        <button
          v-for="conversation in store.conversations"
          :key="conversation.id"
          class="conversation-item"
          @click="openConversation(conversation.id)"
        >
          <span class="conversation-avatar">{{ conversation.workerName?.slice(0, 1) ?? 'AI' }}</span>
          <span class="conversation-meta">
            <span class="conversation-title">{{ conversation.title }}</span>
            <span class="conversation-sub">{{ conversation.workerRoleDesc || 'AI 员工' }}</span>
          </span>
          <span class="conversation-time">{{ formatTime(conversation.lastMessageAt) }}</span>
        </button>
      </div>

      <!-- 消息流视图 -->
      <template v-else>
        <div ref="threadRef" class="message-thread">
          <div v-if="store.messages.length === 0 && !store.messagesLoading" class="list-empty">
            发条消息开始对话（轻对话不产生任务；需要执行类工作请到任务中心派单）。
          </div>
          <template v-for="message in store.messages" :key="message.id">
            <div v-if="message.contentType === 2" class="approval-card">
              <div class="approval-title">
                {{ message.content.text }}
              </div>
              <RouterLink
                v-if="message.content.kind === 'code_execution' && message.taskRef"
                :to="{ name: 'AiTaskDetail', params: { id: message.taskRef } }"
                @click="store.closePanel()"
              >
                {{ approvalStatusOf(message) === 0 && canHandleApproval ? '查看完整脚本并审批' : '查看任务详情' }}
              </RouterLink>
              <pre v-else class="approval-body">{{ messageText(message) }}</pre>
              <div
                v-if="canHandleApproval && message.content.kind === 'task_report' && approvalStatusOf(message) === 0"
                class="approval-actions"
              >
                <button class="approval-btn approve" @click="decideApproval(message)">
                  批准
                </button>
                <button class="approval-btn reject" @click="decideApproval(message, false)">
                  拒绝
                </button>
              </div>
              <div v-else-if="approvalStatusOf(message) !== 0" class="approval-state">
                {{ approvalLabels[approvalStatusOf(message)] ?? '状态未知' }}
              </div>
            </div>
            <div v-else class="message-row" :class="`sender-${message.senderType}`">
              <div class="message-bubble" :class="{ 'task-card': message.contentType === 1 }">
                <span v-if="message.contentType === 1" class="task-card-tag">任务</span>
                <pre class="message-text">{{ messageText(message) }}</pre>
              </div>
            </div>
          </template>
        </div>
        <div class="composer">
          <textarea
            v-model="draft"
            class="composer-input"
            rows="2"
            placeholder="发消息给 AI 员工…（Enter 发送，Shift+Enter 换行）"
            :disabled="store.sending"
            @keydown.enter.exact.prevent="submit"
          />
          <button class="composer-send" :disabled="store.sending || !draft.trim()" @click="submit">
            {{ store.sending ? '…' : '发送' }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import { handleAiApprovalApi } from '@/api/ai/approval'
import { createAiConversationApi, createAiGroupConversationApi } from '@/api/ai/chat'
import type { AiChatMessageVO } from '@/api/ai/chat'
import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import { ApiError } from '@/api/http'
import { useAssistantStore, type OrbState } from '@/stores/assistant'
import { useAuthStore } from '@/stores/auth'

const ORB_POS_KEY = 'AI_ORB_POS'

const store = useAssistantStore()
const session = store.session
const authStore = useAuthStore()

const orbRef = ref<HTMLElement>()
const panelRef = ref<HTMLElement>()
const threadRef = ref<HTMLElement>()
const { activeConversationId: activeId } = storeToRefs(store)
const draft = ref('')
const groupMode = ref(false)
const pickedWorkers = ref<string[]>([])
watch(activeId, () => { draft.value = '' })
/** 收起动效进行中标记（动画结束才真正隐藏面板） */
const collapsing = ref(false)
const panelAnimStyle = ref<Record<string, string>>({})
const dragging = ref(false)
const showWorkerPicker = ref(false)
const availableWorkers = ref<AiWorkerVO[]>([])

const orbPos = ref<{ x: number, y: number }>(loadOrbPos())

const orbState = computed<OrbState>(() => store.orbState)
const activeTitle = computed(() => store.activeConversation?.title ?? '')
const bubbles = computed(() => store.bubbles)
const orbStyle = computed(() => ({ left: `${orbPos.value.x}px`, top: `${orbPos.value.y}px` }))
/** 气泡层锚点：挂在球体上方 */
const bubbleAnchorStyle = computed(() => ({ left: `${orbPos.value.x - 6}px`, top: `${orbPos.value.y - 8}px`, transform: 'translateY(-100%)' }))

function loadOrbPos(): { x: number, y: number } {
  try {
    const saved = localStorage.getItem(ORB_POS_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as { x: number, y: number }
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y))
        return parsed
    }
  }
  catch {
    // localStorage 不可用时落默认位
  }
  return { x: window.innerWidth - 80, y: window.innerHeight - 96 }
}

function persistOrbPos(): void {
  try {
    localStorage.setItem(ORB_POS_KEY, JSON.stringify(orbPos.value))
  }
  catch {
    // 忽略持久化失败
  }
}

/** 展开：FLIP——面板从球体 rect 过渡到目标 rect */
async function expand(conversationId?: string): Promise<void> {
  if (dragging.value)
    return
  const orbRect = orbRef.value?.getBoundingClientRect()
  store.openPanel(conversationId ?? activeId.value)
  await nextTick()
  const panelRect = panelRef.value?.getBoundingClientRect()
  if (!orbRect || !panelRect) {
    panelAnimStyle.value = {}
    return
  }
  // 初始：面板对齐球心并缩至球体尺度
  const dx = orbRect.left + orbRect.width / 2 - (panelRect.left + panelRect.width / 2)
  const dy = orbRect.top + orbRect.height / 2 - (panelRect.top + panelRect.height / 2)
  const scale = orbRect.width / panelRect.width
  panelAnimStyle.value = {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    opacity: '0.4',
    transition: 'none',
    borderRadius: '50%',
  }
  await nextTick()
  requestAnimationFrame(() => {
    // 过渡到目标位（CSS transition 接管）
    panelAnimStyle.value = {}
  })
}

/** 收起：面板收缩回球体 rect，动画结束再隐藏面板 */
function collapse(): void {
  const orbRect = orbRef.value?.getBoundingClientRect()
  const panelRect = panelRef.value?.getBoundingClientRect()
  if (!orbRect || !panelRect) {
    store.closePanel()
    return
  }
  const dx = orbRect.left + orbRect.width / 2 - (panelRect.left + panelRect.width / 2)
  const dy = orbRect.top + orbRect.height / 2 - (panelRect.top + panelRect.height / 2)
  const scale = orbRect.width / panelRect.width
  collapsing.value = true
  panelAnimStyle.value = {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    opacity: '0.4',
    borderRadius: '50%',
  }
}

function onPanelTransitionEnd(): void {
  if (!collapsing.value)
    return
  collapsing.value = false
  panelAnimStyle.value = {}
  store.closePanel()
}

async function openConversation(conversationId: string): Promise<void> {
  await store.loadMessages(conversationId)
  scrollThread()
}

async function loadWorkers(): Promise<void> {
  const result = await getAiWorkerPageApi({ pageNo: 1, pageSize: 50, status: true })
  availableWorkers.value = result.list
}

async function startConversation(workerId: string): Promise<void> {
  try {
    const conversation = await createAiConversationApi(workerId)
    if (session !== store.session)
      return
    groupMode.value = false
    pickedWorkers.value = []
    showWorkerPicker.value = false
    await Promise.all([store.loadConversations(), store.loadMessages(conversation.id)])
  }
  catch {
    ElMessage.error('创建会话失败')
  }
}

async function submit(): Promise<void> {
  const text = draft.value.trim()
  if (!text || store.sending || !activeId.value)
    return
  const id = activeId.value
  draft.value = ''
  try {
    await store.sendMessage(id, text)
  }
  catch (err) {
    if (session !== store.session || activeId.value !== id)
      return
    if (!draft.value)
      draft.value = text
    if (err instanceof ApiError && err.code === -1)
      ElMessage.warning('发送状态未确认，请核对会话后重试')
  }
  await nextTick()
  scrollThread()
}

function scrollThread(): void {
  threadRef.value?.scrollTo({ top: threadRef.value.scrollHeight })
}

function messageText(message: AiChatMessageVO): string {
  if (message.contentType === 2) {
    const snapshot = typeof message.content['resultSummary'] === 'string' ? message.content['resultSummary'] : ''
    return snapshot || '（无产出摘要）'
  }
  if (message.contentType === 1) {
    const parts = [message.content['title'], message.content['workerName']]
      .filter(item => typeof item === 'string')
      .join(' · ')
    return parts || '任务已创建'
  }
  return typeof message.content['text'] === 'string' ? message.content['text'] : ''
}

const approvalLabels = ['待审批', '已批准', '已拒绝', '已取消', '已过期']
const canHandleApproval = computed(() => authStore.permissions.includes('ai:approval:handle'))

function approvalStatusOf(message: AiChatMessageVO): number {
  return Number(message.content.approvalStatus ?? -1)
}

async function decideApproval(message: AiChatMessageVO, approve = true): Promise<void> {
  const approvalId = message.content.approvalId
  if (typeof approvalId !== 'string' || message.content.kind !== 'task_report')
    return
  const id = activeId.value
  try {
    await handleAiApprovalApi(approvalId, { action: approve ? 'approve' : 'reject' })
    if (session === store.session)
      ElMessage.success(approve ? '已批准' : '已拒绝')
  }
  catch {
    // 请求层已提示失败，仍需刷新其他窗口可能已处理的审批。
  }
  finally {
    if (session === store.session && activeId.value === id)
      await store.loadMessages(id)
  }
}

function togglePick(workerId: string): void {
  pickedWorkers.value = pickedWorkers.value.includes(workerId)
    ? pickedWorkers.value.filter(item => item !== workerId)
    : [...pickedWorkers.value, workerId]
}

async function createGroup(): Promise<void> {
  try {
    const conversation = await createAiGroupConversationApi('', pickedWorkers.value)
    if (session !== store.session)
      return
    groupMode.value = false
    pickedWorkers.value = []
    showWorkerPicker.value = false
    await Promise.all([store.loadConversations(), store.loadMessages(conversation.id)])
  }
  catch {
    ElMessage.error('创建群聊失败')
  }
}

function formatTime(timestamp: number | null): string {
  if (!timestamp)
    return ''
  const date = new Date(timestamp)
  const now = new Date()
  return date.toDateString() === now.toDateString()
    ? date.toTimeString().slice(0, 5)
    : `${date.getMonth() + 1}/${date.getDate()}`
}

// ---------- 拖拽 ----------
let dragOffset = { x: 0, y: 0 }

function onDragStart(event: PointerEvent): void {
  const rect = orbRef.value?.getBoundingClientRect()
  if (!rect)
    return
  dragOffset = { x: event.clientX - rect.left, y: event.clientY - rect.top }
  dragging.value = false
  const onMove = (moveEvent: PointerEvent) => {
    if (Math.abs(moveEvent.clientX - event.clientX) + Math.abs(moveEvent.clientY - event.clientY) > 4)
      dragging.value = true
    if (!dragging.value)
      return
    const maxX = window.innerWidth - rect.width
    const maxY = window.innerHeight - rect.height
    orbPos.value = {
      x: Math.min(Math.max(8, moveEvent.clientX - dragOffset.x), maxX - 8),
      y: Math.min(Math.max(8, moveEvent.clientY - dragOffset.y), maxY - 8),
    }
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    setTimeout(() => {
      dragging.value = false
    }, 0)
    persistOrbPos()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

onMounted(() => {
  if (authStore.permissions.includes('ai:worker:query'))
    void loadWorkers()
})
</script>

<style scoped>
.ai-assistant-root {
  /* 全局浮层：高于 ElMessageBox(2003+) 与下拉弹层 */
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 3000;
}

.ai-assistant-root > * {
  pointer-events: auto;
}

/* ---------- 悬浮球：三层渐变立体构造 ---------- */
.ai-orb {
  position: absolute;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 30%),
    radial-gradient(circle at 50% 45%, var(--n1-primary, #0e9488) 0%, var(--n1-primary-deep, #0b7a70) 70%, #085f57 100%);
  box-shadow:
    inset 0 -8px 14px rgba(0, 0, 0, 0.32),
    inset 0 4px 8px rgba(255, 255, 255, 0.35),
    0 6px 14px rgba(14, 116, 144, 0.35),
    0 12px 28px rgba(0, 0, 0, 0.18);
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease;
}

.ai-orb:hover {
  transform: translateY(-2px) scale(1.04);
}

.ai-orb:active {
  transform: scale(0.96);
}

.ai-orb.dragging {
  transition: none;
  cursor: grabbing;
}

.orb-icon {
  width: 26px;
  height: 26px;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.25));
}

/* 运行态：外环旋转 */
.orb-ring {
  position: absolute;
  inset: -5px;
  border-radius: 50%;
  background: conic-gradient(from 0deg, transparent 0 240deg, var(--n1-primary-light, #5eead4) 300deg, transparent 360deg);
  mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px));
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px));
  animation: orb-spin 1.6s linear infinite;
}

@keyframes orb-spin {
  to {
    transform: rotate(360deg);
  }
}

.orb-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
  line-height: 20px;
  text-align: center;
  color: #fff;
  background: var(--el-color-danger);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
}

.orb-attention {
  animation: orb-bounce 0.5s ease;
}

@keyframes orb-bounce {
  0%, 100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.12);
  }
}

/* ---------- 气泡通知 ---------- */
.orb-bubbles {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 300px;
}

.orb-bubble {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 13px;
  color: var(--n1-text-primary, #1f2937);
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(12px);
  border: 1px solid var(--n1-border-color, rgba(0, 0, 0, 0.08));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  cursor: pointer;
}

.bubble-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--n1-primary, #0e9488);
}

.bubble-text {
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.bubble-enter-active,
.bubble-leave-active {
  transition: all 0.24s ease;
}

.bubble-enter-from,
.bubble-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.92);
}

/* ---------- 侧边栏面板（玻璃拟态浮层） ---------- */
.ai-panel {
  position: absolute;
  top: 16px;
  right: 16px;
  bottom: 16px;
  width: min(440px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.6);
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.2),
    0 4px 12px rgba(0, 0, 0, 0.08);
  transition:
    transform 0.36s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.3s ease,
    border-radius 0.36s ease;
}

.panel-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.06);
}

.header-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  font-size: 15px;
  color: var(--n1-text-secondary, #6b7280);
}

.header-btn:hover {
  background: rgba(0, 0, 0, 0.06);
}

.header-title {
  flex: 1;
  font-weight: 600;
  font-size: 14px;
}

/* 会话列表 */
.conversation-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.list-toolbar {
  padding: 4px 4px 8px;
}

.new-chat {
  width: 100%;
  padding: 9px;
  border: 1px dashed var(--n1-primary, #0e9488);
  border-radius: 10px;
  background: rgba(14, 116, 144, 0.04);
  color: var(--n1-primary, #0e9488);
  font-size: 13px;
  cursor: pointer;
}

.new-chat:hover {
  background: rgba(14, 116, 144, 0.1);
}

.worker-picker {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 0 8px;
}

.worker-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 12px;
  border: none;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.03);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
}

.worker-option:hover {
  background: rgba(14, 116, 144, 0.1);
}

.worker-option-desc {
  font-size: 11px;
  color: var(--n1-text-secondary, #9ca3af);
}

.picker-empty,
.list-empty {
  padding: 24px 14px;
  text-align: center;
  font-size: 12px;
  color: var(--n1-text-secondary, #9ca3af);
  line-height: 1.8;
}

.conversation-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.conversation-item:hover {
  background: rgba(14, 116, 144, 0.08);
}

.conversation-avatar {
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 15px;
  background:
    radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.6), transparent 40%),
    var(--n1-primary, #0e9488);
}

.conversation-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.conversation-title {
  font-size: 14px;
  font-weight: 500;
}

.conversation-sub {
  font-size: 12px;
  color: var(--n1-text-secondary, #6b7280);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-time {
  flex: none;
  font-size: 11px;
  color: var(--n1-text-secondary, #9ca3af);
}

/* 消息流 */
.message-thread {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.message-row {
  display: flex;
}

.message-row.sender-0 {
  justify-content: flex-end;
}

.message-row.sender-1,
.message-row.sender-2 {
  justify-content: flex-start;
}

.message-row.sender-3 {
  justify-content: center;
}

.message-bubble {
  max-width: 82%;
  padding: 9px 12px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.6;
}

.sender-0 .message-bubble {
  color: #fff;
  background: var(--n1-primary, #0e9488);
  border-bottom-right-radius: 4px;
}

.sender-1 .message-bubble,
.sender-2 .message-bubble {
  color: var(--n1-text-primary, #1f2937);
  background: rgba(14, 116, 144, 0.08);
  border-bottom-left-radius: 4px;
}

.sender-3 .message-bubble {
  color: var(--n1-text-secondary, #9ca3af);
  background: transparent;
  font-size: 12px;
}

.message-text {
  margin: 0;
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 输入区 */
.composer {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
}

.composer-input {
  flex: 1;
  resize: none;
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 13px;
  font-family: inherit;
  background: rgba(255, 255, 255, 0.8);
}

.composer-input:focus {
  outline: none;
  border-color: var(--n1-primary, #0e9488);
}

.composer-send {
  align-self: flex-end;
  padding: 8px 16px;
  border: none;
  border-radius: 10px;
  font-size: 13px;
  color: #fff;
  background: var(--n1-primary, #0e9488);
  cursor: pointer;
}

.composer-send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
