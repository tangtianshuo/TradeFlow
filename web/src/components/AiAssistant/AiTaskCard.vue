<!--
  作者: Void
  创建: 2026-12-25

  描述: 会话内后台执行任务卡（contentType === 1）：订阅全局 SSE task.progress 实时步骤动态，支持一键拉取任务详情与跳转完整事件回放
-->
<template>
  <section class="ai-task-card">
    <header class="task-head">
      <div class="task-title-wrap">
        <span class="task-badge">后台任务</span>
        <span class="task-title">{{ displayTitle }}</span>
      </div>
      <span class="status-pill" :class="`is-${statusMeta.tagType}`">
        <span v-if="isRunning" class="pulse-dot" />
        {{ statusMeta.label }}
      </span>
    </header>

    <div class="task-meta-bar">
      <span v-if="displayWorker" class="meta-item">承接员工：{{ displayWorker }}</span>
      <span class="meta-item">已执行 {{ displayStepCount }} 步</span>
      <code v-if="latestTool" class="tool-code">{{ latestTool }}</code>
    </div>

    <div v-if="latestActivity" class="activity-strip">
      <span class="activity-label">最新动态：</span>
      <span class="activity-text">{{ latestActivity }}</span>
    </div>

    <div v-if="detail?.lastError" class="error-strip">
      失败原因：{{ detail.lastError }}
    </div>

    <div v-if="detail?.resultSummary" class="result-collapse">
      <button
        type="button"
        class="collapse-toggle"
        @click="summaryExpanded = !summaryExpanded"
      >
        <span>执行结论摘要</span>
        <span>{{ summaryExpanded ? '收起 ▴' : '展开 ▾' }}</span>
      </button>
      <div v-if="summaryExpanded" class="result-body">
        {{ detail.resultSummary }}
      </div>
    </div>

    <footer class="task-foot">
      <button
        type="button"
        class="ghost-btn"
        :disabled="refreshing || !resolvedTaskId"
        @click="refreshDetail"
      >
        {{ refreshing ? '刷新中…' : '刷新状态' }}
      </button>
      <button
        v-if="resolvedTaskId"
        type="button"
        class="primary-link-btn"
        @click="openTaskDetail"
      >
        查看完整任务回放 ↗
      </button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import type { AiChatMessageVO } from '@/api/ai/chat'
import type { AiTaskDetailVO } from '@/api/ai/task'
import {
  AI_TASK_EVENT_TYPE,
  AI_TASK_STATUS,
  getAiTaskDetailApi,
  getAiTaskStatusMeta,
} from '@/api/ai/task'
import { useAssistantStore } from '@/stores/assistant'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  message: AiChatMessageVO
}>()

const emit = defineEmits<{
  navigate: []
}>()

const router = useRouter()
const store = useAssistantStore()
const authStore = useAuthStore()

const detail = ref<AiTaskDetailVO | null>(null)
const refreshing = ref(false)
const summaryExpanded = ref(false)

const resolvedTaskId = computed(() => {
  if (props.message.taskRef)
    return props.message.taskRef
  return typeof props.message.content.taskId === 'string' ? props.message.content.taskId : ''
})

const liveProgress = computed(() => {
  const id = resolvedTaskId.value
  return id ? store.taskLiveProgress[id] : undefined
})

const displayStatus = computed<number | undefined>(() => {
  if (liveProgress.value?.status !== undefined)
    return liveProgress.value.status
  if (detail.value?.status !== undefined)
    return detail.value.status
  return typeof props.message.content.status === 'number' ? props.message.content.status : AI_TASK_STATUS.DRAFT
})

const statusMeta = computed(() => getAiTaskStatusMeta(displayStatus.value))

const isRunning = computed(() => (
  displayStatus.value === AI_TASK_STATUS.DRAFT
  || displayStatus.value === AI_TASK_STATUS.PLANNING
  || displayStatus.value === AI_TASK_STATUS.RUNNING
))

const displayTitle = computed(() => {
  if (detail.value?.title)
    return detail.value.title
  if (typeof props.message.content.title === 'string' && props.message.content.title)
    return props.message.content.title
  return '后台异步执行任务'
})

const displayWorker = computed(() => {
  if (detail.value?.workerName)
    return detail.value.workerName
  return typeof props.message.content.workerName === 'string' ? props.message.content.workerName : ''
})

const displayStepCount = computed(() => {
  const liveStep = liveProgress.value?.stepCount ?? 0
  const detailStep = detail.value?.stepCount ?? 0
  return Math.max(liveStep, detailStep)
})

const latestTool = computed(() => {
  if (liveProgress.value?.tool)
    return liveProgress.value.tool
  const events = detail.value?.events ?? []
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i]
    if (ev && (ev.eventType === AI_TASK_EVENT_TYPE.TOOL_CALL || ev.eventType === AI_TASK_EVENT_TYPE.TOOL_RESULT)) {
      if (typeof ev.payload?.tool === 'string')
        return ev.payload.tool
    }
  }
  return ''
})

