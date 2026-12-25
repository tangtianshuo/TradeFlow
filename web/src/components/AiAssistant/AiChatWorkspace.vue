<!--
  作者: Void
  创建: 2026-12-25

  描述: AI 核心对话工作台（悬浮紧凑单栏 / 宽屏双栏 / 独立路由全屏工作台三态共用）：
        包含会话与员工选择器、深度思考与工具轨迹时间轴、安全 GFM Markdown 渲染、6 类结构化业务卡片、
        多模态文件上传（点击/拖拽/剪贴板粘贴）及会话内一键派单双模式发送栏
-->
<template>
  <div
    class="ai-chat-workspace"
    :class="[`mode-${mode}`]"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDropFiles"
  >
    <!-- 拖拽文件高亮蒙层 -->
    <div v-if="dragActive && activeId" class="drop-overlay">
      <div class="drop-overlay-box">
        <svg
          class="drop-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
        >
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        <div class="drop-title">
          松开鼠标上传并解析文件
        </div>
        <div class="drop-sub">
          支持 Excel / CSV / TSV / PDF / Markdown / JSON / YAML 与 PNG / JPG / WebP 图片
        </div>
      </div>
    </div>

    <!-- 左侧栏：会话列表与新建单聊/群聊（宽屏双栏与全屏页常驻；紧凑抽屉仅在未选会话时显示） -->
    <aside
      v-if="showSidebar"
      class="workspace-sidebar"
    >
      <div class="sidebar-toolbar">
        <button
          type="button"
          class="new-chat-btn"
          @click="toggleWorkerPicker"
        >
          {{ showWorkerPicker ? '收起员工选择' : '+ 新建对话 / 群聊' }}
        </button>
      </div>

      <div v-if="showWorkerPicker" class="worker-picker">
        <label class="group-toggle">
          <input v-model="groupMode" type="checkbox">
          <span>群聊模式（勾选 2+ 名员工组建协同群聊）</span>
        </label>
        <button
          v-for="worker in availableWorkers"
          :key="worker.id"
          type="button"
          class="worker-option"
          :class="{ picked: groupMode && pickedWorkers.includes(worker.id) }"
          @click="groupMode ? togglePick(worker.id) : startConversation(worker.id)"
        >
          <span class="worker-option-name">{{ worker.name }}</span>
          <span class="worker-option-desc">{{ worker.roleDesc || 'AI 员工' }}</span>
        </button>
        <button
          v-if="groupMode && pickedWorkers.length >= 2"
          type="button"
          class="group-create-btn"
          @click="createGroup"
        >
          创建群聊（{{ pickedWorkers.length }} 名成员）
        </button>
        <div v-if="availableWorkers.length === 0" class="empty-hint">
          暂无可用 AI 员工，请先在「AI员工 → 员工管理」创建并启用。
        </div>
      </div>

      <div class="conversation-scroll">
        <div
          v-if="store.conversations.length === 0 && !showWorkerPicker"
          class="empty-hint"
        >
          还没有对话记录，点击上方「+ 新建对话」选择一名 AI 员工开始协作。
        </div>
        <button
          v-for="conversation in store.conversations"
          :key="conversation.id"
          type="button"
          class="conversation-item"
          :class="{ active: conversation.id === activeId }"
          @click="openConversation(conversation.id)"
        >
          <span class="conversation-avatar">
            {{ conversation.workerName?.slice(0, 1) ?? 'AI' }}
          </span>
          <span class="conversation-meta">
            <span class="conversation-title">{{ conversation.title }}</span>
            <span class="conversation-sub">{{ conversation.workerRoleDesc || (conversation.type === 2 ? '多员工协同群聊' : 'AI 员工') }}</span>
          </span>
          <span class="conversation-time">{{ formatTime(conversation.lastMessageAt) }}</span>
        </button>
      </div>
    </aside>

    <!-- 右侧主工作区：消息流 + 多模态输入台 -->
    <main v-if="showStage" class="workspace-stage">
      <!-- 双栏/全屏模式下的会话信息顶栏 -->
      <header v-if="mode !== 'compact' && activeConversation" class="stage-header">
        <div class="stage-title-wrap">
          <span class="stage-avatar">{{ activeConversation.workerName?.slice(0, 1) ?? 'AI' }}</span>
          <div class="stage-title-meta">
            <span class="stage-title">{{ activeConversation.title }}</span>
            <span class="stage-sub">{{ activeConversation.workerRoleDesc || '支持思维链流式推理 · 多模态文档/图片解析 · 会话内直派任务' }}</span>
          </div>
        </div>
        <div class="stage-status-pills">
          <span v-if="isCurrentStreaming" class="live-pill">
            <span class="live-dot" />
            流式推理中
          </span>
          <span v-else class="ready-pill">DeepSeek 多模态就绪</span>
        </div>
      </header>

      <!-- 未选中任何会话时的空态引导（双栏/全屏模式） -->
      <div v-if="!activeId" class="stage-placeholder">
        <div class="placeholder-card">
          <div class="placeholder-title">
            选择或新建一个 AI 员工会话
          </div>
          <div class="placeholder-desc">
            支持实时流式思维链与工具调用观测、拖拽上传 Excel / CSV / PDF / 图片自动解析，以及在对话内一键派发后台执行任务。
          </div>
          <button
            type="button"
            class="new-chat-btn placeholder-btn"
            @click="openNewChatFromPlaceholder"
          >
            + 立即发起新对话
          </button>
        </div>
      </div>

      <!-- 激活会话的消息流与输入栏 -->
      <template v-else>
        <div ref="threadRef" class="message-thread">
          <div
            v-if="store.messages.length === 0 && !store.messagesLoading && !isCurrentStreaming"
            class="welcome-panel"
          >
            <div class="welcome-title">
              你好，我是 {{ activeConversation?.workerName || 'AI 运营专员' }}
            </div>
            <div class="welcome-desc">
              你可以直接询问站群运维状态、查询商品规格、拖拽 Excel/PDF/图片让我解析，或点击下方「派单执行」将写库任务交由后台执行并在此实时追踪进度。
            </div>
          </div>

          <!-- 历史与已落库消息列表 -->
          <template v-for="message in store.messages" :key="message.id">
            <!-- 审批卡片（contentType === 2） -->
            <div v-if="message.contentType === 2" class="approval-card">
              <div class="approval-head">
                <span class="approval-badge">待办审批</span>
                <span class="approval-title">{{ message.content.text }}</span>
              </div>
              <RouterLink
                v-if="message.content.kind === 'code_execution' && message.taskRef"
                class="approval-link"
                :to="{ name: 'AiTaskDetail', params: { id: message.taskRef } }"
                @click="emit('navigate')"
              >
                {{ approvalStatusOf(message) === 0 && canHandleApproval ? '查看完整脚本并审批 ↗' : '查看任务详情 ↗' }}
              </RouterLink>
              <pre v-else class="approval-body">{{ approvalSummaryText(message) }}</pre>
              <div
                v-if="canHandleApproval && message.content.kind === 'task_report' && approvalStatusOf(message) === 0"
                class="approval-actions"
              >
                <button
                  type="button"
                  class="approval-btn approve"
                  @click="decideApproval(message, true)"
                >
                  批准执行
                </button>
                <button
                  type="button"
                  class="approval-btn reject"
                  @click="decideApproval(message, false)"
                >
                  拒绝
                </button>
              </div>
              <div v-else-if="approvalStatusOf(message) !== 0" class="approval-state">
                {{ approvalLabels[approvalStatusOf(message)] ?? '已处理' }}
              </div>
            </div>

            <!-- 后台执行任务进度卡（contentType === 1） -->
            <div v-else-if="message.contentType === 1" class="message-row sender-1">
              <AiTaskCard :message="message" @navigate="emit('navigate')" />
            </div>

            <!-- 系统通知消息（senderType === 3） -->
            <div v-else-if="message.senderType === 3" class="message-row sender-3">
              <span class="system-notice">{{ messageText(message) }}</span>
            </div>

            <!-- 用户消息（senderType === 0） -->
            <div v-else-if="message.senderType === 0" class="message-row sender-0">
              <div class="user-message-stack">
                <div v-if="extractUserAttachments(message).length" class="user-attachments">
                  <div
                    v-for="att in extractUserAttachments(message)"
                    :key="att.id"
                    class="user-att-chip"
                  >
                    <img
                      v-if="att.kind === 'image' && att.previewDataUrl"
                      :src="att.previewDataUrl"
                      :alt="att.fileName"
                      class="user-att-thumb"
                    >
                    <div class="user-att-info">
                      <span class="user-att-name">{{ att.fileName }}</span>
                      <span class="user-att-meta">{{ att.summary || formatBytes(att.size) }}</span>
                    </div>
                  </div>
                </div>
                <div v-if="messageText(message)" class="message-bubble user-bubble">
                  <pre class="user-plain-text">{{ messageText(message) }}</pre>
                </div>
                <AiTypedCards
                  v-if="extractTypedCards(message).length"
                  :cards="extractTypedCards(message)"
                  @dispatch="handleCardQuickDispatch"
                  @navigate="emit('navigate')"
                  @open-worker="handleOpenCreatedWorker"
                />
              </div>
            </div>

            <!-- AI 员工 / 路由回复消息（senderType === 1 | 2） -->
            <div v-else class="message-row sender-1">
              <div class="assistant-message-stack">
                <!-- 折叠思维链与工具调用轨迹 -->
                <div v-if="hasTrace(message)" class="trace-panel">
                  <button
                    type="button"
                    class="trace-header"
                    @click="toggleTrace(message.id)"
                  >
                    <span class="trace-indicator is-done">✓</span>
                    <span class="trace-title">
                      深度思考与工具轨迹{{ extractSteps(message).length ? `（${extractSteps(message).length} 步）` : '' }}
                    </span>
                    <span class="trace-toggle-text">
                      {{ isTraceExpanded(message.id) ? '收起 ▴' : '展开 ▾' }}
                    </span>
                  </button>
                  <div v-if="isTraceExpanded(message.id)" class="trace-body">
                    <div v-if="extractReasoning(message)" class="reasoning-block">
                      {{ extractReasoning(message) }}
                    </div>
                    <div v-if="extractSteps(message).length" class="steps-timeline">
                      <div
                        v-for="step in extractSteps(message)"
                        :key="step.stepId"
                        class="step-row"
                      >
                        <span class="step-icon" :class="`is-${step.status}`">
                          {{ step.status === 'error' ? '✕' : '✓' }}
                        </span>
                        <div class="step-main">
                          <div class="step-head">
                            <span class="step-label">{{ step.label || step.tool }}</span>
                            <code class="step-tool">{{ step.tool }}</code>
                            <span v-if="step.durationMs !== undefined" class="step-duration">
                              {{ step.durationMs }}ms
                            </span>
                          </div>
                          <div v-if="step.argsSummary" class="step-sub">
                            参数：{{ step.argsSummary }}
                          </div>
                          <div v-if="step.resultSummary" class="step-sub">
                            结果：{{ step.resultSummary }}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Markdown 正文 -->
                <div v-if="messageText(message)" class="message-bubble assistant-bubble">
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <div class="ai-markdown-body" v-html="renderSafeMarkdown(messageText(message))" />
                </div>

                <!-- 结构化业务卡片组 -->
                <AiTypedCards
                  v-if="extractTypedCards(message).length"
                  :cards="extractTypedCards(message)"
                  @dispatch="handleCardQuickDispatch"
                  @navigate="emit('navigate')"
                  @open-worker="handleOpenCreatedWorker"
                />
              </div>
            </div>
          </template>

          <!-- 正在流式生成中的实时消息卡片（默认展开深度思考与工具轨迹 + 闪烁光标） -->
          <div v-if="isCurrentStreaming && store.streamingState" class="message-row sender-1">
            <div class="assistant-message-stack">
              <div
                v-if="store.streamingState.reasoning || store.streamingState.steps.length"
                class="trace-panel is-streaming"
              >
                <button
                  type="button"
                  class="trace-header"
                  @click="liveTraceCollapsed = !liveTraceCollapsed"
                >
                  <span class="trace-indicator is-running" />
                  <span class="trace-title">
                    深度思考与工具轨迹{{ store.streamingState.steps.length ? `（${store.streamingState.steps.length} 步）` : '（思考中…）' }}
                  </span>
                  <span class="trace-toggle-text">
                    {{ liveTraceCollapsed ? '展开 ▾' : '收起 ▴' }}
                  </span>
                </button>
                <div v-if="!liveTraceCollapsed" class="trace-body">
                  <div v-if="store.streamingState.reasoning" class="reasoning-block">
                    {{ store.streamingState.reasoning }}
                  </div>
                  <div v-if="store.streamingState.steps.length" class="steps-timeline">
                    <div
                      v-for="step in store.streamingState.steps"
                      :key="step.stepId"
                      class="step-row"
                    >
                      <span class="step-icon" :class="`is-${step.status}`">
                        <template v-if="step.status === 'done'">
                          ✓
                        </template>
                        <template v-else-if="step.status === 'error'">
                          ✕
                        </template>
                        <span v-else class="mini-pulse" />
                      </span>
                      <div class="step-main">
                        <div class="step-head">
                          <span class="step-label">{{ step.label || step.tool }}</span>
                          <code class="step-tool">{{ step.tool }}</code>
                          <span v-if="step.durationMs !== undefined" class="step-duration">
                            {{ step.durationMs }}ms
                          </span>
                          <span v-else class="step-running-tag">执行中…</span>
                        </div>
                        <div v-if="step.argsSummary" class="step-sub">
                          参数：{{ step.argsSummary }}
                        </div>
                        <div v-if="step.resultSummary" class="step-sub">
                          结果：{{ step.resultSummary }}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="message-bubble assistant-bubble">
                <template v-if="store.streamingState.text">
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <div class="ai-markdown-body is-streaming" v-html="renderSafeMarkdown(store.streamingState.text)" />
                </template>
                <div v-else class="waiting-placeholder">
                  <span>正在组织回复</span>
                  <span class="stream-cursor" />
                </div>
              </div>

              <AiTypedCards
                v-if="store.streamingState.cards.length"
                :cards="store.streamingState.cards"
                @dispatch="handleCardQuickDispatch"
                @navigate="emit('navigate')"
                @open-worker="handleOpenCreatedWorker"
              />
            </div>
          </div>
        </div>

        <!-- 底部多模态输入台 -->
        <div class="composer-shell">
          <!-- 快捷场景胶囊条 -->
          <div class="quick-capsules">
            <button
              v-for="preset in quickPresets"
              :key="preset.label"
              type="button"
              class="capsule-btn"
              :disabled="store.sending"
              @click="applyQuickPreset(preset)"
            >
              {{ preset.label }}
            </button>
          </div>

          <!-- 待发送附件解析预览条 -->
          <div v-if="pendingAttachments.length" class="pending-attachments">
            <div
              v-for="item in pendingAttachments"
              :key="item.localId"
              class="pending-att-card"
              :class="`is-${item.status}`"
            >
              <img
                v-if="item.parsed?.kind === 'image' && item.parsed.previewDataUrl"
                :src="item.parsed.previewDataUrl"
                :alt="item.fileName"
                class="pending-thumb"
              >
              <div class="pending-info">
                <div class="pending-name">
                  {{ item.fileName }}
                </div>
                <div class="pending-sub">
                  <template v-if="item.status === 'parsing'">
                    正在上传并解析结构…
                  </template>
                  <template v-else-if="item.status === 'error'">
                    {{ item.errorMsg || '解析失败' }}
                  </template>
                  <template v-else-if="item.parsed">
                    {{ formatPendingSummary(item.parsed) }}
                  </template>
                </div>
              </div>
              <button
                type="button"
                class="pending-remove"
                aria-label="移除附件"
                @click="removePendingAttachment(item.localId)"
              >
                ×
              </button>
            </div>
          </div>

          <!-- 输入与发送控制行 -->
          <div class="composer-box">
            <input
              ref="fileInputRef"
              type="file"
              class="hidden-file-input"
              multiple
              :accept="ACCEPTED_FILE_EXTS"
              @change="onFileInputChange"
            >
            <el-tooltip
              content="上传 Excel / CSV / PDF / 文档 / 图片（亦支持拖拽文件到面板或 Ctrl/Cmd+V 粘贴截图）"
              placement="top"
            >
              <button
                type="button"
                class="attach-btn"
                aria-label="上传附件"
                :disabled="store.sending"
                @click="triggerFileSelect"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
            </el-tooltip>

            <textarea
              v-model="draft"
              class="composer-input"
              rows="2"
              placeholder="输入问题或拖入规格表/PDF/图片…（Enter 流式发送，Shift+Enter 换行）"
              :disabled="store.sending && !isCurrentStreaming"
              @keydown.enter.exact.prevent="submitStreamChat"
              @paste="onComposerPaste"
            />

            <div class="composer-actions">
              <button
                v-if="isCurrentStreaming"
                type="button"
                class="action-btn stop-btn"
                @click="store.stopStreaming()"
              >
                停止
              </button>
              <button
                v-else
                type="button"
                class="action-btn send-btn"
                :disabled="!canSubmit"
                @click="submitStreamChat"
              >
                发送
              </button>

              <el-tooltip
                content="涉及新增/修改商品规格、上架、改轮播图等写库任务，点击直接派发后台任务并在对话内追踪进度"
                placement="top"
              >
                <button
                  type="button"
                  class="action-btn dispatch-btn"
                  :disabled="store.sending || hasParsingAttachment || (!draft.trim() && readyAttachments.length === 0)"
                  @click="submitDispatchTask()"
                >
                  派单执行
                </button>
              </el-tooltip>
            </div>
          </div>
        </div>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'

