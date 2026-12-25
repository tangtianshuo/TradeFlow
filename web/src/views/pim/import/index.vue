<!--
  作者: Void
  创建: 2026-12-11

  描述: 商品中心（PIM）通用表格导入向导（解析表头 -> 列映射 -> 预检明细 -> 幂等执行）与图片转存重试队列
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="通用表格导入向导" name="import">
          <el-steps
            :active="wizardStep"
            finish-status="success"
            align-center
            class="import-steps"
          >
            <el-step title="1. 上传样表解析表头" />
            <el-step title="2. 列映射与预检" />
            <el-step title="3. 预检结果与错误明细" />
            <el-step title="4. 执行结果" />
          </el-steps>

          <!-- Step 0: 上传 CSV/XLSX -->
          <div v-if="wizardStep === 0" class="step-panel">
            <el-upload
              drag
              :show-file-list="false"
              accept=".csv,.xlsx"
              :http-request="handleFileUpload"
              :disabled="uploading"
            >
              <div class="upload-hint">
                <p class="upload-title">
                  {{ uploading ? '正在解析表头，请稍候...' : '拖拽 CSV / XLSX 文件到此处，或点击选择文件' }}
                </p>
                <p class="upload-sub">
                  支持任意供应商中英文表头；重复 SKU 将在预检阶段自动标错或幂等跳过
                </p>
              </div>
            </el-upload>
          </div>

          <!-- Step 1: 列映射 -->
          <div v-if="wizardStep === 1 && parsedResult" class="step-panel">
            <div class="wizard-toolbar">
              <span>
                已上传文件：<strong>{{ parsedResult.fileName }}</strong>
                （共识别 {{ parsedResult.headers.length }} 列）
              </span>
              <div class="toolbar-actions">
                <el-button @click="resetWizard">
                  重新上传
                </el-button>
                <el-button
                  v-hasPermi="'pim:import:execute'"
                  type="primary"
                  :loading="prechecking"
                  @click="handleRunPrecheck"
                >
                  执行预检
                </el-button>
              </div>
            </div>

            <div class="mapping-grid">
              <div
                v-for="field in PIM_IMPORT_STANDARD_FIELDS"
                :key="field.key"
                class="mapping-item"
              >
                <span class="mapping-label">
                  <span v-if="field.required" class="required-star">*</span>
                  {{ field.label }}
                </span>
                <el-select
                  v-model="columnMapping[field.key]"
                  clearable
                  placeholder="不映射 / 留空"
                  style="width: 100%"
                >
                  <el-option
                    v-for="header in parsedResult.headers"
                    :key="header"
                    :label="header"
                    :value="header"
                  />
                </el-select>
              </div>
            </div>

            <div v-if="parsedResult.previewRows.length > 0" class="sample-preview">
              <div class="section-subtitle">
                样本行预览（前 {{ parsedResult.previewRows.length }} 行，共 {{ parsedResult.totalRows }} 行）
              </div>
              <N1Table
                persist-key="PimImport:sample"
                :columns="sampleColumns"
                :data="parsedResult.previewRows"
              />
            </div>
          </div>

          <!-- Step 2: 预检结果与错误明细 -->
          <div v-if="wizardStep === 2 && currentBatch" class="step-panel">
            <div class="stat-grid">
              <div class="stat-card">
                <span class="stat-label">总行数</span>
                <span class="stat-value">{{ currentBatch.totalRows }}</span>
              </div>
              <div class="stat-card">
                <span class="stat-label">预计新增 (CREATE)</span>
                <span class="stat-value">{{ currentBatch.createCount }}</span>
              </div>
              <div class="stat-card">
                <span class="stat-label">预计更新 (UPDATE)</span>
                <span class="stat-value">{{ currentBatch.updateCount }}</span>
              </div>
              <div class="stat-card">
                <span class="stat-label">幂等跳过 (SKIP)</span>
                <span class="stat-value">{{ currentBatch.skipCount }}</span>
              </div>
              <div class="stat-card">
                <span class="stat-label">错误行 (ERROR)</span>
                <span class="stat-value error-count">{{ currentBatch.errorCount }}</span>
              </div>
            </div>

            <div class="wizard-toolbar">
              <el-form inline :model="rowQuery" @submit.prevent>
                <el-form-item label="行动作">
                  <el-select
                    v-model="rowQuery.action"
                    placeholder="全部"
                    clearable
                    style="width: 150px"
                    @change="handleRowQuery"
                  >
                    <el-option label="新增 CREATE" :value="PIM_IMPORT_ROW_ACTION.CREATE" />
                    <el-option label="更新 UPDATE" :value="PIM_IMPORT_ROW_ACTION.UPDATE" />
                    <el-option label="跳过 SKIP" :value="PIM_IMPORT_ROW_ACTION.SKIP" />
                    <el-option label="异常 ERROR" :value="PIM_IMPORT_ROW_ACTION.ERROR" />
                  </el-select>
                </el-form-item>
                <el-form-item label="SKU 编码">
                  <el-input
                    v-model="rowQuery.keyword"
                    placeholder="按 SKU 搜索"
                    clearable
                    @keyup.enter="handleRowQuery"
                  />
                </el-form-item>
                <el-form-item>
                  <el-button type="primary" @click="handleRowQuery">
                    筛选
                  </el-button>
                </el-form-item>
              </el-form>

              <div class="toolbar-actions">
                <el-checkbox v-model="skipErrors">
                  跳过错误行执行
                </el-checkbox>
                <el-button @click="wizardStep = 1">
                  返回改映射
                </el-button>
                <el-button
                  v-hasPermi="'pim:import:execute'"
                  type="primary"
                  :loading="committing"
                  :disabled="!canCommit"
                  @click="handleCommitImport"
                >
                  确认执行导入
                </el-button>
              </div>
            </div>

            <N1Table
              persist-key="PimImport:rows"
              :columns="rowColumns"
              :data="importRows"
              :loading="rowsLoading"
            >
              <template #skuCode="{ row }">
                <div class="row-sku-cell">
                  <span>{{ row.skuCode || '-' }}</span>
                  <el-tag v-if="row.matchedByAlias" type="warning" size="small">
                    命中历史别名
                  </el-tag>
                </div>
              </template>
              <template #actionType="{ row }">
                <el-tag :type="getImportRowActionMeta(row.action).tagType" size="small">
                  {{ getImportRowActionMeta(row.action).label }}
                </el-tag>
              </template>
              <template #errors="{ row }">
                <span v-if="row.errorMessages?.length" class="error-text">
                  {{ row.errorMessages.join('；') }}
                </span>
                <span v-else>-</span>
              </template>
            </N1Table>

            <el-pagination
              class="pagination-bar"
              layout="total, sizes, prev, pager, next, jumper"
              :total="rowsTotal"
              :current-page="rowQuery.pageNo"
              :page-size="rowQuery.pageSize"
              :page-sizes="[10, 20, 50, 100]"
              @current-change="handleRowPageChange"
              @size-change="handleRowSizeChange"
            />
          </div>

          <!-- Step 3: 导入执行完成 -->
          <div v-if="wizardStep === 3 && commitResult" class="step-panel">
            <el-result
              icon="success"
              title="批量导入执行完成"
              :sub-title="`批次状态：${getImportBatchStatusMeta(commitResult.batch.status).label}`"
            >
              <template #extra>
                <div class="commit-summary">
                  <span>新增：{{ commitResult.batch.createCount }} 条</span>
                  <span>更新：{{ commitResult.batch.updateCount }} 条</span>
                  <span>跳过：{{ commitResult.batch.skipCount }} 条</span>
                  <span>图片转存任务入队：{{ commitResult.mediaTaskCount }} 条</span>
                </div>
                <div class="toolbar-actions">
                  <el-button @click="resetWizard">
                    继续导入新文件
                  </el-button>
                  <el-button type="primary" @click="jumpToMediaQueue">
                    查看图片转存队列
                  </el-button>
                </div>
              </template>
            </el-result>
          </div>
        </el-tab-pane>

        <el-tab-pane label="图片转存与重试队列" name="media">
          <el-form class="search-bar" inline :model="mediaQuery" @submit.prevent>
            <el-form-item label="任务状态">
              <el-select
                v-model="mediaQuery.status"
                placeholder="全部"
                clearable
                style="width: 140px"
                @change="handleMediaQuery"
              >
                <el-option
                  v-for="item in PIM_MEDIA_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="批次 ID">
              <el-input
                v-model="mediaQuery.batchId"
                placeholder="按导入批次筛选"
                clearable
                @keyup.enter="handleMediaQuery"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleMediaQuery">
                查询
              </el-button>
              <el-button @click="handleMediaReset">
                重置
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'pim:media:retry'"
                type="warning"
                :disabled="selectedMediaIds.length === 0"
                @click="handleBatchRetryMedia"
              >
                批量重试失败项{{ selectedMediaIds.length ? ` (${selectedMediaIds.length})` : '' }}
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'media'" class="table-card">
      <div class="selection-bar">
        <el-checkbox
          :model-value="isAllRetryableSelected"
          :indeterminate="isMediaIndeterminate"
          :disabled="retryableMediaIds.length === 0"
          @change="toggleSelectAllMedia"
        >
          全选本页失败任务
        </el-checkbox>
        <span v-if="selectedMediaIds.length > 0" class="selection-count">
          已选 {{ selectedMediaIds.length }} 项
        </span>
      </div>

      <N1Table
        persist-key="PimImport:media"
        :columns="mediaColumns"
        :data="mediaList"
        :loading="mediaLoading"
      >
        <template #selection="{ row }">
          <el-checkbox
            :model-value="selectedMediaSet.has(row.id)"
            :disabled="!canRetryMediaTask(row.status)"
            @change="toggleMediaRow(row.id, $event)"
          />
        </template>
        <template #status="{ row }">
          <el-tag :type="getMediaTaskStatusMeta(row.status).tagType" size="small">
            {{ getMediaTaskStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'pim:media:retry'"
            link
            type="warning"
            :disabled="!canRetryMediaTask(row.status)"
            @click="handleRetrySingleMedia(row)"
          >
            重试
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="mediaTotal"
        :current-page="mediaQuery.pageNo"
        :page-size="mediaQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleMediaPageChange"
        @size-change="handleMediaSizeChange"
      />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, type UploadRequestOptions } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import type {
  PimImportBatchVO,
  PimImportCommitResult,
  PimImportParseResult,
  PimImportRowAction,
  PimImportRowVO,
  PimMediaTaskStatus,
  PimMediaTaskVO,
} from '@/api/pim/import'
import {
  PIM_IMPORT_ROW_ACTION,
  PIM_IMPORT_STANDARD_FIELDS,
  PIM_MEDIA_STATUS_OPTIONS,
  batchRetryMediaTasksApi,
  buildAutoColumnMapping,
  canCommitImportBatch,
  canRetryMediaTask,
  commitImportApi,
  getImportBatchStatusMeta,
  getImportRowActionMeta,
  getImportRowsApi,
  getMediaTaskPageApi,
  getMediaTaskStatusMeta,
  parseImportHeadersApi,
  precheckImportApi,
  retryMediaTaskApi,
} from '@/api/pim/import'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'PimImport' })

