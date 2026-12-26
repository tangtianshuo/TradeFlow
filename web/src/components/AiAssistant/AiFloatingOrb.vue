<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 助手全局悬浮球与右侧浮层工作台：可拖拽青碧猫耳助手（运行旋转光环/未读角标/气泡轮播）+ FLIP 展开收起动效 +
        标准单栏（440px）↔ 宽屏双栏工作台（940px）一键切换 + 跳转独立全屏路由工作台 /ai/workbench
-->
<template>
  <div class="ai-assistant-root">
    <!-- 悬浮球：青碧猫耳助手 + 状态环 + 未读角标，支持自由拖拽 -->
    <div
      v-show="!store.panelVisible"
      ref="orbRef"
      class="ai-orb"
      :class="[`orb-${orbState}`, { dragging }]"
      :style="orbStyle"
      role="button"
      aria-label="AI 助手"
      tabindex="0"
      @keydown.enter.prevent="expand()"
      @keydown.space.prevent="expand()"
      @click="expand()"
      @pointerdown="onDragStart"
    >
      <span v-if="orbState === 'running'" class="orb-ring" :class="{ 'has-thought': expression === 'curious' }" />
      <AiOrbAvatar v-if="!store.panelVisible" :state="expression" />
      <span v-if="store.unreadCount > 0" class="orb-badge">
        {{ store.unreadCount > 99 ? '99+' : store.unreadCount }}
      </span>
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

    <!-- 侧边栏浮层工作台（FLIP 动效目标，支持 440px 标准抽屉与 940px 宽屏双栏） -->
    <div
      v-show="store.panelVisible"
      ref="panelRef"
      class="ai-panel"
      :class="{ 'is-wide': store.wideMode }"
      :style="panelAnimStyle"
      @transitionend="onPanelTransitionEnd"
    >
      <header class="panel-header">
        <button
          v-if="!store.wideMode && activeId"
          type="button"
          class="header-icon-btn"
          aria-label="返回会话列表"
          @click="activeId = ''"
        >
          ←
        </button>
        <span class="header-title">
          {{ !store.wideMode && activeId ? (activeTitle || 'AI 会话') : 'AI 智能工作台' }}
        </span>

        <div class="header-actions">
          <button
            type="button"
            class="header-pill-btn"
            :title="store.wideMode ? '切换为标准紧凑侧栏 (440px)' : '切换为宽屏双栏工作台 (960px)'"
            @click="store.toggleWideMode()"
          >
            {{ store.wideMode ? '标准' : '宽屏' }}
          </button>
          <button
            type="button"
            class="header-pill-btn"
            title="打开独立菜单全屏工作台"
            @click="openFullscreenWorkbench"
          >
            全屏工作台 ↗
          </button>
          <button
            type="button"
            class="header-icon-btn"
            aria-label="收起"
            @click="collapse"
          >
            ✕
          </button>
        </div>
      </header>

      <AiChatWorkspace
        :mode="store.wideMode ? 'split' : 'compact'"
        @navigate="store.closePanel()"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { useAssistantStore, type OrbExpression, type OrbState } from '@/stores/assistant'

import AiChatWorkspace from './AiChatWorkspace.vue'
import AiOrbAvatar from './AiOrbAvatar.vue'

const ORB_POS_KEY = 'AI_ORB_POS'
const ORB_SIZE = 54

const router = useRouter()
const store = useAssistantStore()
const { activeConversationId: activeId } = storeToRefs(store)

const orbRef = ref<HTMLElement>()
const panelRef = ref<HTMLElement>()
const collapsing = ref(false)
const panelAnimStyle = ref<Record<string, string>>({})
const dragging = ref(false)
const orbPos = ref<{ x: number, y: number }>(loadOrbPos())

// 成功反馈不占用会话状态，也不会遮盖下一次执行。
const celebrating = ref(false)
const orbState = computed<OrbState | 'done'>(() =>
  celebrating.value && store.orbState !== 'running' ? 'done' : store.orbState,
)
watch(() => store.orbCompletionSeq, (seq, _, onCleanup) => {
  if (!seq)
    return
  celebrating.value = true
  const timer = setTimeout(() => { celebrating.value = false }, 2400)
  onCleanup(() => clearTimeout(timer))
})
watch(() => store.orbState, (state) => {
  if (state === 'running')
    celebrating.value = false
})

// 只有缺少具体进度的等待阶段才轮换。收到工作流事件、展开或卸载时立即停止。
const pondering = ref(false)
watch(() => !store.panelVisible && store.orbActivity === 'waiting', (waiting, _, onCleanup) => {
  pondering.value = false
  if (!waiting || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    return
  const timer = setInterval(() => { pondering.value = !pondering.value }, 3200)
  onCleanup(() => clearInterval(timer))
}, { immediate: true })

const expression = computed<OrbExpression>(() => {
  const state = orbState.value
  if (state !== 'running')
    return state
  switch (store.orbActivity) {
    case 'tool': return 'inspect'
    case 'reasoning': return 'deep'
    case 'waiting': return pondering.value ? 'deep' : 'curious'
    default: return 'curious'
  }
})

const activeTitle = computed(() => store.activeConversation?.title ?? '')
const bubbles = computed(() => store.bubbles)
const orbStyle = computed(() => ({ left: `${orbPos.value.x}px`, top: `${orbPos.value.y}px` }))
const bubbleAnchorStyle = computed(() => ({
  left: `${Math.max(8, Math.min(orbPos.value.x - 6, window.innerWidth - 308))}px`,
  top: `${orbPos.value.y - 8}px`,
  transform: 'translateY(-100%)',
}))

function clampPosition(x: number, y: number) {
  return {
    x: Math.max(8, Math.min(x, window.innerWidth - ORB_SIZE - 8)),
    y: Math.max(8, Math.min(y, window.innerHeight - ORB_SIZE - 8)),
  }
}

function fitWindow() {
  orbPos.value = clampPosition(orbPos.value.x, orbPos.value.y)
}

onMounted(() => window.addEventListener('resize', fitWindow))
onBeforeUnmount(() => window.removeEventListener('resize', fitWindow))

function loadOrbPos(): { x: number, y: number } {
  try {
    const saved = localStorage.getItem(ORB_POS_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as { x: number, y: number }
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y))
        return clampPosition(parsed.x, parsed.y)
    }
  }
  catch {
    // localStorage 不可用时落右下默认位
  }
  return clampPosition(window.innerWidth - 80, window.innerHeight - 96)
}