import { handleAiApprovalApi } from '@/api/ai/approval'
import type {
  AiChatMessageVO,
  AiParsedAttachmentVo,
  AiToolStepItem,
  AiTypedCard,
} from '@/api/ai/chat'
import {
  createAiConversationApi,
  createAiGroupConversationApi,
  parseAiAttachmentApi,
} from '@/api/ai/chat'
import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import { ApiError } from '@/api/http'
import { useAssistantStore } from '@/stores/assistant'
import { useAuthStore } from '@/stores/auth'
import { renderSafeMarkdown } from '@/utils/ai-markdown'

import AiTaskCard from './AiTaskCard.vue'
import AiTypedCards from './AiTypedCards.vue'

interface PendingAttachmentItem {
  localId: string
  fileName: string
  size: number
  status: 'parsing' | 'ready' | 'error'
  parsed?: AiParsedAttachmentVo
  errorMsg?: string
}

interface QuickPresetItem {
  label: string
  prompt: string
  needAttachmentHint?: boolean
}

const ACCEPTED_FILE_EXTS = '.xlsx,.csv,.tsv,.pdf,.txt,.md,.json,.yaml,.yml,.png,.jpg,.jpeg,.webp'

const props = withDefaults(
  defineProps<{
    /** compact=440px 单栏切换；split=940px 双栏抽屉；fullscreen=/ai/workbench 全屏页 */
    mode?: 'compact' | 'split' | 'fullscreen'
  }>(),
  {
    mode: 'compact',
  },
)