const rowColumns: N1TableColumn[] = [
  { field: 'rowNo', title: '行号', width: 75, align: 'center' },
  { field: 'skuCode', title: 'SKU 编码', minWidth: 180, slot: 'skuCode' },
  { field: 'action', title: '预检结论', width: 140, slot: 'actionType' },
  { field: 'errorMessages', title: '错误详情', minWidth: 260, slot: 'errors' },
]

const mediaColumns: N1TableColumn[] = [
  { field: 'selection', title: '选择', width: 56, align: 'center', slot: 'selection' },
  { field: 'skuCode', title: 'SKU 编码', minWidth: 140 },
  { field: 'sourceUrl', title: '远程图片 URL', minWidth: 220 },
  { field: 'targetStorageKey', title: '转存对象键', minWidth: 200 },
  { field: 'status', title: '状态', width: 100, slot: 'status' },
  { field: 'retryCount', title: '重试次数', width: 90, align: 'center' },
  { field: 'lastError', title: '失败原因', minWidth: 200 },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 90, fixed: 'right', slot: 'action' },
]

const activeTab = ref<'import' | 'media'>('import')
const wizardStep = ref(0)
const uploading = ref(false)
const prechecking = ref(false)
const committing = ref(false)

const rawFile = ref<File | null>(null)
const parsedResult = ref<PimImportParseResult | null>(null)
const columnMapping = reactive<Record<string, string>>({})
const currentBatch = ref<PimImportBatchVO | null>(null)
const skipErrors = ref(false)
const commitResult = ref<PimImportCommitResult | null>(null)

