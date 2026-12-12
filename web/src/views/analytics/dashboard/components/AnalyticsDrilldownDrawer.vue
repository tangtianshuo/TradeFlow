<!--
  作者: Void
  创建: 2026-12-11

  描述: 经营看板（Analytics）受控明细下钻抽屉：展示权限范围内的源业务明细并支持跳转源模块核对
-->
<template>
  <el-drawer
    v-model="visible"
    :title="drawerTitle"
    size="900px"
    destroy-on-close
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      title="下钻明细严格遵循站点与成本权限隔离策略，仅返回当前授权范围内的源业务记录。"
    />

    <N1Table
      persist-key="AnalyticsDashboard:drilldown"
      :columns="columns"
      :data="rows"
      :loading="loading"
    >
      <template #amount="{ row }">
        {{ row.baseAmount == null ? '-' : `${row.currency || ''} ${Number(row.baseAmount).toFixed(2)}` }}
      </template>
      <template #statusLabel="{ row }">
        <el-tag v-if="row.statusLabel" size="small" effect="plain">
          {{ row.statusLabel }}
        </el-tag>
        <span v-else>-</span>
      </template>
      <template #action="{ row }">
        <el-button link type="primary" @click="navigateToSource(row)">
          核查源单据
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
  </el-drawer>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type {
  AnalyticsDrilldownMetricKey,
  AnalyticsDrilldownRowVO,
  AnalyticsQueryParam,
} from '@/api/analytics/dashboard'
import {
  ANALYTICS_DRILLDOWN_METRIC,
  getAnalyticsDrilldownApi,
} from '@/api/analytics/dashboard'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

const router = useRouter()

const visible = ref(false)
const loading = ref(false)
const drawerTitle = ref('受控下钻明细')
const rows = ref<AnalyticsDrilldownRowVO[]>([])
const total = ref(0)

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  metricKey: ANALYTICS_DRILLDOWN_METRIC.FUNNEL_WON_ORDER as AnalyticsDrilldownMetricKey,
  sourceChannel: undefined as string | undefined,
  filters: {} as AnalyticsQueryParam,
})

const columns: N1TableColumn[] = [
  { field: 'recordNo', title: '单据编号', minWidth: 145 },
  { field: 'recordType', title: '类型', width: 105 },
  { field: 'siteName', title: '所属站点', minWidth: 120 },
  { field: 'accountName', title: '客户/对象', minWidth: 150 },
  { field: 'ownerName', title: '负责人', width: 105 },
  { field: 'amount', title: '金额', width: 120, align: 'right', slot: 'amount' },
  { field: 'statusLabel', title: '状态', width: 110, slot: 'statusLabel' },
  { field: 'occurredAt', title: '发生时间', minWidth: 160, formatter: dateTimeFormatter },
  { field: 'extraSummary', title: '摘要', minWidth: 170 },
  { field: 'action', title: '操作', width: 105, fixed: 'right', slot: 'action' },
]

async function open(options: {
  title: string
  metricKey: AnalyticsDrilldownMetricKey
  filters: AnalyticsQueryParam
  sourceChannel?: string
}): Promise<void> {
  drawerTitle.value = `下钻明细：${options.title}`
  queryParam.metricKey = options.metricKey
  queryParam.sourceChannel = options.sourceChannel
  queryParam.filters = { ...options.filters }
  queryParam.pageNo = 1
  visible.value = true
  await loadDrilldown()
}

async function loadDrilldown(): Promise<void> {
  loading.value = true
  try {
    const page = await getAnalyticsDrilldownApi({
      ...queryParam.filters,
      metricKey: queryParam.metricKey,
      sourceChannel: queryParam.sourceChannel,
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
    })
    rows.value = page.list
    total.value = page.total
  }
  finally {
    loading.value = false
  }
}

function handlePageChange(page: number): void {
  queryParam.pageNo = page
  loadDrilldown()
}

function handleSizeChange(size: number): void {
  queryParam.pageSize = size
  queryParam.pageNo = 1
  loadDrilldown()
}

function navigateToSource(row: AnalyticsDrilldownRowVO): void {
  visible.value = false
  if (row.routeName) {
    router.push({ name: row.routeName, query: row.routeQuery || undefined }).catch(() => undefined)
    return
  }
  switch (queryParam.metricKey) {
    case ANALYTICS_DRILLDOWN_METRIC.OPS_SITE_CERT_ABNORMAL:
      router.push({ name: 'CmsSite' }).catch(() => undefined)
      break
    case ANALYTICS_DRILLDOWN_METRIC.OPS_MAILBOX_UNHEALTHY:
    case ANALYTICS_DRILLDOWN_METRIC.OPS_MAIL_AMBIGUOUS:
      router.push({ name: 'MailRouting' }).catch(() => undefined)
      break
    case ANALYTICS_DRILLDOWN_METRIC.FUNNEL_INQUIRY_TOTAL:
    case ANALYTICS_DRILLDOWN_METRIC.FUNNEL_INQUIRY_VALID:
    case ANALYTICS_DRILLDOWN_METRIC.FUNNEL_UNREPLIED:
      router.push({ name: 'CrmInquiry', query: { inquiryId: row.recordId } }).catch(() => undefined)
      break
    case ANALYTICS_DRILLDOWN_METRIC.FUNNEL_QUOTED_OPP:
      router.push({ name: 'OrderQuote', query: { keyword: row.recordNo } }).catch(() => undefined)
      break
    case ANALYTICS_DRILLDOWN_METRIC.FUNNEL_WON_ORDER:
    case ANALYTICS_DRILLDOWN_METRIC.FINANCE_ORDER:
    case ANALYTICS_DRILLDOWN_METRIC.FINANCE_RECEIVABLE_OVERDUE:
    case ANALYTICS_DRILLDOWN_METRIC.FINANCE_REFUND:
      router.push({ name: 'OrderSales', query: { orderId: row.recordId } }).catch(() => undefined)
      break
    default:
      router.push({ name: 'CrmLifecycle' }).catch(() => undefined)
  }
}

defineExpose({ open })
</script>