const emit = defineEmits<{
  navigate: [path?: string]
}>()

const store = useAssistantStore()
const authStore = useAuthStore()
const { activeConversationId: activeId, activeConversation } = storeToRefs(store)

const threadRef = ref<HTMLElement>()
const fileInputRef = ref<HTMLInputElement>()
const draft = ref('')
const showWorkerPicker = ref(false)
const groupMode = ref(false)
const pickedWorkers = ref<string[]>([])
const availableWorkers = ref<AiWorkerVO[]>([])

const pendingAttachments = ref<PendingAttachmentItem[]>([])
const expandedTraces = reactive(new Set<string>())
const liveTraceCollapsed = ref(false)
const dragDepth = ref(0)

const defaultQuickPresets: QuickPresetItem[] = [
  {
    label: '巡检双站与队列',
    prompt: '请巡检 poenyhome 与 safetybackpack 双站运维健康状态，并诊断 Outbox 异步任务队列是否存在异常积压。',
  },
  {
    label: '生成保温杯站预览链接',
    prompt: '请对保温杯独立站（poenyhome）执行发布前联检，并生成 30 分钟受控草稿预览链接。',
  },
  {
    label: '解析附件并派单上架',
    prompt: '请解析我上传的附件规格数据，核对核心技术参数后整理上架方案。',
    needAttachmentHint: true,
  },
]

