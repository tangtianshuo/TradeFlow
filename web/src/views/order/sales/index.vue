<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）销售订单履约列表页：三维进度检索、订单全景抽屉（履约/单证/资金/受控成本毛利）与逐项关单检查
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="订单号 / 客户公司 / 商机号"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="站点">
          <el-select
            v-model="queryParam.siteId"
            placeholder="全部站点"
            clearable
            style="width: 150px"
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
        <el-form-item label="订单状态">
          <el-select
            v-model="queryParam.orderStatus"
            placeholder="全部"
            clearable
            style="width: 115px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in ORDER_MAIN_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="履约进度">
          <el-select
            v-model="queryParam.fulfillmentStatus"
            placeholder="全部"
            clearable
            style="width: 115px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in ORDER_FULFILLMENT_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="回款状态">
          <el-select
            v-model="queryParam.paymentStatus"
            placeholder="全部"
            clearable
            style="width: 115px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in ORDER_PAYMENT_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="单证状态">
          <el-select
            v-model="queryParam.documentStatus"
            placeholder="全部"
            clearable
            style="width: 120px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in ORDER_DOCUMENT_STATUS_OPTIONS"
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
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        persist-key="OrderSales:list"
        :columns="columns"
        :data="tableData"
        :loading="loading"
      >
        <template #originalAmount="{ row }">
          {{ row.currency }} {{ Number(row.totalAmount || 0).toFixed(2) }}
        </template>
        <template #baseAmount="{ row }">
          {{ row.baseCurrency }} {{ Number(row.totalBaseAmount || 0).toFixed(2) }}
        </template>
        <template #paidAmount="{ row }">
          {{ row.baseCurrency }} {{ Number((row.paidAmount || 0) - (row.refundedAmount || 0)).toFixed(2) }}
        </template>
        <template #grossProfit="{ row }">
          {{ formatNullableMoney(row.grossProfitBaseAmount, row.baseCurrency) }}
        </template>
        <template #fulfillmentStatus="{ row }">
          <el-tag :type="getOrderFulfillmentStatusMeta(row.fulfillmentStatus).tagType" size="small">
            {{ getOrderFulfillmentStatusMeta(row.fulfillmentStatus).label }}
          </el-tag>
        </template>
        <template #paymentStatus="{ row }">
          <el-tag :type="getOrderPaymentStatusMeta(row.paymentStatus).tagType" size="small">
            {{ getOrderPaymentStatusMeta(row.paymentStatus).label }}
          </el-tag>
        </template>
        <template #documentStatus="{ row }">
          <el-tag :type="getOrderDocumentStatusMeta(row.documentStatus).tagType" size="small">
            {{ getOrderDocumentStatusMeta(row.documentStatus).label }}
          </el-tag>
        </template>
        <template #orderStatus="{ row }">
          <el-tag :type="getOrderMainStatusMeta(row.orderStatus).tagType" size="small">
            {{ getOrderMainStatusMeta(row.orderStatus).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openDetail(row.id)">
            订单全景
          </el-button>
          <el-button
            v-if="row.orderStatus === 0"
            v-hasPermi="'order:order:close'"
            link
            type="warning"
            @click="openCloseCheck(row.id)"
          >
            关单检查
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

    <OrderDetailDrawer
      ref="detailDrawerRef"
      @updated="loadTable"
      @request-close-check="openCloseCheck"
    />
    <OrderCloseCheckDialog ref="closeCheckDialogRef" @closed="handleOrderClosed" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  OrderDocumentStatus,
  OrderFulfillmentStatus,
  OrderMainStatus,
  OrderPaymentStatus,
  OrderSalesOrderVO,
} from '@/api/order/sales-order'
import {
  ORDER_DOCUMENT_STATUS_OPTIONS,
  ORDER_FULFILLMENT_STATUS_OPTIONS,
  ORDER_MAIN_STATUS_OPTIONS,
  ORDER_PAYMENT_STATUS_OPTIONS,
  formatNullableMoney,
  getOrderDocumentStatusMeta,
  getOrderFulfillmentStatusMeta,
  getOrderMainStatusMeta,
  getOrderPaymentStatusMeta,
  getSalesOrderPageApi,
} from '@/api/order/sales-order'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter } from '@/utils/format'
import OrderCloseCheckDialog from '@/views/order/sales/components/OrderCloseCheckDialog.vue'
import OrderDetailDrawer from '@/views/order/sales/components/OrderDetailDrawer.vue'

