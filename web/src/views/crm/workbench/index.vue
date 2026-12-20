<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）销售工作台页：我的待接单/待首复/逾期/售后复购待办与主管团队队列
-->
<template>
  <div class="page-container">
    <div v-if="activeTab === 'mine' && workbenchSummary" class="status-grid">
      <div class="stat-card">
        <div class="stat-label">
          待接单
        </div>
        <div class="stat-value">
          {{ workbenchSummary.pendingAcceptCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          待首复
        </div>
        <div class="stat-value">
          {{ workbenchSummary.pendingFirstReplyCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          逾期跟进
        </div>
        <div class="stat-value alert-value">
          {{ workbenchSummary.overdueFollowCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          售后 / 复购待办
        </div>
        <div class="stat-value">
          {{ workbenchSummary.afterSalesRepurchaseCount }}
        </div>
      </div>
    </div>

    <div v-else-if="activeTab === 'team' && teamSummary" class="status-grid team-grid">
      <div class="stat-card">
        <div class="stat-label">
          待分配
        </div>
        <div class="stat-value">
          {{ teamSummary.unassignedCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          公海池
        </div>
        <div class="stat-value">
          {{ teamSummary.publicPoolCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          跨站/身份待裁决
        </div>
        <div class="stat-value alert-value">
          {{ teamSummary.disputedCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          SLA 超时升级
        </div>
        <div class="stat-value alert-value">
          {{ teamSummary.slaEscalatedCount }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          离职交接中
        </div>
        <div class="stat-value">
          {{ teamSummary.pendingHandoverCount }}
        </div>
      </div>
    </div>

    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="我的工作台" name="mine">
          <el-form class="search-bar" inline :model="myQuery" @submit.prevent>
            <el-form-item label="站点">
              <el-select
                v-model="myQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 170px"
                @change="handleMyQuery"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="待办类型">
              <el-select
                v-model="myQuery.todoType"
                placeholder="全部类型"
                clearable
                style="width: 140px"
                @change="handleMyQuery"
              >
                <el-option
                  v-for="item in CRM_TODO_TYPE_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="myQuery.status"
                placeholder="全部状态"
                clearable
                style="width: 120px"
                @change="handleMyQuery"
              >
                <el-option
                  v-for="item in CRM_TODO_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="仅看逾期">
              <el-switch v-model="myQuery.overdueOnly" @change="handleMyQuery" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleMyQuery">
                查询
              </el-button>
              <el-button @click="handleMyReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane v-if="canViewTeamQueue" label="主管团队队列" name="team">
          <el-form class="search-bar" inline :model="teamQuery" @submit.prevent>
            <el-form-item label="站点">
              <el-select
                v-model="teamQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 170px"
                @change="handleTeamQuery"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="队列分类">
              <el-select
                v-model="teamQuery.queueType"
                placeholder="全部队列"
                clearable
                style="width: 160px"
                @change="handleTeamQuery"
              >
                <el-option label="待分配" value="UNASSIGNED" />
                <el-option label="公海池" value="PUBLIC_POOL" />
                <el-option label="待裁决" value="DISPUTED" />
                <el-option label="SLA 超时升级" value="SLA_ESCALATED" />
                <el-option label="离职交接" value="HANDOVER" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleTeamQuery">
                查询
              </el-button>
              <el-button @click="handleTeamReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'mine'" class="table-card">
      <N1Table
        persist-key="CrmWorkbench:mine"
        :columns="myColumns"
        :data="myTodos"
        :loading="myLoading"
      >
        <template #todoType="{ row }">
          <el-tag :type="getCrmTodoTypeMeta(row.todoType).tagType" size="small">
            {{ getCrmTodoTypeMeta(row.todoType).label }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getCrmTodoStatusMeta(row.status).tagType" size="small">
            {{ getCrmTodoStatusMeta(row.status).label }}
          </el-tag>
          <el-tag v-if="row.isOverdue" type="danger" size="small" style="margin-left: 4px">
            已逾期
          </el-tag>
        </template>
        <template #action="{ row }">
          <template v-if="row.mailThreadId">
            <el-button v-hasPermi="'mail:message:query'" link type="primary" @click="router.push({ name: 'MailThread', query: { threadId: row.mailThreadId } })">
              查看会话
            </el-button>
            <el-popconfirm v-if="row.status === 0" title="确认已查看回复并完成本次跟进？" @confirm="completeFollow(row.id)">
              <template #reference>
                <el-button link type="success">
                  完成跟进
                </el-button>
              </template>
            </el-popconfirm>
          </template>
          <el-button
            v-if="row.inquiryId && row.todoType === CRM_TODO_TYPE.PENDING_ACCEPT && row.status === 0"
            v-hasPermi="'crm:inquiry:claim'"
            link
            type="success"
            @click="handleClaimInquiry(row.inquiryId)"
          >
            立即接单
          </el-button>
          <el-button
            v-if="row.inquiryId"
            link
            type="primary"
            @click="goToInquiry(row.inquiryId)"
          >
            查看询盘
          </el-button>
          <el-button
            v-else-if="row.todoType === CRM_TODO_TYPE.AFTER_SALES || row.todoType === CRM_TODO_TYPE.REPURCHASE"
            link
            type="primary"
            @click="router.push('/crm/lifecycle')"
          >
            前往经营
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="myTotal"
        :current-page="myQuery.pageNo"
        :page-size="myQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleMyPageChange"
        @size-change="handleMySizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="CrmWorkbench:team"
        :columns="teamColumns"
        :data="teamItems"
        :loading="teamLoading"
      >
        <template #queueType="{ row }">
          <el-tag :type="getQueueTypeTag(row.queueType)" size="small">
            {{ getQueueTypeLabel(row.queueType) }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-if="row.inquiryId && (row.queueType === 'UNASSIGNED' || row.queueType === 'PUBLIC_POOL')"
            v-hasPermi="'crm:inquiry:claim'"
            link
            type="success"
            @click="handleClaimInquiry(row.inquiryId)"
          >
            认领
          </el-button>
          <el-button
            v-if="row.inquiryId"
            link
            type="primary"
            @click="goToInquiry(row.inquiryId)"
          >
            去处理
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="teamTotal"
        :current-page="teamQuery.pageNo"
        :page-size="teamQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleTeamPageChange"
        @size-change="handleTeamSizeChange"
      />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onActivated, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import { claimInquiryApi } from '@/api/crm/inquiry'
import type {
  CrmTeamQueueItemVO,
  CrmTeamQueueSummaryVO,
  CrmTodoStatus,
  CrmTodoType,
  CrmTodoVO,
  CrmWorkbenchSummaryVO,
} from '@/api/crm/workbench'
import {
  CRM_TODO_STATUS_OPTIONS,
  CRM_TODO_TYPE,
  CRM_TODO_TYPE_OPTIONS,
  getCrmTeamQueueApi,
  getCrmTodoStatusMeta,
  getCrmTodoTypeMeta,
  getCrmWorkbenchApi,
  completeLetterTodo,
} from '@/api/crm/workbench'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'CrmWorkbench' })

const router = useRouter()
const authStore = useAuthStore()

const canViewTeamQueue = computed(() => authStore.permissions.includes('crm:inquiry:assign'))

const activeTab = ref<'mine' | 'team'>('mine')
const sites = ref<CmsSiteVO[]>([])

const myColumns: N1TableColumn[] = [
  { field: 'todoType', title: '待办类型', width: 120, slot: 'todoType' },
  { field: 'siteName', title: '所属站点', minWidth: 130 },
  { field: 'inquiryNo', title: '询盘编号', minWidth: 150 },
  { field: 'oppNo', title: '商机编号', minWidth: 150 },
  { field: 'title', title: '事项说明', minWidth: 220 },
  { field: 'status', title: '状态', width: 140, slot: 'status' },
  { field: 'dueAt', title: '截止时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const teamColumns: N1TableColumn[] = [
  { field: 'queueType', title: '队列分类', width: 130, slot: 'queueType' },
  { field: 'siteName', title: '所属站点', minWidth: 130 },
  { field: 'inquiryNo', title: '询盘编号', minWidth: 150 },
  { field: 'title', title: '摘要', minWidth: 220 },
  { field: 'ownerName', title: '当前负责人', width: 120 },
  { field: 'dueAt', title: 'SLA 截止时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '进入时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 140, fixed: 'right', slot: 'action' },
]

const myLoading = ref(false)
const workbenchSummary = ref<CrmWorkbenchSummaryVO | null>(null)
const myTodos = ref<CrmTodoVO[]>([])
const myTotal = ref(0)
const myQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  siteId: undefined as string | undefined,
  todoType: undefined as CrmTodoType | undefined,
  status: 0 as CrmTodoStatus | undefined,
  overdueOnly: false,
})

const teamLoading = ref(false)
const teamSummary = ref<CrmTeamQueueSummaryVO | null>(null)
const teamItems = ref<CrmTeamQueueItemVO[]>([])
const teamTotal = ref(0)
const teamQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  siteId: undefined as string | undefined,
  queueType: undefined as CrmTeamQueueItemVO['queueType'] | undefined,
})

let loaded = false
onMounted(async () => {
  await loadSites()
  await loadWorkbench()
  loaded = true
})
onActivated(() => {
  if (loaded && activeTab.value === 'mine') void loadWorkbench()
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

async function loadWorkbench(): Promise<void> {
  myLoading.value = true
  try {
    const data = await getCrmWorkbenchApi({
      pageNo: myQuery.pageNo,
      pageSize: myQuery.pageSize,
      siteId: myQuery.siteId || undefined,
      todoType: myQuery.todoType,
      status: myQuery.status,
      overdueOnly: myQuery.overdueOnly || undefined,
    })
    workbenchSummary.value = data.summary
    myTodos.value = data.todos.list.map(t => ({
      ...t, siteName: sites.value.find(s => s.id === t.siteId)?.name ?? t.siteName,
    }))
    myTotal.value = data.todos.total
  }
  finally {
    myLoading.value = false
  }
}

async function loadTeamQueue(): Promise<void> {
  teamLoading.value = true
  try {
    const data = await getCrmTeamQueueApi({
      pageNo: teamQuery.pageNo,
      pageSize: teamQuery.pageSize,
      siteId: teamQuery.siteId || undefined,
      queueType: teamQuery.queueType,
    })
    teamSummary.value = data.summary
    teamItems.value = data.items.list
    teamTotal.value = data.items.total
  }
  finally {
    teamLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'team') {
    loadTeamQueue()
  }
  else {
    loadWorkbench()
  }
}

function handleMyQuery(): void {
  myQuery.pageNo = 1
  loadWorkbench()
}

function handleMyReset(): void {
  myQuery.siteId = undefined
  myQuery.todoType = undefined
  myQuery.status = 0
  myQuery.overdueOnly = false
  handleMyQuery()
}

function handleMyPageChange(page: number): void {
  myQuery.pageNo = page
  loadWorkbench()
}

function handleMySizeChange(size: number): void {
  myQuery.pageSize = size
  myQuery.pageNo = 1
  loadWorkbench()
}

function handleTeamQuery(): void {
  teamQuery.pageNo = 1
  loadTeamQueue()
}

function handleTeamReset(): void {
  teamQuery.siteId = undefined
  teamQuery.queueType = undefined
  handleTeamQuery()
}

function handleTeamPageChange(page: number): void {
  teamQuery.pageNo = page
  loadTeamQueue()
}

function handleTeamSizeChange(size: number): void {
  teamQuery.pageSize = size
  teamQuery.pageNo = 1
  loadTeamQueue()
}

async function completeFollow(id: string) {
  await completeLetterTodo(id)
  ElMessage.success('已完成跟进')
  await loadWorkbench()
}

async function handleClaimInquiry(inquiryId: string): Promise<void> {
  await claimInquiryApi(inquiryId)
  ElMessage.success('认领接单成功')
  if (activeTab.value === 'team') {
    await loadTeamQueue()
  }
  else {
    await loadWorkbench()
  }
}

function goToInquiry(inquiryId: string): void {
  router.push({ name: 'CrmInquiry', query: { inquiryId } })
}

function getQueueTypeLabel(queueType: CrmTeamQueueItemVO['queueType']): string {
  switch (queueType) {
    case 'UNASSIGNED':
      return '待分配'
    case 'PUBLIC_POOL':
      return '公海池'
    case 'DISPUTED':
      return '待裁决'
    case 'SLA_ESCALATED':
      return 'SLA 超时'
    case 'HANDOVER':
      return '交接中'
    default:
      return queueType
  }
}

function getQueueTypeTag(
  queueType: CrmTeamQueueItemVO['queueType'],
): 'primary' | 'warning' | 'success' | 'danger' | 'info' {
  switch (queueType) {
    case 'DISPUTED':
    case 'SLA_ESCALATED':
      return 'danger'
    case 'UNASSIGNED':
    case 'PUBLIC_POOL':
      return 'warning'
    default:
      return 'info'
  }
}
</script>

<style scoped>
.status-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.team-grid {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.stat-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  box-shadow: var(--n1-card-shadow);
}

.stat-label {
  font-size: 13px;
  color: var(--n1-text-2);
}

.stat-value {
  font-size: 24px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.alert-value {
  color: var(--el-color-danger);
}
</style>