const architectQuickPresets: QuickPresetItem[] = [
  {
    label: '定制询盘背调与跟单员工',
    prompt: '我想定制一名专门负责外贸新询盘客户背调、历史订单核查与回复草稿撰写的 AI 员工，请通过 Grill 追问帮我明确需求并创建。',
  },
  {
    label: '定制潜客线索猎手员工',
    prompt: '我想定制一名负责从获客中心筛选高价值潜客证据并评估市场匹配的 AI 员工，请开始 Grill 追问。',
  },
  {
    label: '盘点现有员工与技能库',
    prompt: '请先盘点当前平台已有的 AI 员工、可复用技能包与全部可用工具清单。',
  },
]

const quickPresets = computed<QuickPresetItem[]>(() => {
  const title = `${activeConversation.value?.workerName ?? ''} ${activeConversation.value?.title ?? ''}`
  return /架构师|造人|面试|HR/i.test(title) ? architectQuickPresets : defaultQuickPresets
})

const approvalLabels = ['待审批', '已批准', '已拒绝', '已取消', '已过期']

const showSidebar = computed(() => props.mode !== 'compact' || !activeId.value)
const showStage = computed(() => props.mode !== 'compact' || Boolean(activeId.value))
const canHandleApproval = computed(() => authStore.permissions.includes('ai:approval:handle'))

const isCurrentStreaming = computed(() => (
  Boolean(store.streamingState?.active && store.streamingState.conversationId === activeId.value)
))

const hasParsingAttachment = computed(() => pendingAttachments.value.some(item => item.status === 'parsing'))
const readyAttachments = computed<AiParsedAttachmentVo[]>(() => (
  pendingAttachments.value
    .filter((item): item is PendingAttachmentItem & { parsed: AiParsedAttachmentVo } => item.status === 'ready' && Boolean(item.parsed))
    .map(item => item.parsed)
))

const canSubmit = computed(() => (
  Boolean(activeId.value)
  && !store.sending
  && !hasParsingAttachment.value
  && (Boolean(draft.value.trim()) || readyAttachments.value.length > 0)
))

const dragActive = computed(() => dragDepth.value > 0)

watch(activeId, () => {
  draft.value = ''
  pendingAttachments.value = []
  dragDepth.value = 0
  liveTraceCollapsed.value = false
  void nextTick(scrollThreadToBottom)
})

// 流式增量输出期间自动滚到底部，保证丝滑阅读
watch(
  () => [
    store.messages.length,
    store.streamingState?.reasoning.length ?? 0,
    store.streamingState?.text.length ?? 0,
    store.streamingState?.steps.length ?? 0,
    store.streamingState?.cards.length ?? 0,
  ],
  () => {
    void nextTick(scrollThreadToBottom)
  },
)

function scrollThreadToBottom(): void {
  const el = threadRef.value
  if (!el)
    return
  el.scrollTop = el.scrollHeight
}

async function loadWorkers(): Promise<void> {
  if (!authStore.permissions.includes('ai:worker:query'))
    return
  try {
    const result = await getAiWorkerPageApi({ pageNo: 1, pageSize: 50, status: true })
    availableWorkers.value = result.list
  }
  catch {
    // 忽略静默加载异常
  }
}

function toggleWorkerPicker(): void {
  showWorkerPicker.value = !showWorkerPicker.value
  if (showWorkerPicker.value && availableWorkers.value.length === 0)
    void loadWorkers()
}

function openNewChatFromPlaceholder(): void {
  showWorkerPicker.value = true
  if (availableWorkers.value.length === 0)
    void loadWorkers()
}

async function openConversation(conversationId: string): Promise<void> {
  await store.loadMessages(conversationId)
  await nextTick()
  scrollThreadToBottom()
}

