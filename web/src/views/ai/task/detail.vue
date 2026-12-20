<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 任务详情页（hidden 路由）：任务概览 + 会话事件流回放（时间线）+ 审批卡片（批准 / 拒绝）
-->
<template>
  <div class="page-container">
    <el-card v-if="task">
      <el-descriptions :column="3" border>
        <el-descriptions-item label="任务标题">
          {{ task.title }}
        </el-descriptions-item>
        <el-descriptions-item label="承接员工">
          {{ task.workerName }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getAiTaskStatusMeta(task.status).tagType" size="small">
            {{ getAiTaskStatusMeta(task.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="触发源">
          {{ AI_TASK_TRIGGER_LABELS[task.triggerType] ?? task.triggerType }}
        </el-descriptions-item>
        <el-descriptions-item label="步数 / token">
          {{ task.stepCount }} 步 / 输入 {{ task.tokenInput }} · 输出 {{ task.tokenOutput }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ dateTimeFormatter({ cellValue: task.createTime }) }}
        </el-descriptions-item>
        <el-descriptions-item label="任务目标" :span="3">
          {{ task.goal }}
        </el-descriptions-item>
        <el-descriptions-item v-if="task.resultSummary" label="结论摘要" :span="3">
          <div class="summary-block">
            {{ task.resultSummary }}
          </div>
        </el-descriptions-item>
        <el-descriptions-item v-if="task.lastError" label="失败原因" :span="3">
          <span class="error-text">{{ task.lastError }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card v-if="task?.children?.length" class="table-card">
      <template #header>
        <span>子任务树（长程编排，串行执行）</span>
      </template>
      <div class="child-task-list">
        <div v-for="child in task.children" :key="child.id" class="child-task-row">
          <span class="child-order">{{ child.planOrder }}.</span>
          <el-tag :type="getAiTaskStatusMeta(child.status).tagType" size="small">
            {{ getAiTaskStatusMeta(child.status).label }}
          </el-tag>
          <span class="child-title">{{ child.title }}</span>
          <span v-if="child.resultSummary" class="child-summary">{{ child.resultSummary }}</span>
        </div>
      </div>
    </el-card>

    <el-card v-if="pendingApproval" class="table-card approval-card">
      <template #header>
        <span class="approval-title">待主人审批</span>
      </template>
      <!-- 代码脚本审批：脚本全文 + 用途（批准后脚本进入沙箱执行） -->
      <template v-if="pendingApproval.actionSnapshot?.kind === 'code_execution'">
        <div class="script-meta">
          语言：{{ pendingApproval.actionSnapshot.language }} · 用途：{{ pendingApproval.actionSnapshot.purpose }}
        </div>
        <pre class="script-block">{{ pendingApproval.actionSnapshot.script }}</pre>
      </template>
      <div v-else class="summary-block">
        {{ pendingApproval.actionSnapshot?.resultSummary ?? '(无产出快照)' }}
      </div>
      <div class="approval-actions">
        <el-input
          v-model="approvalComment"
          placeholder="审批意见（可选）"
          maxlength="300"
          style="width: 320px"
        />
        <el-button
          v-hasPermi="'ai:approval:handle'"
          type="success"
          :loading="deciding"
          @click="handleDecide('approve')"
        >
          批准
        </el-button>
        <el-button
          v-hasPermi="'ai:approval:handle'"
          type="danger"
          :loading="deciding"
          @click="handleDecide('reject')"
        >
          拒绝
        </el-button>
      </div>
    </el-card>

    <el-card class="table-card">
      <template #header>
        <span>执行过程回放（事件流）</span>
      </template>
      <el-timeline>
        <el-timeline-item
          v-for="event in task?.events ?? []"
          :key="event.id"
          :type="eventTimelineType(event.eventType)"
          :timestamp="dateTimeFormatter({ cellValue: event.createTime })"
        >
          <div class="event-head">
            <el-tag size="small" :type="eventTagType(event.eventType)">
              {{ AI_TASK_EVENT_TYPE_LABELS[event.eventType] ?? event.eventType }}
            </el-tag>
            <span v-if="eventTypeName(event)" class="event-tool">{{ eventTypeName(event) }}</span>
          </div>
          <pre class="event-payload">{{ eventText(event) }}</pre>
        </el-timeline-item>
      </el-timeline>
      <el-empty v-if="!task?.events?.length" description="暂无执行记录" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { handleAiApprovalApi } from '@/api/ai/approval'
import type { AiTaskDetailVO, AiTaskEventVO } from '@/api/ai/task'
import {
  AI_TASK_EVENT_TYPE,
  AI_TASK_EVENT_TYPE_LABELS,
  AI_TASK_STATUS,
  AI_TASK_TRIGGER_LABELS,
  getAiTaskDetailApi,
  getAiTaskStatusMeta,
} from '@/api/ai/task'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'AiTaskDetail' })

const route = useRoute()
const task = ref<AiTaskDetailVO | null>(null)
const approvalComment = ref('')
const deciding = ref(false)
/** 执行中任务轮询回放（10s） */
let pollTimer: ReturnType<typeof setInterval> | null = null

const taskId = computed(() => String(route.params.id ?? ''))

const pendingApproval = computed(() => {
  if (task.value?.status !== AI_TASK_STATUS.AWAITING_APPROVAL)
    return null
  return task.value.approvals.find(approval => approval.status === 0) ?? null
})

async function loadDetail(): Promise<void> {
  if (!taskId.value)
    return
  task.value = await getAiTaskDetailApi(taskId.value)
  syncPolling()
}

function syncPolling(): void {
  const current = task.value
  const active = current?.status === AI_TASK_STATUS.PLANNING
    || current?.status === AI_TASK_STATUS.RUNNING
    || current?.status === AI_TASK_STATUS.DRAFT
  if (active && !pollTimer) {
    pollTimer = setInterval(loadDetail, 10_000)
  }
  else if (!active && pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function eventText(event: AiTaskEventVO): string {
  const payload = event.payload ?? {}
  return String(payload.message ?? payload.result ?? payload.arguments ?? JSON.stringify(payload))
}

function eventTypeName(event: AiTaskEventVO): string {
  return typeof event.payload?.tool === 'string' ? event.payload.tool : ''
}

function eventTagType(eventType: number): 'primary' | 'success' | 'warning' | 'danger' | 'info' {
  if (eventType === AI_TASK_EVENT_TYPE.TEXT) return 'primary'
  if (eventType === AI_TASK_EVENT_TYPE.TOOL_RESULT) return 'success'
  if (eventType === AI_TASK_EVENT_TYPE.APPROVAL) return 'warning'
  if (eventType === AI_TASK_EVENT_TYPE.ERROR) return 'danger'
  return 'info'
}

function eventTimelineType(eventType: number): 'primary' | 'success' | 'warning' | 'danger' | 'info' {
  return eventTagType(eventType)
}

async function handleDecide(action: 'approve' | 'reject'): Promise<void> {
  if (!pendingApproval.value)
    return
  deciding.value = true
  try {
    await handleAiApprovalApi(pendingApproval.value.id, {
      action,
      comment: approvalComment.value || undefined,
    })
    ElMessage.success(action === 'approve' ? '已批准，任务完成' : '已拒绝，任务取消')
    approvalComment.value = ''
    loadDetail()
  }
  finally {
    deciding.value = false
  }
}

onMounted(loadDetail)
onBeforeUnmount(() => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
})
</script>

<style scoped>
.summary-block {
  padding: 12px;
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--n1-fill-color-light);
}

/* 脚本审批：语言/用途行 + 等宽脚本全文块 */
.child-task-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.child-task-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.child-order {
  flex-shrink: 0;
  color: var(--n1-text-secondary, #9ca3af);
  font-family: monospace;
}

.child-title {
  font-weight: 500;
}

.child-summary {
  overflow: hidden;
  font-size: 12px;
  color: var(--n1-text-secondary, #9ca3af);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.script-meta {
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--n1-text-secondary);
}

.script-block {
  max-height: 320px;
  margin: 0;
  padding: 12px;
  overflow: auto;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  border-radius: 6px;
  background: var(--n1-fill-color-light);
}

.error-text {
  color: var(--el-color-danger);
}

.approval-card {
  border: 1px solid var(--el-color-warning-light-5);
}

.approval-title {
  font-weight: 600;
}

.approval-actions {
  display: flex;
  gap: 12px;
  margin-top: 12px;
  align-items: center;
}

.event-head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.event-tool {
  font-family: monospace;
  font-size: 12px;
  color: var(--n1-text-secondary);
}

.event-payload {
  margin: 6px 0 0;
  padding: 8px;
  border-radius: 4px;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--n1-fill-color-light);
}
</style>
