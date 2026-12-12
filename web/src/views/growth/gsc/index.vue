<!--
  作者: Void
  创建: 2026-12-11

  描述: 增长运营（Growth）GSC 搜索监测与 SEO 优化待办页：站点授权同步、页面聚合指标查询与待办闭环处理
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="GSC 站点授权" name="connection">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="站点筛选">
              <el-select
                v-model="connSiteId"
                placeholder="全部站点"
                clearable
                style="width: 200px"
                @change="loadConnections"
              >
                <el-option
                  v-for="site in sites"
                  :key="site.id"
                  :label="site.name"
                  :value="site.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadConnections">
                刷新
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'growth:gsc:manage'"
                type="primary"
                @click="openConfigConnection()"
              >
                绑定站点 GSC
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="页面聚合指标" name="metric">
          <el-form class="search-bar" inline :model="metricQuery" @submit.prevent>
            <el-form-item label="站点">
              <el-select
                v-model="metricQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 180px"
                @change="handleMetricQuery"
              >
                <el-option
                  v-for="site in sites"
                  :key="site.id"
                  :label="site.name"
                  :value="site.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="日期范围">
              <el-date-picker
                v-model="metricDateRange"
                type="daterange"
                value-format="YYYY-MM-DD"
                range-separator="至"
                start-placeholder="开始日期"
                end-placeholder="结束日期"
              />
            </el-form-item>
            <el-form-item label="页面 URL">
              <el-input
                v-model="metricQuery.pageUrl"
                placeholder="URL 关键字匹配"
                clearable
                @keyup.enter="handleMetricQuery"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleMetricQuery">
                查询
              </el-button>
              <el-button @click="handleMetricReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="SEO 优化待办" name="todo">
          <el-form class="search-bar" inline :model="todoQuery" @submit.prevent>
            <el-form-item label="站点">
              <el-select
                v-model="todoQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 170px"
                @change="handleTodoQuery"
              >
                <el-option
                  v-for="site in sites"
                  :key="site.id"
                  :label="site.name"
                  :value="site.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="问题类型">
              <el-select
                v-model="todoQuery.issueType"
                placeholder="全部"
                clearable
                style="width: 150px"
                @change="handleTodoQuery"
              >
                <el-option
                  v-for="item in GROWTH_SEO_TODO_ISSUE_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="todoQuery.status"
                placeholder="全部"
                clearable
                style="width: 130px"
                @change="handleTodoQuery"
              >
                <el-option
                  v-for="item in GROWTH_SEO_TODO_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleTodoQuery">
                查询
              </el-button>
              <el-button @click="handleTodoReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'connection'" class="table-card">
      <N1Table
        persist-key="GrowthGsc:connections"
        :columns="connectionColumns"
        :data="connections"
        :loading="connLoading"
      >
        <template #authType="{ row }">
          {{ row.authType === 2 ? 'Service Account JSON' : 'OAuth Refresh Token' }}
        </template>
        <template #syncStatus="{ row }">
          <el-tag :type="getGscSyncStatusMeta(row.syncStatus).tagType" size="small">
            {{ getGscSyncStatusMeta(row.syncStatus).label }}
          </el-tag>
        </template>
        <template #isEnabled="{ row }">
          <el-tag :type="row.isEnabled ? 'success' : 'info'" size="small">
            {{ row.isEnabled ? '已启用' : '已停用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'growth:gsc:manage'"
            link
            type="primary"
            @click="openConfigConnection(row)"
          >
            授权配置
          </el-button>
          <el-button
            v-hasPermi="'growth:gsc:sync'"
            link
            type="success"
            :disabled="!row.isEnabled"
            @click="handleTriggerSync(row)"
          >
            立即同步
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <el-card v-else-if="activeTab === 'metric'" class="table-card">
      <N1Table
        persist-key="GrowthGsc:metrics"
        :columns="metricColumns"
        :data="metricList"
        :loading="metricLoading"
      >
        <template #ctr="{ row }">
          {{ formatCtrPercent(row.ctr) }}
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="metricTotal"
        :current-page="metricQuery.pageNo"
        :page-size="metricQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleMetricPageChange"
        @size-change="handleMetricSizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="GrowthGsc:todos"
        :columns="todoColumns"
        :data="todoList"
        :loading="todoLoading"
      >
        <template #issueType="{ row }">
          <el-tag :type="getSeoTodoIssueMeta(row.issueType).tagType" size="small">
            {{ getSeoTodoIssueMeta(row.issueType).label }}
          </el-tag>
        </template>
        <template #severity="{ row }">
          <el-tag :type="getSeoTodoSeverityMeta(row.severity).tagType" size="small">
            {{ getSeoTodoSeverityMeta(row.severity).label }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getSeoTodoStatusMeta(row.status).tagType" size="small">
            {{ getSeoTodoStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-if="row.status === GROWTH_SEO_TODO_STATUS.OPEN"
            v-hasPermi="'growth:gsc:todo-update'"
            link
            type="primary"
            @click="handleUpdateTodoStatus(row, GROWTH_SEO_TODO_STATUS.IN_PROGRESS)"
          >
            开始处理
          </el-button>
          <el-button
            v-if="row.status === GROWTH_SEO_TODO_STATUS.OPEN || row.status === GROWTH_SEO_TODO_STATUS.IN_PROGRESS"
            v-hasPermi="'growth:gsc:todo-update'"
            link
            type="success"
            @click="handleUpdateTodoStatus(row, GROWTH_SEO_TODO_STATUS.RESOLVED)"
          >
            标记完成
          </el-button>
          <el-button
            v-if="row.status === GROWTH_SEO_TODO_STATUS.OPEN || row.status === GROWTH_SEO_TODO_STATUS.IN_PROGRESS"
            v-hasPermi="'growth:gsc:todo-update'"
            link
            type="info"
            @click="handleUpdateTodoStatus(row, GROWTH_SEO_TODO_STATUS.IGNORED)"
          >
            忽略
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="todoTotal"
        :current-page="todoQuery.pageNo"
        :page-size="todoQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleTodoPageChange"
        @size-change="handleTodoSizeChange"
      />
    </el-card>

    <GscConnectionDialog
      ref="connDialogRef"
      :sites="sites"
      @saved="loadConnections"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  GrowthGscConnectionVO,
  GrowthGscPageMetricVO,
  GrowthSeoTodoStatus,
  GrowthSeoTodoVO,
} from '@/api/growth/gsc'
import {
  GROWTH_SEO_TODO_ISSUE_OPTIONS,
  GROWTH_SEO_TODO_STATUS,
  GROWTH_SEO_TODO_STATUS_OPTIONS,
  formatCtrPercent,
  getGscConnectionsApi,
  getGscMetricsApi,
  getGscSyncStatusMeta,
  getSeoTodoIssueMeta,
  getSeoTodoPageApi,
  getSeoTodoSeverityMeta,
  getSeoTodoStatusMeta,
  syncGscConnectionApi,
  updateSeoTodoApi,
} from '@/api/growth/gsc'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import GscConnectionDialog from '@/views/growth/gsc/components/GscConnectionDialog.vue'

defineOptions({ name: 'GrowthGsc' })

const connectionColumns: N1TableColumn[] = [
  { field: 'siteName', title: '站点名称', minWidth: 140 },
  { field: 'propertyUri', title: 'GSC Property URI', minWidth: 210 },
  { field: 'authType', title: '授权方式', width: 150, slot: 'authType' },
  { field: 'syncStatus', title: '同步状态', width: 120, slot: 'syncStatus' },
  { field: 'lastSyncDate', title: '最新指标日期', width: 120 },
  { field: 'lastSyncedAt', title: '最近同步时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'lastError', title: '失败诊断', minWidth: 180 },
  { field: 'isEnabled', title: '定期同步', width: 95, slot: 'isEnabled' },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const metricColumns: N1TableColumn[] = [
  { field: 'metricDate', title: '日期', width: 115 },
  { field: 'pageUrl', title: '页面规范 URL', minWidth: 280 },
  { field: 'impressions', title: '展现', width: 100, align: 'right' },
  { field: 'clicks', title: '点击', width: 90, align: 'right' },
  { field: 'ctr', title: 'CTR', width: 95, align: 'right', slot: 'ctr' },
  { field: 'avgPosition', title: '平均排名', width: 100, align: 'right' },
  { field: 'indexStatus', title: '索引状态', minWidth: 140 },
]

const todoColumns: N1TableColumn[] = [
  { field: 'siteName', title: '站点', minWidth: 130 },
  { field: 'pageUrl', title: '问题页面 URL', minWidth: 240 },
  { field: 'issueType', title: '问题类型', width: 130, slot: 'issueType' },
  { field: 'severity', title: '优先级', width: 85, slot: 'severity' },
  { field: 'summary', title: '触发指标摘要', minWidth: 240 },
  { field: 'status', title: '状态', width: 95, slot: 'status' },
  { field: 'createTime', title: '发现时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 200, fixed: 'right', slot: 'action' },
]

const activeTab = ref<'connection' | 'metric' | 'todo'>('connection')
const sites = ref<CmsSiteVO[]>([])

const connLoading = ref(false)
const connSiteId = ref<string | undefined>(undefined)
const connections = ref<GrowthGscConnectionVO[]>([])

const metricLoading = ref(false)
const metricDateRange = ref<[string, string] | null>(null)
const metricList = ref<GrowthGscPageMetricVO[]>([])
const metricTotal = ref(0)
const metricQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  siteId: undefined as string | undefined,
  pageUrl: '',
})

const todoLoading = ref(false)
const todoList = ref<GrowthSeoTodoVO[]>([])
const todoTotal = ref(0)
const todoQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  siteId: undefined as string | undefined,
  issueType: undefined as number | undefined,
  status: undefined as GrowthSeoTodoStatus | undefined,
})

const connDialogRef = ref<InstanceType<typeof GscConnectionDialog>>()

onMounted(() => {
  loadSites()
  loadConnections()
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

async function loadConnections(): Promise<void> {
  connLoading.value = true
  try {
    connections.value = await getGscConnectionsApi({ siteId: connSiteId.value })
  }
  finally {
    connLoading.value = false
  }
}

async function loadMetrics(): Promise<void> {
  metricLoading.value = true
  try {
    const page = await getGscMetricsApi({
      pageNo: metricQuery.pageNo,
      pageSize: metricQuery.pageSize,
      siteId: metricQuery.siteId,
      startDate: metricDateRange.value?.[0],
      endDate: metricDateRange.value?.[1],
      pageUrl: metricQuery.pageUrl.trim() || undefined,
    })
    metricList.value = page.list
    metricTotal.value = page.total
  }
  finally {
    metricLoading.value = false
  }
}

async function loadTodos(): Promise<void> {
  todoLoading.value = true
  try {
    const page = await getSeoTodoPageApi({
      pageNo: todoQuery.pageNo,
      pageSize: todoQuery.pageSize,
      siteId: todoQuery.siteId,
      issueType: todoQuery.issueType,
      status: todoQuery.status,
    })
    todoList.value = page.list
    todoTotal.value = page.total
  }
  finally {
    todoLoading.value = false
  }
}

function handleTabChange(tab: string | number): void {
  if (tab === 'metric' && metricList.value.length === 0) {
    loadMetrics()
  }
  else if (tab === 'todo' && todoList.value.length === 0) {
    loadTodos()
  }
}

function openConfigConnection(conn?: GrowthGscConnectionVO): void {
  connDialogRef.value?.open(conn)
}

async function handleTriggerSync(conn: GrowthGscConnectionVO): Promise<void> {
  await syncGscConnectionApi(conn.siteId)
  ElMessage.success('GSC 页面聚合同步任务已入队')
  await loadConnections()
}

function handleMetricQuery(): void {
  metricQuery.pageNo = 1
  loadMetrics()
}

function handleMetricReset(): void {
  metricQuery.siteId = undefined
  metricQuery.pageUrl = ''
  metricDateRange.value = null
  handleMetricQuery()
}

function handleMetricPageChange(pageNo: number): void {
  metricQuery.pageNo = pageNo
  loadMetrics()
}

function handleMetricSizeChange(pageSize: number): void {
  metricQuery.pageSize = pageSize
  metricQuery.pageNo = 1
  loadMetrics()
}

function handleTodoQuery(): void {
  todoQuery.pageNo = 1
  loadTodos()
}

function handleTodoReset(): void {
  todoQuery.siteId = undefined
  todoQuery.issueType = undefined
  todoQuery.status = undefined
  handleTodoQuery()
}

function handleTodoPageChange(pageNo: number): void {
  todoQuery.pageNo = pageNo
  loadTodos()
}

function handleTodoSizeChange(pageSize: number): void {
  todoQuery.pageSize = pageSize
  todoQuery.pageNo = 1
  loadTodos()
}

async function handleUpdateTodoStatus(
  todo: GrowthSeoTodoVO,
  status: GrowthSeoTodoStatus,
): Promise<void> {
  await updateSeoTodoApi(todo.id, { status })
  ElMessage.success('SEO 待办状态已更新')
  await loadTodos()
}
</script>