function togglePick(workerId: string): void {
  pickedWorkers.value = pickedWorkers.value.includes(workerId)
    ? pickedWorkers.value.filter(item => item !== workerId)
    : [...pickedWorkers.value, workerId]
}

async function startConversation(workerId: string): Promise<void> {
  const currentSession = store.session
  try {
    const conversation = await createAiConversationApi(workerId)
    if (currentSession !== store.session)
      return
    groupMode.value = false
    pickedWorkers.value = []
    showWorkerPicker.value = false
    await Promise.all([store.loadConversations(), store.loadMessages(conversation.id)])
    await nextTick()
    scrollThreadToBottom()
  }
  catch {
    ElMessage.error('创建会话失败')
  }
}

async function handleOpenCreatedWorker(workerId: string): Promise<void> {
  if (!workerId)
    return
  await loadWorkers().catch(() => undefined)
  await startConversation(workerId)
}

async function createGroup(): Promise<void> {
  const currentSession = store.session
  try {
    const conversation = await createAiGroupConversationApi('', pickedWorkers.value)
    if (currentSession !== store.session)
      return
    groupMode.value = false
    pickedWorkers.value = []
    showWorkerPicker.value = false
    await Promise.all([store.loadConversations(), store.loadMessages(conversation.id)])
    await nextTick()
    scrollThreadToBottom()
  }
  catch {
    ElMessage.error('创建群聊失败')
  }
}

// ---------- 消息字段解析辅助 ----------
function messageText(message: AiChatMessageVO): string {
  return typeof message.content.text === 'string' ? message.content.text : ''
}

function approvalSummaryText(message: AiChatMessageVO): string {
  const snapshot = typeof message.content.resultSummary === 'string' ? message.content.resultSummary : ''
  return snapshot || '（无产出摘要）'
}

function extractReasoning(message: AiChatMessageVO): string {
  return typeof message.content.reasoning === 'string' ? message.content.reasoning : ''
}

function extractSteps(message: AiChatMessageVO): AiToolStepItem[] {
  return Array.isArray(message.content.steps) ? (message.content.steps as AiToolStepItem[]) : []
}

function extractTypedCards(message: AiChatMessageVO): AiTypedCard[] {
  return Array.isArray(message.content.cards) ? (message.content.cards as AiTypedCard[]) : []
}

function extractUserAttachments(message: AiChatMessageVO): AiParsedAttachmentVo[] {
  return Array.isArray(message.content.attachments)
    ? (message.content.attachments as AiParsedAttachmentVo[])
    : []
}

function hasTrace(message: AiChatMessageVO): boolean {
  return Boolean(extractReasoning(message) || extractSteps(message).length > 0)
}

function isTraceExpanded(messageId: string): boolean {
  return expandedTraces.has(messageId)
}

function toggleTrace(messageId: string): void {
  if (expandedTraces.has(messageId))
    expandedTraces.delete(messageId)
  else
    expandedTraces.add(messageId)
}

// ---------- 审批操作 ----------
function approvalStatusOf(message: AiChatMessageVO): number {
  return Number(message.content.approvalStatus ?? -1)
}

async function decideApproval(message: AiChatMessageVO, approve: boolean): Promise<void> {
  const approvalId = message.content.approvalId
  if (typeof approvalId !== 'string' || message.content.kind !== 'task_report')
    return
  const currentSession = store.session
  const convId = activeId.value
  try {
    await handleAiApprovalApi(approvalId, { action: approve ? 'approve' : 'reject' })
    if (currentSession === store.session)
      ElMessage.success(approve ? '已批准' : '已拒绝')
  }
  catch {
    // 全局拦截器已提示错误
  }
  finally {
    if (currentSession === store.session && activeId.value === convId && convId)
      await store.loadMessages(convId)
  }
}

// ---------- 多模态附件上传（点击 / 拖拽 / 粘贴） ----------
let localAttSeq = 0

function triggerFileSelect(): void {
  fileInputRef.value?.click()
}

function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length > 0)
    void uploadAndParseFiles(files)
}

function onDragEnter(): void {
  if (!activeId.value)
    return
  dragDepth.value += 1
}

function onDragLeave(): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

function onDropFiles(event: DragEvent): void {
  dragDepth.value = 0
  if (!activeId.value)
    return
  const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
  if (files.length > 0)
    void uploadAndParseFiles(files)
}

function onComposerPaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items
  if (!items)
    return
  const files: File[] = []
  for (const item of Array.from(items)) {
    if (item.kind === 'file') {
      const file = item.getAsFile()
      if (file)
        files.push(file)
    }
  }
  if (files.length > 0) {
    event.preventDefault()
    void uploadAndParseFiles(files)
  }
}

async function uploadAndParseFiles(files: File[]): Promise<void> {
  for (const file of files) {
    const isImage = file.type.startsWith('image/')
    const limitBytes = isImage ? 4 * 1024 * 1024 : 10 * 1024 * 1024
    if (file.size > limitBytes) {
      ElMessage.warning(`文件「${file.name}」超过体积上限（${isImage ? '图片 4MB' : '文档 10MB'}）`)
      continue
    }

    const localId = `att-${++localAttSeq}`
    const item = reactive<PendingAttachmentItem>({
      localId,
      fileName: file.name || `粘贴图片-${localAttSeq}.png`,
      size: file.size,
      status: 'parsing',
    })
    pendingAttachments.value.push(item)

    try {
      const parsed = await parseAiAttachmentApi(file)
      item.parsed = parsed
      item.fileName = parsed.fileName || item.fileName
      item.status = 'ready'
    }
    catch (err) {
      item.status = 'error'
      item.errorMsg = err instanceof Error ? err.message : '附件解析失败'
    }
  }
}

function removePendingAttachment(localId: string): void {
  pendingAttachments.value = pendingAttachments.value.filter(item => item.localId !== localId)
}

function formatPendingSummary(att: AiParsedAttachmentVo): string {
  const parts: string[] = [formatBytes(att.size)]
  if (att.rowCount !== undefined)
    parts.push(`${att.rowCount} 行`)
  if (att.columns?.length)
    parts.push(`${att.columns.length} 列`)
  if (att.pageCount !== undefined)
    parts.push(`${att.pageCount} 页`)
  if (att.width && att.height)
    parts.push(`${att.width}×${att.height}`)
  return parts.join(' · ')
}

