<!--
  作者: Void
  创建: 2026-12-11

  描述: 异步任务队列运维页：PAUSE_OUTBOUND 状态告警、积压统计卡片、任务筛选分页、详情抽屉、重放与取消
-->
<template>
  <div class="page-container">
    <el-alert
      v-if="statusInfo?.pauseOutbound"
      type="warning"
      :closable="false"
      show-icon
      class="pause-banner"
      title="对外投递已暂停（WORKER_PAUSE_OUTBOUND = true）"
      description="当前所有 isOutbound=true 的对外发送任务将被 Worker 跳过，入站同步与站内任务正常执行；演练核查完毕后请通过部署环境变量恢复。"
    />

    <div class="status-grid">
      <button
        v-for="card in statusCards"
        :key="card.status"
        type="button"
        class="stat-card"
        :class="{ 'is-active': queryParam.status === card.status }"
        @click="toggleStatusFilter(card.status)"
      >
        <div class="stat-header">
          <span class="stat-label">{{ card.label }}</span>
          <el-tag :type="card.tagType" size="small">
            {{ card.code }}
          </el-tag>
        </div>
        <div class="stat-value">
          {{ card.count }}
        </div>
      </button>
    </div>

    <div v-if="statusInfo" class="status-meta-bar">
      <span>
        对外投递状态：
        <el-tag :type="statusInfo.pauseOutbound ? 'warning' : 'success'" size="small">
          {{ statusInfo.pauseOutbound ? '已暂停' : '运行正常' }}
        </el-tag>
      </span>
      <span>24h 完成：{{ statusInfo.counts.succeeded24h }}</span>
      <span>24h 取消：{{ statusInfo.counts.cancelled24h }}</span>
      <span>最早待执行：{{ formatDateTime(statusInfo.oldestPendingAt) }}</span>
      <span>最早异常：{{ formatDateTime(statusInfo.oldestExceptionAt) }}</span>
    </div>

    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="任务状态">
          <el-select
            v-model="queryParam.status"
            placeholder="全部"
            clearable
            style="width: 140px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in OUTBOX_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="任务类型">
          <el-input
            v-model="queryParam.taskType"
            placeholder="如 mail.smtp.send"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="连接键">
          <el-input
            v-model="queryParam.connectionKey"
            placeholder="如 mailbox:<id>"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="投递方向">
          <el-select
            v-model="queryParam.isOutbound"
            placeholder="全部"
            clearable
            style="width: 130px"
            @change="handleQuery"
          >
            <el-option label="对外投递" :value="true" />
            <el-option label="站内/入站" :value="false" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
          <el-button @click="handleReset">
            重置
          </el-button>
          <el-button @click="refreshAll">
            刷新队列
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'system:outbox:cancel'"
            type="danger"
            :disabled="selectedIds.length === 0"
            @click="openBatchCancel"
          >
            批量取消{{ selectedIds.length > 0 ? ` (${selectedIds.length})` : '' }}
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <div class="selection-bar">
        <el-checkbox
          :model-value="isAllCancellableSelected"
          :indeterminate="isIndeterminateSelection"
          :disabled="cancellableRowIds.length === 0"
          @change="handleToggleSelectAllPage"
        >
          全选本页可取消任务
        </el-checkbox>
        <span v-if="selectedIds.length > 0" class="selection-count">
          已选 {{ selectedIds.length }} 项
          <el-button link type="primary" @click="clearSelection">
            清空选择
          </el-button>
        </span>
      </div>

      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #selection="{ row }">
          <el-checkbox
            :model-value="selectedIdSet.has(row.id)"
            :disabled="!canCancelOutboxTask(row.status)"
            @change="handleToggleRow(row.id, $event)"
          />
        </template>
        <template #connectionKey="{ row }">
          {{ row.connectionKey ?? '-' }}
        </template>
        <template #isOutbound="{ row }">
          <el-tag :type="row.isOutbound ? 'warning' : 'info'" size="small">
            {{ row.isOutbound ? '对外' : '站内' }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getOutboxStatusMeta(row.status).tagType" size="small">
            {{ getOutboxStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #attempts="{ row }">
          {{ row.attempts }} / {{ row.maxAttempts }}
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openDetail(row)">
            详情
          </el-button>
          <el-button
            v-hasPermi="'system:outbox:replay'"
            link
            type="primary"
            :disabled="!canReplayOutboxTask(row.status)"
            @click="handleReplay(row)"
          >
            重放
          </el-button>
          <el-button
            v-hasPermi="'system:outbox:cancel'"
            link
            type="danger"
            :disabled="!canCancelOutboxTask(row.status)"
            @click="openSingleCancel(row)"
          >
            取消
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="total"
        :current-page="queryParam.pageNo"
        :page-size="queryParam.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </el-card>

    <OutboxDetailDrawer ref="detailDrawerRef" />
    <OutboxCancelDialog ref="cancelDialogRef" @cancelled="handleCancelled" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import type { OutboxStatusVO, OutboxTaskStatus, OutboxTaskVO } from '@/api/system/outbox'
import {
  OUTBOX_STATUS_OPTIONS,
  OUTBOX_TASK_STATUS,
  canCancelOutboxTask,
  canReplayOutboxTask,
  getOutboxStatusApi,
  getOutboxStatusMeta,
  getOutboxTaskPageApi,
  replayOutboxTaskApi,
} from '@/api/system/outbox'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter, formatDateTime } from '@/utils/format'
import OutboxCancelDialog from '@/views/system/outbox/components/OutboxCancelDialog.vue'
import OutboxDetailDrawer from '@/views/system/outbox/components/OutboxDetailDrawer.vue'

// 与路由 name 对齐（keep-alive 缓存键契约）
defineOptions({ name: 'SystemOutbox' })

const columns: N1TableColumn[] = [
  { field: 'selection', title: '选择', width: 56, align: 'center', slot: 'selection' },
  { field: 'taskType', title: '任务类型', minWidth: 150 },
  { field: 'idempotencyKey', title: '幂等键', minWidth: 190 },
  { field: 'connectionKey', title: '连接键', minWidth: 140, slot: 'connectionKey' },
  { field: 'isOutbound', title: '投递方向', width: 95, slot: 'isOutbound' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'attempts', title: '重试次数', width: 95, slot: 'attempts' },
  { field: 'nextRunAt', title: '下次执行', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 200, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const statusInfo = ref<OutboxStatusVO | null>(null)
const tableData = ref<OutboxTaskVO[]>([])
const total = ref(0)
const selectedIds = ref<string[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 10,
  status: undefined as OutboxTaskStatus | undefined,
  taskType: '',
  connectionKey: '',
  isOutbound: undefined as boolean | undefined,
})

const detailDrawerRef = ref<InstanceType<typeof OutboxDetailDrawer>>()
const cancelDialogRef = ref<InstanceType<typeof OutboxCancelDialog>>()

const statusCards = computed(() => [
  {
    status: OUTBOX_TASK_STATUS.PENDING,
    code: 'PENDING',
    label: '待执行',
    tagType: 'primary' as const,
    count: statusInfo.value?.counts.pending ?? 0,
  },
  {
    status: OUTBOX_TASK_STATUS.PROCESSING,
    code: 'PROCESSING',
    label: '执行中',
    tagType: 'warning' as const,
    count: statusInfo.value?.counts.processing ?? 0,
  },
  {
    status: OUTBOX_TASK_STATUS.UNKNOWN,
    code: 'UNKNOWN',
    label: '结果未知',
    tagType: 'warning' as const,
    count: statusInfo.value?.counts.unknown ?? 0,
  },
  {
    status: OUTBOX_TASK_STATUS.DEAD,
    code: 'DEAD',
    label: '死信队列',
    tagType: 'danger' as const,
    count: statusInfo.value?.counts.dead ?? 0,
  },
])

const selectedIdSet = computed(() => new Set(selectedIds.value))

const cancellableRowIds = computed(() =>
  tableData.value.filter(row => canCancelOutboxTask(row.status)).map(row => row.id),
)

const isAllCancellableSelected = computed(() =>
  cancellableRowIds.value.length > 0
  && cancellableRowIds.value.every(id => selectedIdSet.value.has(id)),
)

const isIndeterminateSelection = computed(() => {
  if (cancellableRowIds.value.length === 0) {
    return false
  }
  const selectedOnPage = cancellableRowIds.value.filter(id => selectedIdSet.value.has(id)).length
  return selectedOnPage > 0 && selectedOnPage < cancellableRowIds.value.length
})

onMounted(() => {
  refreshAll()
})

async function loadStatus(): Promise<void> {
  statusInfo.value = await getOutboxStatusApi()
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getOutboxTaskPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      status: queryParam.status,
      taskType: queryParam.taskType.trim() || undefined,
      connectionKey: queryParam.connectionKey.trim() || undefined,
      isOutbound: queryParam.isOutbound,
    })
    tableData.value = page.list
    total.value = page.total
    // 清理本页不再存在或不再可取消的选中项
    const validIds = new Set(cancellableRowIds.value)
    selectedIds.value = selectedIds.value.filter(id => validIds.has(id))
  }
  finally {
    loading.value = false
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([loadStatus(), loadTable()])
}

function toggleStatusFilter(status: OutboxTaskStatus): void {
  queryParam.status = queryParam.status === status ? undefined : status
  handleQuery()
}

function handleQuery(): void {
  queryParam.pageNo = 1
  loadTable()
}

function handleReset(): void {
  queryParam.status = undefined
  queryParam.taskType = ''
  queryParam.connectionKey = ''
  queryParam.isOutbound = undefined
  handleQuery()
}

function handlePageChange(pageNo: number): void {
  queryParam.pageNo = pageNo
  loadTable()
}

function handleSizeChange(pageSize: number): void {
  queryParam.pageSize = pageSize
  queryParam.pageNo = 1
  loadTable()
}

function handleToggleRow(id: string, checked: unknown): void {
  if (checked) {
    if (!selectedIdSet.value.has(id)) {
      selectedIds.value = [...selectedIds.value, id]
    }
  }
  else {
    selectedIds.value = selectedIds.value.filter(item => item !== id)
  }
}

function handleToggleSelectAllPage(checked: unknown): void {
  if (checked) {
    selectedIds.value = [...cancellableRowIds.value]
  }
  else {
    clearSelection()
  }
}

function clearSelection(): void {
  selectedIds.value = []
}

function openDetail(task: OutboxTaskVO): void {
  detailDrawerRef.value?.open(task)
}

/** 重放任务：UNKNOWN 状态强制二次告警确认外部未重复投递 */
async function handleReplay(task: OutboxTaskVO): Promise<void> {
  if (!canReplayOutboxTask(task.status)) {
    return
  }
  const isUnknown = task.status === OUTBOX_TASK_STATUS.UNKNOWN
  const message = isUnknown
    ? '该任务外部投递结果未知（UNKNOWN），重放前请确认外部系统未收到重复请求后再重放，避免重复发送。确定继续重放吗？'
    : `确定重放死信任务「${task.taskType}」吗？重放后将重置尝试次数并重新进入待执行队列。`
  const title = isUnknown ? '高风险操作确认' : '重放确认'
  const confirmButtonText = isUnknown ? '确认外部未投递并重放' : '确认重放'

  const confirmed = await ElMessageBox.confirm(message, title, {
    type: 'warning',
    confirmButtonText,
    cancelButtonText: '取消',
  })
    .then(() => true)
    .catch(() => false)

  if (!confirmed) {
    return
  }
  await replayOutboxTaskApi(task.id)
  ElMessage.success('已加入重放队列')
  await refreshAll()
}

function openSingleCancel(task: OutboxTaskVO): void {
  cancelDialogRef.value?.openSingle(task)
}

function openBatchCancel(): void {
  if (selectedIds.value.length === 0) {
    return
  }
  cancelDialogRef.value?.openBatch(selectedIds.value)
}

async function handleCancelled(): Promise<void> {
  clearSelection()
  await refreshAll()
}
</script>

<style scoped>
.pause-banner {
  margin-bottom: 12px;
}

.status-grid {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-bottom: 12px;
}

.stat-card {
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  box-shadow: var(--n1-card-shadow);
  color: var(--n1-text-1);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  text-align: left;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.stat-card:hover {
  background: var(--n1-fill-hover);
}

.stat-card.is-active {
  background: var(--n1-color-primary-bg-light);
  border-color: var(--n1-color-primary);
}

.stat-header {
  align-items: center;
  display: flex;
  justify-content: space-between;
}

.stat-label {
  color: var(--n1-text-2);
  font-size: 13px;
}

.stat-value {
  color: var(--n1-text-1);
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
}

.status-meta-bar {
  align-items: center;
  color: var(--n1-text-2);
  display: flex;
  flex-wrap: wrap;
  font-size: 12px;
  gap: 16px;
  margin-bottom: 12px;
}

.selection-bar {
  align-items: center;
  display: flex;
  gap: 12px;
  margin-bottom: 8px;
}

.selection-count {
  color: var(--n1-text-2);
  font-size: 13px;
}
</style>
