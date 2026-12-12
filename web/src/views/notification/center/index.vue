<!--
  作者: Void
  创建: 2026-12-11

  描述: 消息通知（Notification）站内待办与提醒消息中心页：筛选、标记已读与受控深链跳转
-->
<template>
  <div class="page-container">
    <div class="summary-bar">
      <div class="summary-info">
        <span class="summary-label">未读待办与提醒：</span>
        <el-tag :type="unreadCount > 0 ? 'danger' : 'success'" size="small">
          {{ unreadCount }} 条未读
        </el-tag>
        <span class="summary-tip">
          站内待办与业务事务同步写入，打开深链后仍受实时权限与站点范围校验。
        </span>
      </div>
      <el-button
        type="primary"
        plain
        :disabled="unreadCount === 0"
        :loading="markingAll"
        @click="handleMarkAllRead"
      >
        全部标记已读
      </el-button>
    </div>

    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="阅读状态">
          <el-select
            v-model="queryParam.isRead"
            placeholder="全部"
            clearable
            style="width: 120px"
            @change="handleQuery"
          >
            <el-option label="未读" :value="false" />
            <el-option label="已读" :value="true" />
          </el-select>
        </el-form-item>
        <el-form-item label="事件类型">
          <el-select
            v-model="queryParam.eventType"
            placeholder="全部事件"
            clearable
            style="width: 170px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in NOTIFICATION_EVENT_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关联站点">
          <el-select
            v-model="queryParam.siteId"
            placeholder="全部站点"
            clearable
            style="width: 170px"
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
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
          <el-button @click="handleReset">
            重置
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #eventType="{ row }">
          <el-tag :type="getNotificationEventMeta(row.eventType).tagType" size="small">
            {{ getNotificationEventMeta(row.eventType).label }}
          </el-tag>
        </template>
        <template #isRead="{ row }">
          <el-tag :type="row.isRead ? 'info' : 'danger'" size="small">
            {{ row.isRead ? '已读' : '未读' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="handleOpenDeepLink(row)">
            前往处理
          </el-button>
          <el-button
            v-if="!row.isRead"
            link
            type="success"
            @click="handleMarkRead(row)"
          >
            标为已读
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
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { NotificationInappMessageVO } from '@/api/notification/inapp'
import {
  NOTIFICATION_EVENT_OPTIONS,
  getInappNotificationsApi,
  getNotificationEventMeta,
  markAllInappReadApi,
  markInappReadApi,
  normalizeInappDeepLink,
} from '@/api/notification/inapp'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'NotificationCenter' })

const router = useRouter()

const columns: N1TableColumn[] = [
  { field: 'isRead', title: '状态', width: 85, slot: 'isRead' },
  { field: 'eventType', title: '事件类型', width: 145, slot: 'eventType' },
  { field: 'siteName', title: '站点', minWidth: 120 },
  { field: 'title', title: '标题', minWidth: 200 },
  { field: 'summary', title: '摘要说明', minWidth: 260 },
  { field: 'dueAt', title: '关联截止', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '通知时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 160, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const markingAll = ref(false)
const tableData = ref<NotificationInappMessageVO[]>([])
const total = ref(0)
const unreadCount = ref(0)
const sites = ref<CmsSiteVO[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  isRead: undefined as boolean | undefined,
  eventType: undefined as string | undefined,
  siteId: undefined as string | undefined,
})

onMounted(() => {
  loadSites()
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

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getInappNotificationsApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      isRead: queryParam.isRead,
      eventType: queryParam.eventType || undefined,
      siteId: queryParam.siteId || undefined,
    })
    tableData.value = page.list
    total.value = page.total
    unreadCount.value = page.unreadCount ?? 0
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
  queryParam.isRead = undefined
  queryParam.eventType = undefined
  queryParam.siteId = undefined
  handleQuery()
}

function handlePageChange(page: number): void {
  queryParam.pageNo = page
  loadTable()
}

function handleSizeChange(size: number): void {
  queryParam.pageSize = size
  queryParam.pageNo = 1
  loadTable()
}

async function handleMarkRead(row: NotificationInappMessageVO): Promise<void> {
  await markInappReadApi(row.id)
  ElMessage.success('已标记为已读')
  await loadTable()
}

async function handleMarkAllRead(): Promise<void> {
  markingAll.value = true
  try {
    await markAllInappReadApi()
    ElMessage.success('已将全部站内消息标为已读')
    await loadTable()
  }
  finally {
    markingAll.value = false
  }
}

async function handleOpenDeepLink(row: NotificationInappMessageVO): Promise<void> {
  if (!row.isRead) {
    await markInappReadApi(row.id).catch(() => undefined)
  }
  const target = normalizeInappDeepLink(row.deepLinkPath)
  await router.push(target)
}
</script>

<style scoped>
.summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  margin-bottom: 12px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  box-shadow: var(--n1-card-shadow);
}

.summary-info {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.summary-label {
  font-weight: 600;
  color: var(--n1-text-1);
}

.summary-tip {
  font-size: 13px;
  color: var(--n1-text-2);
}
</style>