function applyQuickPreset(preset: QuickPresetItem): void {
  draft.value = preset.prompt
  if (preset.needAttachmentHint && pendingAttachments.value.length === 0)
    triggerFileSelect()
}

// ---------- 发送流式对话与一键派单 ----------
async function submitStreamChat(): Promise<void> {
  if (!canSubmit.value || !activeId.value)
    return
  const convId = activeId.value
  const currentSession = store.session
  const attachments = [...readyAttachments.value]
  const rawDraft = draft.value.trim()
  const text = rawDraft || (attachments.length > 0 ? '请解析我上传的附件内容并给出结构化要点与操作建议。' : '')
  if (!text)
    return

  draft.value = ''
  pendingAttachments.value = []
  liveTraceCollapsed.value = false

  try {
    await store.sendMessageStream(convId, text, attachments)
  }
  catch (err) {
    if (currentSession !== store.session || activeId.value !== convId)
      return
    if (!draft.value && rawDraft)
      draft.value = rawDraft
    if (err instanceof ApiError && err.code === -1)
      ElMessage.warning(err.message || '流式回复中断，请核对消息记录后重试')
  }
  await nextTick()
  scrollThreadToBottom()
}

async function submitDispatchTask(customPayload?: { title?: string, goal: string, attachmentIds?: string[] }): Promise<void> {
  if (!activeId.value || store.sending)
    return
  const convId = activeId.value
  const attachments = [...readyAttachments.value]
  const goalText = customPayload?.goal || draft.value.trim() || (
    attachments.length > 0
      ? `请按上传附件（${attachments.map(a => a.fileName).join('、')}）执行后台商品规格建档或站点更新任务。`
      : ''
  )
  if (!goalText)
    return

  const attachmentIds = customPayload?.attachmentIds ?? (
    attachments.length > 0 ? attachments.map(item => item.id) : undefined
  )
  const title = customPayload?.title || goalText.slice(0, 36)

  if (!customPayload) {
    draft.value = ''
    pendingAttachments.value = []
  }

  try {
    await store.dispatchTaskInChat(convId, {
      title,
      goal: goalText,
      attachmentIds,
    })
    ElMessage.success('已派发后台任务，可在当前对话内实时追踪执行步骤')
    await nextTick()
    scrollThreadToBottom()
  }
  catch {
    // 统一错误提示由 http 拦截器承载
  }
}

function handleCardQuickDispatch(payload: { title: string, goal: string, attachmentIds?: string[] }): void {
  void submitDispatchTask(payload)
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'
  if (bytes < 1024)
    return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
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

onMounted(() => {
  void loadWorkers()
})
</script>

<style scoped>
.ai-chat-workspace {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  background: var(--n1-card-bg);
  color: var(--n1-text-1);
}

/* 拖拽高亮蒙层 */
.drop-overlay {
  position: absolute;
  inset: 8px;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px dashed var(--n1-color-primary);
  border-radius: var(--n1-radius);
  background: var(--n1-color-primary-bg-light);
  pointer-events: none;
}

.drop-overlay-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px 24px;
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-shadow-popup);
  text-align: center;
}

.drop-icon {
  width: 32px;
  height: 32px;
  color: var(--n1-color-primary);
}

.drop-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.drop-sub {
  font-size: 12px;
  color: var(--n1-text-2);
}

/* ---------- 左侧会话与员工栏 ---------- */
.workspace-sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--n1-card-bg);
}

.mode-compact .workspace-sidebar {
  flex: 1;
}

.mode-split .workspace-sidebar {
  width: 260px;
  flex: none;
  border-right: 1px solid var(--n1-divider);
  background: var(--n1-table-header-bg);
}

.mode-fullscreen .workspace-sidebar {
  width: 280px;
  flex: none;
  border-right: 1px solid var(--n1-divider);
  background: var(--n1-table-header-bg);
}

.sidebar-toolbar {
  padding: 10px 10px 6px;
}

.new-chat-btn {
  width: 100%;
  padding: 8px 12px;
  border: 1px dashed var(--n1-color-primary);
  border-radius: var(--n1-radius-small);
  background: var(--n1-color-primary-bg-light);
  color: var(--n1-color-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.16s ease;
}

.new-chat-btn:hover {
  background: var(--n1-color-primary);
  color: var(--el-color-white);
  border-style: solid;
}

.worker-picker {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 4px 10px 10px;
  border-bottom: 1px solid var(--n1-divider);
  max-height: 260px;
  overflow-y: auto;
}

.group-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 2px;
  font-size: 12px;
  color: var(--n1-text-2);
  cursor: pointer;
}

.worker-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  color: var(--n1-text-1);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
}

.worker-option:hover,
.worker-option.picked {
  border-color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.worker-option-name {
  font-weight: 600;
}

.worker-option-desc {
  font-size: 11px;
  color: var(--n1-text-2);
}

.group-create-btn {
  padding: 7px 10px;
  border: none;
  border-radius: var(--n1-radius-small);
  background: var(--n1-color-primary);
  color: var(--el-color-white);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.conversation-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.conversation-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid transparent;
  border-radius: var(--n1-radius-small);
  background: transparent;
  color: var(--n1-text-1);
  cursor: pointer;
  text-align: left;
  transition: background 0.15s ease;
}

.conversation-item:hover {
  background: var(--n1-fill-hover);
}

.conversation-item.active {
  background: var(--n1-card-bg);
  border-color: var(--n1-color-primary);
  box-shadow: var(--n1-card-shadow);
}

.conversation-avatar {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-white);
  font-size: 13px;
  font-weight: 600;
  background: var(--n1-color-primary);
}

.conversation-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.conversation-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-sub {
  font-size: 11px;
  color: var(--n1-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-time {
  flex: none;
  font-size: 11px;
  color: var(--n1-text-3);
}

.empty-hint {
  padding: 24px 12px;
  text-align: center;
  font-size: 12px;
  line-height: 1.7;
  color: var(--n1-text-3);
}

/* ---------- 右侧主对话舞台 ---------- */
.workspace-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--n1-canvas);
}