const rowsLoading = ref(false)
const importRows = ref<PimImportRowVO[]>([])
const rowsTotal = ref(0)
const rowQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  action: undefined as PimImportRowAction | undefined,
  keyword: '',
})

const mediaLoading = ref(false)
const mediaList = ref<PimMediaTaskVO[]>([])
const mediaTotal = ref(0)
const selectedMediaIds = ref<string[]>([])
const mediaQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  status: undefined as PimMediaTaskStatus | undefined,
  batchId: '',
})

const sampleColumns = computed<N1TableColumn[]>(() =>
  (parsedResult.value?.headers ?? []).map(header => ({
    field: header,
    title: header,
    minWidth: 130,
  })),
)

const canCommit = computed(() => canCommitImportBatch(currentBatch.value, skipErrors.value))
const selectedMediaSet = computed(() => new Set(selectedMediaIds.value))
const retryableMediaIds = computed(() =>
  mediaList.value.filter(item => canRetryMediaTask(item.status)).map(item => item.id),
)
const isAllRetryableSelected = computed(() =>
  retryableMediaIds.value.length > 0
  && retryableMediaIds.value.every(id => selectedMediaSet.value.has(id)),
)
const isMediaIndeterminate = computed(() => {
  const count = retryableMediaIds.value.filter(id => selectedMediaSet.value.has(id)).length
  return count > 0 && count < retryableMediaIds.value.length
})

