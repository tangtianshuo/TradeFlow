<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 助手全局悬浮球与右侧浮层工作台：立体可拖拽球体（运行旋转光环/未读角标/气泡轮播）+ FLIP 展开收起动效 +
        标准单栏（440px）↔ 宽屏双栏工作台（940px）一键切换 + 跳转独立全屏路由工作台 /ai/workbench
-->
<template>
  <div class="ai-assistant-root">
    <!-- 悬浮球：立体渐变球体 + 状态环 + 未读角标，支持自由拖拽 -->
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
      <span v-if="store.unreadCount > 0" class="orb-badge">
        {{ store.unreadCount > 99 ? '99+' : store.unreadCount }}
      </span>
      <svg
        class="orb-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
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
import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'

import { useAssistantStore, type OrbState } from '@/stores/assistant'

import AiChatWorkspace from './AiChatWorkspace.vue'

const ORB_POS_KEY = 'AI_ORB_POS'

const router = useRouter()
const store = useAssistantStore()
const { activeConversationId: activeId } = storeToRefs(store)

const orbRef = ref<HTMLElement>()
const panelRef = ref<HTMLElement>()
const collapsing = ref(false)
const panelAnimStyle = ref<Record<string, string>>({})
const dragging = ref(false)
const orbPos = ref<{ x: number, y: number }>(loadOrbPos())

const orbState = computed<OrbState>(() => store.orbState)
const activeTitle = computed(() => store.activeConversation?.title ?? '')
const bubbles = computed(() => store.bubbles)
const orbStyle = computed(() => ({ left: `${orbPos.value.x}px`, top: `${orbPos.value.y}px` }))
const bubbleAnchorStyle = computed(() => ({
  left: `${orbPos.value.x - 6}px`,
  top: `${orbPos.value.y - 8}px`,
  transform: 'translateY(-100%)',
}))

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
    // localStorage 不可用时落右下默认位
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
  width: 54px;
  height: 54px;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-white);
  background: radial-gradient(
    circle at 32% 28%,
    var(--n1-color-primary-hover) 0%,
    var(--n1-color-primary) 58%,
    var(--n1-color-primary-active) 100%
  );
  border: 2px solid var(--n1-card-bg);
  box-shadow: var(--n1-shadow-popup);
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
  width: 25px;
  height: 25px;
}

.orb-ring {
  position: absolute;
  inset: -5px;
  border-radius: 50%;
  background: conic-gradient(
    from 0deg,
    transparent 0 230deg,
    var(--n1-color-primary) 305deg,
    transparent 360deg
  );
  mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), var(--el-color-white) calc(100% - 3px));
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), var(--el-color-white) calc(100% - 3px));
  animation: orb-spin 1.5s linear infinite;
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
  color: var(--el-color-white);
  background: var(--el-color-danger);
  box-shadow: var(--n1-card-shadow);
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