.stage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: var(--n1-card-bg);
  border-bottom: 1px solid var(--n1-divider);
}

.stage-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.stage-avatar {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-color-white);
  background: var(--n1-color-primary);
}

.stage-title-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.stage-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.stage-sub {
  font-size: 11px;
  color: var(--n1-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.live-pill,
.ready-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 500;
}

.live-pill {
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.ready-pill {
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-divider);
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--n1-color-primary);
  animation: pulse-anim 1.3s ease-in-out infinite;
}

@keyframes pulse-anim {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.35;
    transform: scale(0.8);
  }
}

.stage-placeholder {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.placeholder-card {
  max-width: 420px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 24px;
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-card-shadow);
  text-align: center;
}

.placeholder-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.placeholder-desc {
  font-size: 12px;
  line-height: 1.7;
  color: var(--n1-text-2);
}

.placeholder-btn {
  width: auto;
  padding: 8px 18px;
}

/* ---------- 消息列表 ---------- */
.message-thread {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.welcome-panel {
  padding: 14px 16px;
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-card-shadow);
}

.welcome-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
  margin-bottom: 4px;
}

.welcome-desc {
  font-size: 12px;
  line-height: 1.65;
  color: var(--n1-text-2);
}

.message-row {
  display: flex;
  width: 100%;
}

.message-row.sender-0 {
  justify-content: flex-end;
}

.message-row.sender-1 {
  justify-content: flex-start;
}

.message-row.sender-3 {
  justify-content: center;
}

.system-notice {
  padding: 3px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-3);
  font-size: 11px;
}

.user-message-stack {
  max-width: 85%;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}

.assistant-message-stack {
  max-width: min(92%, 780px);
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.mode-compact .assistant-message-stack {
  max-width: 94%;
}

/* 用户上传附件芯片 */
.user-attachments {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.user-att-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 280px;
  padding: 6px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-card-shadow);
}

.user-att-thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: var(--n1-radius-small);
  flex: none;
}

.user-att-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.user-att-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-att-meta {
  font-size: 11px;
  color: var(--n1-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 消息气泡 */
.message-bubble {
  padding: 10px 13px;
  border-radius: var(--n1-radius);
  font-size: 13px;
  line-height: 1.65;
}

.user-bubble {
  color: var(--el-color-white);
  background: var(--n1-color-primary);
  border-bottom-right-radius: 3px;
}

.user-plain-text {
  margin: 0;
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
}

.assistant-bubble {
  color: var(--n1-text-1);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  box-shadow: var(--n1-card-shadow);
  border-bottom-left-radius: 3px;
}

/* ---------- 深度思考与工具调用轨迹面板 ---------- */
.trace-panel {
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  overflow: hidden;
}

.trace-panel.is-streaming {
  border-color: var(--n1-color-primary);
}

.trace-header {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 10px;
  border: none;
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}

.trace-header:hover {
  background: var(--n1-fill-hover);
}

.trace-indicator {
  flex: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
}

.trace-indicator.is-done {
  color: var(--el-color-success);
  background: var(--n1-color-primary-bg-light);
}

.trace-indicator.is-running {
  width: 9px;
  height: 9px;
  margin: 0 3px;
  background: var(--n1-color-primary);
  animation: pulse-anim 1.2s ease-in-out infinite;
}

.trace-title {
  flex: 1;
  font-weight: 500;
  color: var(--n1-text-1);
}

.trace-toggle-text {
  font-size: 11px;
  color: var(--n1-text-3);
}

.trace-body {
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px solid var(--n1-divider);
  background: var(--n1-card-bg);
}

.reasoning-block {
  padding-left: 9px;
  border-left: 2px solid var(--n1-border);
  font-size: 12px;
  line-height: 1.6;
  color: var(--n1-text-2);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
}

.steps-timeline {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.step-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
}

.step-icon {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
}

.step-icon.is-done {
  color: var(--el-color-success);
  background: var(--n1-color-primary-bg-light);
}

.step-icon.is-error {
  color: var(--el-color-danger);
  border: 1px solid var(--el-color-danger);
}

.step-icon.is-running {
  background: var(--n1-color-primary-bg-light);
}

.mini-pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--n1-color-primary);
  animation: pulse-anim 1.1s ease-in-out infinite;
}

.step-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.step-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.step-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.step-tool {
  padding: 0 5px;
  border-radius: var(--n1-radius-small);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
}

.step-duration {
  margin-left: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-color-success);
}

.step-running-tag {
  margin-left: auto;
  font-size: 11px;
  color: var(--n1-color-primary);
}

.step-sub {
  font-size: 11px;
  color: var(--n1-text-2);
  word-break: break-word;
}

/* ---------- 审批卡片 ---------- */
.approval-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
  border: 1px solid var(--el-color-warning);
  box-shadow: var(--n1-card-shadow);
}

.approval-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.approval-badge {
  padding: 2px 7px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 600;
  color: var(--el-color-warning);
  border: 1px solid var(--el-color-warning);
}

.approval-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.approval-link {
  font-size: 12px;
  font-weight: 500;
  color: var(--n1-color-primary);
  text-decoration: none;
}

.approval-link:hover {
  text-decoration: underline;
}

.approval-body {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  font-size: 12px;
  line-height: 1.55;
  color: var(--n1-text-2);
  white-space: pre-wrap;
  word-break: break-word;
}

.approval-actions {
  display: flex;
  gap: 8px;
}

.approval-btn {
  padding: 5px 12px;
  border: none;
  border-radius: var(--n1-radius-small);
  font-size: 12px;
  font-weight: 500;
  color: var(--el-color-white);
  cursor: pointer;
}

.approval-btn.approve {
  background: var(--el-color-success);
}

.approval-btn.reject {
  background: var(--el-color-danger);
}

.approval-state {
  font-size: 12px;
  color: var(--n1-text-3);
}

/* ---------- Markdown 富文本排版样式（:deep 作用域） ---------- */
.waiting-placeholder {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--n1-text-3);
}