onMounted(() => {
  loadMediaTable()
})

function handleTabChange(tab: string | number): void {
  if (tab === 'media') {
    loadMediaTable()
  }
}

async function handleFileUpload(options: UploadRequestOptions): Promise<void> {
  uploading.value = true
  try {
    const file = options.file as File
    const result = await parseImportHeadersApi(file)
    rawFile.value = file
    parsedResult.value = result
    for (const key of Object.keys(columnMapping)) {
      delete columnMapping[key]
    }
    Object.assign(columnMapping, buildAutoColumnMapping(result.headers))
    wizardStep.value = 1
    ElMessage.success('表头解析成功，请确认列映射')
  }
  finally {
    uploading.value = false
  }
}

async function handleRunPrecheck(): Promise<void> {
  if (!parsedResult.value || !rawFile.value) {
    return
  }
  if (!columnMapping.skuCode) {
    ElMessage.warning('必须先映射「SKU 编码」列')
    return
  }
  prechecking.value = true
  try {
    const cleanMapping: Record<string, string> = {}
    for (const [key, val] of Object.entries(columnMapping)) {
      if (val) {
        cleanMapping[key] = val
      }
    }
    currentBatch.value = await precheckImportApi(rawFile.value, cleanMapping)
    skipErrors.value = false
    rowQuery.pageNo = 1
    rowQuery.action = undefined
    rowQuery.keyword = ''
    wizardStep.value = 2
    await loadImportRows()
  }
  finally {
    prechecking.value = false
  }
}

async function loadImportRows(): Promise<void> {
  if (!currentBatch.value) {
    return
  }
  rowsLoading.value = true
  try {
    const page = await getImportRowsApi(currentBatch.value.id, {
      pageNo: rowQuery.pageNo,
      pageSize: rowQuery.pageSize,
      action: rowQuery.action,
      keyword: rowQuery.keyword.trim() || undefined,
    })
    importRows.value = page.list
    rowsTotal.value = page.total
  }
  finally {
    rowsLoading.value = false
  }
}

function handleRowQuery(): void {
  rowQuery.pageNo = 1
  loadImportRows()
}

function handleRowPageChange(pageNo: number): void {
  rowQuery.pageNo = pageNo
  loadImportRows()
}

function handleRowSizeChange(pageSize: number): void {
  rowQuery.pageSize = pageSize
  rowQuery.pageNo = 1
  loadImportRows()
}

