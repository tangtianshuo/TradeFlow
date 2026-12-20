<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）业务邮件线程列表、品牌身份回复与 UNKNOWN 核查页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="邮件主题 / 客户 / 商机号"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="所属站点">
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
        <el-form-item label="投递状态">
          <el-select
            v-model="queryParam.deliveryStatus"
            placeholder="全部状态"
            clearable
            style="width: 160px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in MAIL_DELIVERY_STATUS_OPTIONS"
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
            v-hasPermi="'mail:message:send'"
            type="primary"
            @click="openCompose"
          >
            撰写品牌邮件
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #latestDeliveryStatus="{ row }">
          <el-tag
            v-if="row.latestDeliveryStatus !== undefined"
            :type="getDeliveryStatusMeta(row.latestDeliveryStatus).tagType"
            size="small"
          >
            {{ getDeliveryStatusMeta(row.latestDeliveryStatus).label }}
          </el-tag>
          <el-tag v-if="row.hasUnknownDelivery" type="warning" size="small" style="margin-left: 4px">
            含 UNKNOWN
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openThread(row)">
            会话与回复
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

    <MailThreadDrawer ref="drawerRef" :sites="sites" @updated="loadTable" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { MailDeliveryStatus, MailThreadVO } from '@/api/mail/thread'
import {
  MAIL_DELIVERY_STATUS_OPTIONS,
  getDeliveryStatusMeta,
  getMailThreadPageApi,
} from '@/api/mail/thread'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import MailThreadDrawer from '@/views/mail/thread/components/MailThreadDrawer.vue'

defineOptions({ name: 'MailThread' })

const columns: N1TableColumn[] = [
  { field: 'subject', title: '邮件主题', minWidth: 240 },
  { field: 'siteName', title: '归属站点', minWidth: 130 },
  { field: 'companyName', title: '关联客户', minWidth: 150 },
  { field: 'oppNo', title: '商机编号', minWidth: 140 },
  { field: 'ownerName', title: '负责人', width: 110 },
  { field: 'messageCount', title: '往来数', width: 80, align: 'right' },
  { field: 'latestDeliveryStatus', title: '最新投递状态', width: 170, slot: 'latestDeliveryStatus' },
  { field: 'lastMessageAt', title: '最近往来时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 120, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const tableData = ref<MailThreadVO[]>([])
const total = ref(0)
const sites = ref<CmsSiteVO[]>([])
const drawerRef = ref<InstanceType<typeof MailThreadDrawer>>()

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  deliveryStatus: undefined as MailDeliveryStatus | undefined,
})

const route = useRoute()
function openLinked() {
  const id = route.query.threadId
  if (route.name === 'MailThread' && typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)) {
    void drawerRef.value?.openThread(id)
  }
}
watch(() => route.query.threadId, openLinked)
onMounted(() => {
  openLinked()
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
    const page = await getMailThreadPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      keyword: queryParam.keyword.trim() || undefined,
      siteId: queryParam.siteId || undefined,
      deliveryStatus: queryParam.deliveryStatus,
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
  queryParam.keyword = ''
  queryParam.siteId = undefined
  queryParam.deliveryStatus = undefined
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

function openThread(row: MailThreadVO): void {
  drawerRef.value?.openThread(row.id)
}

function openCompose(): void {
  drawerRef.value?.openCompose(queryParam.siteId)
}
</script>