.stream-cursor,
.ai-markdown-body.is-streaming::after {
  content: "";
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 3px;
  vertical-align: text-bottom;
  border-radius: 2px;
  background: var(--n1-color-primary);
  animation: cursor-blink 0.9s steps(2, start) infinite;
}

@keyframes cursor-blink {
  to {
    visibility: hidden;
  }
}

.ai-markdown-body :deep(.ai-md-p) {
  margin: 0 0 8px;
}

.ai-markdown-body :deep(.ai-md-p:last-child) {
  margin-bottom: 0;
}

.ai-markdown-body :deep(.ai-md-h) {
  margin: 10px 0 6px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--n1-text-1);
}

.ai-markdown-body :deep(.ai-md-h:first-child) {
  margin-top: 0;
}

.ai-markdown-body :deep(.ai-md-h1) {
  font-size: 16px;
}

.ai-markdown-body :deep(.ai-md-h2) {
  font-size: 15px;
}

.ai-markdown-body :deep(.ai-md-h3),
.ai-markdown-body :deep(.ai-md-h4) {
  font-size: 13.5px;
}

.ai-markdown-body :deep(.ai-md-list) {
  margin: 4px 0 8px;
  padding-left: 18px;
}

.ai-markdown-body :deep(.ai-md-list li) {
  margin-bottom: 3px;
}

.ai-markdown-body :deep(.ai-md-quote) {
  margin: 6px 0;
  padding: 6px 10px;
  border-left: 3px solid var(--n1-color-primary);
  background: var(--n1-table-header-bg);
  border-radius: 0 var(--n1-radius-small) var(--n1-radius-small) 0;
  color: var(--n1-text-2);
  font-size: 12.5px;
}

.ai-markdown-body :deep(.ai-md-hr) {
  border: none;
  border-top: 1px solid var(--n1-divider);
  margin: 10px 0;
}

.ai-markdown-body :deep(.ai-md-inline-code) {
  padding: 1px 5px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-divider);
  color: var(--n1-color-primary);
}

.ai-markdown-body :deep(.ai-md-code-block) {
  margin: 8px 0;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  overflow: hidden;
  background: var(--n1-canvas);
}

.ai-markdown-body :deep(.ai-md-code-header) {
  display: flex;
  align-items: center;
  padding: 4px 10px;
  background: var(--n1-table-header-bg);
  border-bottom: 1px solid var(--n1-divider);
}

.ai-markdown-body :deep(.ai-md-code-lang) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  color: var(--n1-text-3);
  text-transform: uppercase;
}

.ai-markdown-body :deep(.ai-md-pre) {
  margin: 0;
  padding: 10px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--n1-text-1);
}

.ai-markdown-body :deep(.ai-md-table-wrap) {
  margin: 8px 0;
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
}

.ai-markdown-body :deep(.ai-md-table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.ai-markdown-body :deep(.ai-md-table th),
.ai-markdown-body :deep(.ai-md-table td) {
  padding: 6px 9px;
  border-bottom: 1px solid var(--n1-divider);
  text-align: left;
}

.ai-markdown-body :deep(.ai-md-table th) {
  font-weight: 600;
  color: var(--n1-text-2);
  background: var(--n1-table-header-bg);
}

.ai-markdown-body :deep(.ai-md-table tbody tr:nth-child(even)) {
  background: var(--n1-table-stripe-bg);
}

.ai-markdown-body :deep(.ai-md-link) {
  color: var(--n1-color-primary);
  text-decoration: underline;
  word-break: break-all;
}

/* ---------- 多模态输入区（Composer） ---------- */
.composer-shell {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px 12px 10px;
  background: var(--n1-card-bg);
  border-top: 1px solid var(--n1-divider);
}

.quick-capsules {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.capsule-btn {
  flex: none;
  padding: 3px 9px;
  border: 1px solid var(--n1-border);
  border-radius: 999px;
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.capsule-btn:hover:not(:disabled) {
  border-color: var(--n1-color-primary);
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.capsule-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pending-attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pending-att-card {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 260px;
  padding: 5px 8px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-border);
}

.pending-att-card.is-parsing {
  border-color: var(--n1-color-primary);
}

.pending-att-card.is-error {
  border-color: var(--el-color-danger);
}

.pending-thumb {
  width: 30px;
  height: 30px;
  object-fit: cover;
  border-radius: 4px;
  flex: none;
}

.pending-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.pending-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--n1-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pending-sub {
  font-size: 11px;
  color: var(--n1-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pending-att-card.is-error .pending-sub {
  color: var(--el-color-danger);
}

.pending-remove {
  flex: none;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--n1-text-3);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.pending-remove:hover {
  background: var(--n1-fill-hover);
  color: var(--el-color-danger);
}

.composer-box {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.hidden-file-input {
  display: none;
}

.attach-btn {
  flex: none;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  cursor: pointer;
  transition: all 0.15s ease;
}

.attach-btn svg {
  width: 17px;
  height: 17px;
}

.attach-btn:hover:not(:disabled) {
  border-color: var(--n1-color-primary);
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.attach-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.composer-input {
  flex: 1;
  min-width: 0;
  resize: none;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  padding: 7px 10px;
  font-size: 13px;
  line-height: 1.5;
  font-family: inherit;
  color: var(--n1-text-1);
  background: var(--n1-canvas);
}

.composer-input:focus {
  outline: none;
  border-color: var(--n1-color-primary);
  background: var(--n1-card-bg);
}

.composer-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}

.action-btn {
  height: 34px;
  padding: 0 13px;
  border-radius: var(--n1-radius-small);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.action-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.send-btn {
  border: 1px solid var(--n1-color-primary);
  background: var(--n1-color-primary);
  color: var(--el-color-white);
}

.send-btn:hover:not(:disabled) {
  border-color: var(--n1-color-primary-hover);
  background: var(--n1-color-primary-hover);
}

.stop-btn {
  border: 1px solid var(--el-color-danger);
  background: var(--el-color-danger);
  color: var(--el-color-white);
}

.dispatch-btn {
  border: 1px solid var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
  color: var(--n1-color-primary);
}

.dispatch-btn:hover:not(:disabled) {
  background: var(--n1-color-primary);
  color: var(--el-color-white);
}
</style>