const latestActivity = computed(() => {
  if (liveProgress.value?.summary)
    return liveProgress.value.summary
  const events = detail.value?.events ?? []
  const lastEvent = events[events.length - 1]
  if (lastEvent) {
    const raw = lastEvent.payload?.message ?? lastEvent.payload?.result ?? lastEvent.payload?.tool
    if (raw)
      return String(raw).slice(0, 140)
  }
  if (typeof props.message.content.goal === 'string' && props.message.content.goal)
    return `任务目标：${props.message.content.goal.slice(0, 120)}`
  return ''
})

async function refreshDetail(): Promise<void> {
  if (!resolvedTaskId.value || !authStore.permissions.includes('ai:task:query'))
    return
  refreshing.value = true
  try {
    detail.value = await getAiTaskDetailApi(resolvedTaskId.value)
  }
  catch {
    // 忽略无权限或瞬时网络抖动
  }
  finally {
    refreshing.value = false
  }
}

function openTaskDetail(): void {
  if (!resolvedTaskId.value)
    return
  void router.push({ name: 'AiTaskDetail', params: { id: resolvedTaskId.value } })
  emit('navigate')
}

// 当 SSE 推送任务进入完结/待审批态时自动拉一次详情以获取最终结论摘要
watch(
  () => liveProgress.value?.status,
  (nextStatus, prevStatus) => {
    if (
      nextStatus !== undefined
      && nextStatus !== prevStatus
      && (
        nextStatus === AI_TASK_STATUS.COMPLETED
        || nextStatus === AI_TASK_STATUS.FAILED
        || nextStatus === AI_TASK_STATUS.AWAITING_APPROVAL
      )
    ) {
      void refreshDetail()
    }
  },
)

onMounted(() => {
  void refreshDetail()
})
</script>

<style scoped>
.ai-task-card {
  width: 100%;
  max-width: 520px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-card-border);
  border-left: 3px solid var(--n1-color-primary);
  border-radius: var(--n1-radius);
  box-shadow: var(--n1-card-shadow);
  color: var(--n1-text-1);
}

.task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.task-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.task-badge {
  flex: none;
  padding: 2px 7px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 600;
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.task-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: var(--n1-radius-small);
  font-size: 11px;
  font-weight: 600;
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
}

.status-pill.is-primary {
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.status-pill.is-success {
  color: var(--el-color-success);
  background: var(--n1-color-primary-bg-light);
}

.status-pill.is-warning {
  color: var(--el-color-warning);
  border: 1px solid var(--el-color-warning);
}

.status-pill.is-danger {
  color: var(--el-color-danger);
  border: 1px solid var(--el-color-danger);
}

.pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--n1-color-primary);
  animation: task-pulse 1.4s ease-in-out infinite;
}

@keyframes task-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.35;
    transform: scale(0.8);
  }
}

.task-meta-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--n1-text-2);
}

.meta-item {
  display: inline-flex;
  align-items: center;
}

.tool-code {
  padding: 1px 6px;
  border-radius: var(--n1-radius-small);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-divider);
  color: var(--n1-text-1);
}

.activity-strip {
  padding: 7px 9px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-canvas);
  border: 1px solid var(--n1-divider);
  font-size: 12px;
  line-height: 1.5;
  color: var(--n1-text-2);
  word-break: break-word;
}

.activity-label {
  font-weight: 500;
  color: var(--n1-text-3);
}

.error-strip {
  padding: 7px 9px;
  border-radius: var(--n1-radius-small);
  border: 1px solid var(--el-color-danger);
  font-size: 12px;
  color: var(--el-color-danger);
  word-break: break-word;
}

.result-collapse {
  border: 1px solid var(--n1-divider);
  border-radius: var(--n1-radius-small);
  overflow: hidden;
}

.collapse-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 9px;
  border: none;
  background: var(--n1-table-header-bg);
  color: var(--n1-text-1);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.collapse-toggle:hover {
  background: var(--n1-fill-hover);
}

.result-body {
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--n1-text-2);
  background: var(--n1-canvas);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
}

.task-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 2px;
}

.ghost-btn {
  padding: 4px 10px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: transparent;
  color: var(--n1-text-2);
  font-size: 12px;
  cursor: pointer;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--n1-fill-hover);
  color: var(--n1-text-1);
}

.ghost-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.primary-link-btn {
  padding: 4px 10px;
  border: 1px solid var(--n1-color-primary);
  border-radius: var(--n1-radius-small);
  background: var(--n1-color-primary-bg-light);
  color: var(--n1-color-primary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.primary-link-btn:hover {
  background: var(--n1-color-primary);
  color: var(--el-color-white);
}
</style>
