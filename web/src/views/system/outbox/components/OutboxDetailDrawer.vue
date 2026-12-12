<!--
  作者: Void
  创建: 2026-12-11

  描述: 异步任务详情抽屉：展示 payload、lastError、租约信息与执行结果
-->
<template>
  <el-drawer v-model="visible" title="异步任务详情" size="680px" @closed="handleClosed">
    <div v-loading="loading">
      <el-descriptions v-if="detail" :column="2" border>
        <el-descriptions-item label="任务 ID" :span="2">
          <code class="mono-text">{{ detail.id }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="任务类型">
          {{ detail.taskType }}
        </el-descriptions-item>
        <el-descriptions-item label="当前状态">
          <el-tag :type="getOutboxStatusMeta(detail.status).tagType" size="small">
            {{ getOutboxStatusMeta(detail.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="幂等键" :span="2">
          <code class="mono-text">{{ detail.idempotencyKey }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="连接键">
          {{ detail.connectionKey ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="投递方向">
          <el-tag :type="detail.isOutbound ? 'warning' : 'info'" size="small">
            {{ detail.isOutbound ? '对外投递' : '站内/入站' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="重试次数">
          {{ detail.attempts }} / {{ detail.maxAttempts }}
        </el-descriptions-item>
        <el-descriptions-item label="下次执行">
          {{ formatDateTime(detail.nextRunAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="租约持有者">
          {{ detail.leaseOwner ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="租约到期">
          {{ formatDateTime(detail.leaseUntil) }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ formatDateTime(detail.createTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="完结时间">
          {{ formatDateTime(detail.resolvedAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="最近错误" :span="2">
          <pre v-if="detail.lastError" class="code-pre error-pre">{{ detail.lastError }}</pre>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item label="任务载荷 (payload)" :span="2">
          <pre class="code-pre">{{ prettyPayload }}</pre>
        </el-descriptions-item>
        <el-descriptions-item label="执行结果 (result)" :span="2">
          <pre v-if="hasResult" class="code-pre">{{ prettyResult }}</pre>
          <span v-else>-</span>
        </el-descriptions-item>
      </el-descriptions>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import type { OutboxTaskDetailVO, OutboxTaskVO } from '@/api/system/outbox'
import { getOutboxStatusMeta, getOutboxTaskDetailApi } from '@/api/system/outbox'
import { formatDateTime } from '@/utils/format'

const visible = ref(false)
const loading = ref(false)
const detail = ref<OutboxTaskDetailVO | OutboxTaskVO | null>(null)

function formatJson(value: Record<string, unknown> | null | undefined): string {
  if (!value) {
    return '-'
  }
  try {
    return JSON.stringify(value, null, 2)
  }
  catch {
    return String(value)
  }
}

const prettyPayload = computed(() =>
  detail.value && 'payload' in detail.value ? formatJson(detail.value.payload) : '-',
)

const prettyResult = computed(() =>
  detail.value && 'result' in detail.value ? formatJson(detail.value.result) : '-',
)

const hasResult = computed(() =>
  detail.value !== null && 'result' in detail.value && detail.value.result !== null,
)

async function open(task: OutboxTaskVO): Promise<void> {
  detail.value = task
  visible.value = true
  loading.value = true
  try {
    detail.value = await getOutboxTaskDetailApi(task.id)
  }
  finally {
    loading.value = false
  }
}

function handleClosed(): void {
  detail.value = null
}

defineExpose({ open })
</script>

<style scoped>
.mono-text {
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
}

.code-pre {
  background: var(--n1-fill-hover);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  color: var(--n1-text-1);
  font-family: monospace;
  font-size: 12px;
  line-height: 1.6;
  margin: 0;
  max-height: 260px;
  overflow: auto;
  padding: 8px;
  white-space: pre-wrap;
  word-break: break-all;
}

.error-pre {
  color: var(--el-color-danger);
}
</style>