function persistOrbPos(): void {
  try {
    localStorage.setItem(ORB_POS_KEY, JSON.stringify(orbPos.value))
  }
  catch {
    // 忽略持久化失败
  }
}

/** 展开：FLIP——面板从球体 rect 平滑过渡到目标浮层 */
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
    panelAnimStyle.value = {}
  })
}

/** 收起：面板收缩回球体中心，动画结束隐藏面板 */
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

function onPanelTransitionEnd(event: TransitionEvent): void {
  if (!collapsing.value || event.target !== panelRef.value)
    return
  collapsing.value = false
  panelAnimStyle.value = {}
  store.closePanel()
}

function openFullscreenWorkbench(): void {
  collapsing.value = false
  panelAnimStyle.value = {}
  store.closePanel()
  void router.push('/ai/workbench')
}

// ---------- 拖拽球体 ----------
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
    orbPos.value = clampPosition(moveEvent.clientX - dragOffset.x, moveEvent.clientY - dragOffset.y)
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    setTimeout(() => {
      dragging.value = false
    }, 0)
    persistOrbPos()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}
</script>

<style scoped>
.ai-assistant-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 3000;
}

.ai-assistant-root > * {
  pointer-events: auto;
}

/* ---------- 悬浮球 ---------- */
.ai-orb {
  position: absolute;
  width: v-bind('ORB_SIZE + "px"');
  height: v-bind('ORB_SIZE + "px"');
  border-radius: 46%;
  cursor: pointer;
  user-select: none;
  touch-action: none;
  transition: transform 0.18s ease;
}

.ai-orb:focus-visible {
  outline: 2px solid var(--n1-color-primary);
  outline-offset: 4px;
}

.ai-orb:hover {
  transform: scale(1.035);
}

.ai-orb:active {
  transform: scale(0.96);
}

.ai-orb.dragging {
  transition: none;
  transform: none;
  cursor: grabbing;
}

.orb-ring {
  position: absolute;
  inset: -4px;
  pointer-events: none;
  border: 2px solid var(--n1-color-primary-bg-light);
  border-radius: 50%;
}

.orb-ring.has-thought {
  mask-image: conic-gradient(black 0deg 307deg, transparent 308deg 338deg, black 339deg);
}

.orb-ring::after {
  content: '';
  position: absolute;
  inset: -2px;
  border: 2px solid transparent;
  border-top-color: var(--n1-color-primary);
  border-radius: 50%;
  animation: orb-spin 1.35s linear infinite;
}

@keyframes orb-spin {
  to {
    transform: rotate(360deg);
  }
}

.orb-badge {
  position: absolute;
  top: -3px;
  right: -4px;
  pointer-events: none;
  border: 2px solid var(--n1-card-bg);
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
  color: var(--el-color-white);
  background: var(--el-color-danger);
  box-shadow: var(--n1-card-shadow);
}

/* 给右上角的灯泡留出空间。 */
.orb-done .orb-badge {
  right: auto;
  left: -4px;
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

@media (prefers-reduced-motion: reduce) {
  .ai-orb, .orb-ring::after {
    animation: none;
    transition: none;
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
  border-radius: var(--n1-radius);
  font-size: 13px;
  color: var(--n1-text-1);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-shadow-popup);
  cursor: pointer;
}

.bubble-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--n1-color-primary);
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

/* ---------- 右侧浮层面板（440px ↔ 960px） ---------- */
.ai-panel {
  position: absolute;
  top: 14px;
  right: 14px;
  bottom: 14px;
  width: min(440px, calc(100vw - 28px));
  display: flex;
  flex-direction: column;
  border-radius: var(--n1-radius);
  overflow: hidden;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-shadow-popup);
  transition:
    width 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.28s ease,
    border-radius 0.34s ease;
}

.ai-panel.is-wide {
  width: min(960px, calc(100vw - 28px));
}

.panel-header {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--n1-card-bg);
  border-bottom: 1px solid var(--n1-divider);
}

.header-title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  font-size: 14px;
  color: var(--n1-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}

.header-pill-btn {
  padding: 3px 9px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.header-pill-btn:hover {
  border-color: var(--n1-color-primary);
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.header-icon-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--n1-radius-small);
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  color: var(--n1-text-2);
}

.header-icon-btn:hover {
  background: var(--n1-fill-hover);
  color: var(--n1-text-1);
}
</style>
