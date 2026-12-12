<!--
  作者: Void
  创建: 2026-12-11

  描述: 增长运营（Growth）AI 文案草稿队列页：生成/降级编辑/重试/采纳与 AI 模型配置
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="目标站点">
          <el-select
            v-model="queryParam.siteId"
            placeholder="全部站点"
            clearable
            style="width: 180px"
            @change="handleQuery"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="site.name"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="草稿类型">
          <el-select
            v-model="queryParam.draftType"
            placeholder="全部"
            clearable
            style="width: 140px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in GROWTH_AI_DRAFT_TYPE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="草稿状态">
          <el-select
            v-model="queryParam.status"
            placeholder="全部"
            clearable
            style="width: 150px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in GROWTH_AI_DRAFT_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
          <el-button @click="handleReset">
            重置
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'growth:ai:manage'"
            @click="openProviderConfig"
          >
            AI 模型配置
          </el-button>
          <el-button
            v-hasPermi="'growth:ai:generate'"
            type="primary"
            @click="openGenerateDialog"
          >
            新建 AI / 人工草稿
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #draftType="{ row }">
          {{ getAiDraftTypeLabel(row.draftType) }}
        </template>
        <template #sourceType="{ row }">
          {{ getAiSourceTypeLabel(row.sourceType) }}
        </template>
        <template #titlePreview="{ row }">
          {{ row.finalContent?.title || row.aiOutput?.title || '-' }}
        </template>
        <template #status="{ row }">
          <el-tag :type="getAiDraftStatusMeta(row.status).tagType" size="small">
            {{ getAiDraftStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'growth:ai:query'"
            link
            type="primary"
            @click="openEditor(row)"
          >
            审校 / 降级编辑
          </el-button>
          <el-button
            v-if="canRetryAiDraft(row.status)"
            v-hasPermi="'growth:ai:generate'"
            link
            type="warning"
            @click="handleRetry(row)"
          >
            重试 AI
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

    <AiProviderDialog ref="providerDialogRef" @changed="loadProviders" />
    <AiDraftGenerateDialog
      ref="generateDialogRef"
      :sites="sites"
      :providers="providers"
      @generated="loadTable"
    />
    <AiDraftEditorDrawer ref="editorDrawerRef" @updated="loadTable" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  GrowthAiDraftStatus,
  GrowthAiDraftType,
  GrowthAiDraftVO,
  GrowthAiProviderVO,
} from '@/api/growth/ai-draft'
import {
  GROWTH_AI_DRAFT_STATUS_OPTIONS,
  GROWTH_AI_DRAFT_TYPE_OPTIONS,
  canRetryAiDraft,
  getAiDraftPageApi,
  getAiDraftStatusMeta,
  getAiDraftTypeLabel,
  getAiProviderListApi,
  getAiSourceTypeLabel,
  retryAiDraftApi,
} from '@/api/growth/ai-draft'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import AiDraftEditorDrawer from '@/views/growth/ai-draft/components/AiDraftEditorDrawer.vue'
import AiDraftGenerateDialog from '@/views/growth/ai-draft/components/AiDraftGenerateDialog.vue'
import AiProviderDialog from '@/views/growth/ai-draft/components/AiProviderDialog.vue'

defineOptions({ name: 'GrowthAiDraft' })

const columns: N1TableColumn[] = [
  { field: 'siteName', title: '目标站点', minWidth: 130 },
  { field: 'locale', title: '语种', width: 85 },
  { field: 'draftType', title: '类型', width: 110, slot: 'draftType' },
  { field: 'titlePreview', title: '标题预览', minWidth: 200, slot: 'titlePreview' },
  { field: 'sourceType', title: '内容来源', width: 135, slot: 'sourceType' },
  { field: 'status', title: '状态', width: 120, slot: 'status' },
  { field: 'lastError', title: '失败诊断', minWidth: 160 },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 185, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const sites = ref<CmsSiteVO[]>([])
const providers = ref<GrowthAiProviderVO[]>([])
const tableData = ref<GrowthAiDraftVO[]>([])
const total = ref(0)

const queryParam = reactive({
  pageNo: 1,
  pageSize: 10,
  siteId: undefined as string | undefined,
  draftType: undefined as GrowthAiDraftType | undefined,
  status: undefined as GrowthAiDraftStatus | undefined,
})

const providerDialogRef = ref<InstanceType<typeof AiProviderDialog>>()
const generateDialogRef = ref<InstanceType<typeof AiDraftGenerateDialog>>()
const editorDrawerRef = ref<InstanceType<typeof AiDraftEditorDrawer>>()

onMounted(() => {
  loadSites()
  loadProviders()
  loadTable()
})

async function loadSites(): Promise<void> {
  try {
    const page = await getSitePageApi({ pageNo: 1, pageSize: 100 })
    sites.value = page.list
  }
  catch {
    sites.value = []
  }
}

async function loadProviders(): Promise<void> {
  try {
    providers.value = await getAiProviderListApi()
  }
  catch {
    providers.value = []
  }
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getAiDraftPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      siteId: queryParam.siteId,
      draftType: queryParam.draftType,
      status: queryParam.status,
    })
    tableData.value = page.list
    total.value = page.total
  }
  finally {
    loading.value = false
  }
}

function handleQuery(): void {
  queryParam.pageNo = 1
  loadTable()
}

function handleReset(): void {
  queryParam.siteId = undefined
  queryParam.draftType = undefined
  queryParam.status = undefined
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

function openProviderConfig(): void {
  providerDialogRef.value?.open()
}

function openGenerateDialog(): void {
  generateDialogRef.value?.open(queryParam.siteId)
}

function openEditor(row: GrowthAiDraftVO): void {
  editorDrawerRef.value?.open(row)
}

async function handleRetry(row: GrowthAiDraftVO): Promise<void> {
  await retryAiDraftApi(row.id)
  ElMessage.success('已重新入队 AI 生成')
  await loadTable()
}
</script>