async function handleCommitImport(): Promise<void> {
  if (!currentBatch.value) {
    return
  }
  committing.value = true
  try {
    commitResult.value = await commitImportApi(currentBatch.value.id, {
      skipErrors: skipErrors.value,
    })
    wizardStep.value = 3
    ElMessage.success('增量导入执行成功')
  }
  finally {
    committing.value = false
  }
}

function resetWizard(): void {
  wizardStep.value = 0
  rawFile.value = null
  parsedResult.value = null
  currentBatch.value = null
  commitResult.value = null
  importRows.value = []
  rowsTotal.value = 0
  skipErrors.value = false
}

function jumpToMediaQueue(): void {
  if (commitResult.value) {
    mediaQuery.batchId = commitResult.value.batch.id
  }
  activeTab.value = 'media'
  handleMediaQuery()
}

async function loadMediaTable(): Promise<void> {
  mediaLoading.value = true
  try {
    const page = await getMediaTaskPageApi({
      pageNo: mediaQuery.pageNo,
      pageSize: mediaQuery.pageSize,
      status: mediaQuery.status,
      batchId: mediaQuery.batchId.trim() || undefined,
    })
    mediaList.value = page.list
    mediaTotal.value = page.total
    const validSet = new Set(retryableMediaIds.value)
    selectedMediaIds.value = selectedMediaIds.value.filter(id => validSet.has(id))
  }
  finally {
    mediaLoading.value = false
  }
}

function handleMediaQuery(): void {
  mediaQuery.pageNo = 1
  loadMediaTable()
}

function handleMediaReset(): void {
  mediaQuery.status = undefined
  mediaQuery.batchId = ''
  handleMediaQuery()
}

function handleMediaPageChange(pageNo: number): void {
  mediaQuery.pageNo = pageNo
  loadMediaTable()
}

function handleMediaSizeChange(pageSize: number): void {
  mediaQuery.pageSize = pageSize
  mediaQuery.pageNo = 1
  loadMediaTable()
}

function toggleMediaRow(id: string, checked: unknown): void {
  if (checked) {
    if (!selectedMediaSet.value.has(id)) {
      selectedMediaIds.value = [...selectedMediaIds.value, id]
    }
  }
  else {
    selectedMediaIds.value = selectedMediaIds.value.filter(item => item !== id)
  }
}

function toggleSelectAllMedia(checked: unknown): void {
  selectedMediaIds.value = checked ? [...retryableMediaIds.value] : []
}

async function handleRetrySingleMedia(task: PimMediaTaskVO): Promise<void> {
  await retryMediaTaskApi(task.id)
  ElMessage.success('已重新入队转存')
  await loadMediaTable()
}

async function handleBatchRetryMedia(): Promise<void> {
  if (selectedMediaIds.value.length === 0) {
    return
  }
  await batchRetryMediaTasksApi(selectedMediaIds.value)
  ElMessage.success(`已重新入队 ${selectedMediaIds.value.length} 条图片任务`)
  selectedMediaIds.value = []
  await loadMediaTable()
}
</script>

<style scoped>
.import-steps {
  margin-bottom: 20px;
}

.step-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.upload-hint {
  padding: 24px 12px;
}

.upload-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.upload-sub {
  margin: 0;
  font-size: 13px;
  color: var(--n1-text-2);
}

.wizard-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mapping-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.mapping-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.mapping-label {
  font-size: 13px;
  color: var(--n1-text-1);
  font-weight: 500;
}

.required-star {
  color: var(--n1-board-status-bad);
  margin-right: 4px;
}

.section-subtitle {
  font-weight: 600;
  color: var(--n1-text-1);
  margin-bottom: 8px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}

.stat-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
}

.stat-label {
  font-size: 12px;
  color: var(--n1-text-2);
}

.stat-value {
  font-size: 22px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.error-count,
.error-text {
  color: var(--n1-board-status-bad);
}

.row-sku-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}

.commit-summary {
  display: flex;
  justify-content: center;
  gap: 18px;
  margin-bottom: 16px;
  color: var(--n1-text-2);
}

.selection-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.selection-count {
  font-size: 13px;
  color: var(--n1-text-2);
}
</style>