defineOptions({ name: 'OrderSales' })

const route = useRoute()
const authStore = useAuthStore()
const canViewCost = computed(() => authStore.permissions.includes('order:cost:query'))

const columns = computed<N1TableColumn[]>(() => {
  const baseCols: N1TableColumn[] = [
    { field: 'orderNo', title: '订单编号', minWidth: 150 },
    { field: 'companyName', title: '客户公司', minWidth: 165 },
    { field: 'siteName', title: '站点', minWidth: 120 },
    { field: 'originalAmount', title: '原币金额', width: 130, align: 'right', slot: 'originalAmount' },
    { field: 'baseAmount', title: '本位币折算', width: 135, align: 'right', slot: 'baseAmount' },
    { field: 'paidAmount', title: '净实收', width: 125, align: 'right', slot: 'paidAmount' },
  ]
  if (canViewCost.value) {
    baseCols.push({
      field: 'grossProfitBaseAmount',
      title: '本位币毛利',
      width: 130,
      align: 'right',
      slot: 'grossProfit',
    })
  }
  baseCols.push(
    { field: 'fulfillmentStatus', title: '履约状态', width: 100, slot: 'fulfillmentStatus' },
    { field: 'paymentStatus', title: '回款状态', width: 100, slot: 'paymentStatus' },
    { field: 'documentStatus', title: '单证状态', width: 100, slot: 'documentStatus' },
    { field: 'orderStatus', title: '订单状态', width: 95, slot: 'orderStatus' },
    { field: 'createTime', title: '下单时间', minWidth: 165, formatter: dateTimeFormatter },
    { field: 'action', title: '操作', width: 185, fixed: 'right', slot: 'action' },
  )
  return baseCols
})

const loading = ref(false)
const tableData = ref<OrderSalesOrderVO[]>([])
const total = ref(0)
const sites = ref<CmsSiteVO[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  orderStatus: undefined as OrderMainStatus | undefined,
  fulfillmentStatus: undefined as OrderFulfillmentStatus | undefined,
  paymentStatus: undefined as OrderPaymentStatus | undefined,
  documentStatus: undefined as OrderDocumentStatus | undefined,
})

const detailDrawerRef = ref<InstanceType<typeof OrderDetailDrawer>>()
const closeCheckDialogRef = ref<InstanceType<typeof OrderCloseCheckDialog>>()

onMounted(async () => {
  if (typeof route.query.keyword === 'string') {
    queryParam.keyword = route.query.keyword
  }
  await Promise.all([loadSites(), loadTable()])
  if (typeof route.query.orderId === 'string' && route.query.orderId) {
    openDetail(route.query.orderId)
  }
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
    const page = await getSalesOrderPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      keyword: queryParam.keyword.trim() || undefined,
      siteId: queryParam.siteId || undefined,
      orderStatus: queryParam.orderStatus,
      fulfillmentStatus: queryParam.fulfillmentStatus,
      paymentStatus: queryParam.paymentStatus,
      documentStatus: queryParam.documentStatus,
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
  queryParam.orderStatus = undefined
  queryParam.fulfillmentStatus = undefined
  queryParam.paymentStatus = undefined
  queryParam.documentStatus = undefined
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

function openDetail(orderId: string): void {
  detailDrawerRef.value?.open(orderId)
}

function openCloseCheck(orderId: string): void {
  closeCheckDialogRef.value?.open(orderId)
}

async function handleOrderClosed(): Promise<void> {
  await Promise.all([loadTable(), detailDrawerRef.value?.refresh() ?? Promise.resolve()])
}
</script>
