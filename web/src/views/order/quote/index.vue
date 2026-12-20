<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）多版本报价管理页：列表查询、新建/编辑/派生新版、双语 PDF 预览、异常审批、正式发送、买家确认复核与幂等转单
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="报价组号 / 客户 / 商机号"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="站点">
          <el-select
            v-model="queryParam.siteId"
            placeholder="全部站点"
            clearable
            style="width: 160px"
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
        <el-form-item label="报价状态">
          <el-select
            v-model="queryParam.status"
            placeholder="全部状态"
            clearable
            style="width: 140px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in ORDER_QUOTE_STATUS_OPTIONS"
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
            v-hasPermi="'order:quote:create'"
            type="primary"
            @click="openCreate"
          >
            新建报价
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        persist-key="OrderQuote:list"
        :columns="columns"
        :data="tableData"
        :loading="loading"
      >
        <template #versionNo="{ row }">
          <el-tag size="small" effect="plain">
            v{{ row.versionNo }}
          </el-tag>
        </template>
        <template #incoterm="{ row }">
          {{ row.incoterm }} · {{ row.namedPlace }}
        </template>
        <template #totalAmount="{ row }">
          {{ row.currency }} {{ Number(row.totalAmount || 0).toFixed(2) }}
        </template>
        <template #estimatedMarginRate="{ row }">
          {{ row.estimatedMarginRate == null ? '-' : `${(Number(row.estimatedMarginRate) * 100).toFixed(2)}%` }}
        </template>
        <template #status="{ row }">
          <el-tag :type="getQuoteStatusMeta(row.status).tagType" size="small">
            {{ row.mailMessageId && !row.frozenAt ? '待核查投递' : getQuoteStatusMeta(row.status).label }}
          </el-tag>
          <el-tag
            v-if="row.latestConfirmation?.reviewStatus === 1"
            type="warning"
            size="small"
            style="margin-left: 4px"
          >
            待复核确认
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openDetail(row, 'items')">
            详情/对比
          </el-button>
          <el-button
            v-hasPermi="'order:quote:update'"
            link
            type="primary"
            :disabled="!!row.mailMessageId && !row.frozenAt"
            @click="openEdit(row)"
          >
            {{ row.status !== ORDER_QUOTE_STATUS.DRAFT ? '派生新版' : '编辑' }}
          </el-button>
          <el-button
            v-if="!isQuoteFrozen(row.status) && !row.mailMessageId"
            v-hasPermi="'order:quote:update'"
            link
            type="primary"
            @click="handleGeneratePdf(row)"
          >
            生成双语PDF
          </el-button>
          <el-button
            v-if="row.pdfStorageKey"
            link
            type="info"
            @click="openDetail(row, 'pdf')"
          >
            预览PDF
          </el-button>
          <el-button
            v-if="!row.mailMessageId && canSubmitQuoteApproval(row.status)"
            v-hasPermi="'order:quote:update'"
            link
            type="warning"
            @click="workflowRef?.openSubmitApproval(row)"
          >
            提审
          </el-button>
          <el-button
            v-if="canApproveQuote(row.status)"
            v-hasPermi="'order:quote:approve'"
            link
            type="warning"
            @click="workflowRef?.openApprove(row)"
          >
            主管审批
          </el-button>
          <el-button
            v-if="!row.mailMessageId && canSendQuote(row.status)"
            v-hasPermi="'order:quote:send'"
            link
            type="success"
            @click="workflowRef?.openSend(row)"
          >
            正式发送
          </el-button>
          <el-button
            v-if="canRegisterBuyerConfirmation(row.status)"
            v-hasPermi="'order:quote:update'"
            link
            type="primary"
            @click="workflowRef?.openRegisterConfirmation(row)"
          >
            登记确认
          </el-button>
          <el-button
            v-if="row.latestConfirmation?.reviewStatus === 1"
            v-hasPermi="'order:quote:approve'"
            link
            type="warning"
            @click="workflowRef?.openReviewConfirmation(row)"
          >
            复核放行
          </el-button>
          <el-button
            v-if="canConvertQuoteToOrder(row.status, row.latestConfirmation, row.validUntil)"
            v-hasPermi="'order:order:create'"
            link
            type="success"
            @click="workflowRef?.openConvert(row)"
          >
            转销售订单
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

    <QuoteSaveDialog
      ref="saveDialogRef"
      :sites="sites"
      :opportunities="opportunities"
      @saved="loadTable"
    />
    <QuoteDetailPreviewDialog ref="detailDialogRef" />
    <QuoteWorkflowDialogs
      ref="workflowRef"
      :users="users"
      @done="loadTable"
      @converted="handleConverted"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { CrmOpportunityVO } from '@/api/crm/account'
import { getOpportunityPageApi } from '@/api/crm/account'
import type { OrderQuoteStatus, OrderQuoteVO } from '@/api/order/quote'
import {
  ORDER_QUOTE_STATUS,
  ORDER_QUOTE_STATUS_OPTIONS,
  canApproveQuote,
  canConvertQuoteToOrder,
  canRegisterBuyerConfirmation,
  canSendQuote,
  canSubmitQuoteApproval,
  generateQuotePdfApi,
  getQuotePageApi,
  getQuoteStatusMeta,
  isQuoteFrozen,
} from '@/api/order/quote'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import QuoteDetailPreviewDialog from '@/views/order/quote/components/QuoteDetailPreviewDialog.vue'
import QuoteSaveDialog from '@/views/order/quote/components/QuoteSaveDialog.vue'
import QuoteWorkflowDialogs from '@/views/order/quote/components/QuoteWorkflowDialogs.vue'

defineOptions({ name: 'OrderQuote' })

const router = useRouter()

const columns: N1TableColumn[] = [
  { field: 'quoteGroupNo', title: '报价组编号', minWidth: 150 },
  { field: 'versionNo', title: '版本', width: 78, align: 'center', slot: 'versionNo' },
  { field: 'companyName', title: '客户公司', minWidth: 165 },
  { field: 'oppNo', title: '关联商机', minWidth: 140 },
  { field: 'siteName', title: '站点', minWidth: 120 },
  { field: 'incoterm', title: '贸易术语', minWidth: 150, slot: 'incoterm' },
  { field: 'totalAmount', title: '报价总额', width: 140, align: 'right', slot: 'totalAmount' },
  { field: 'estimatedMarginRate', title: '预估毛利率', width: 105, align: 'right', slot: 'estimatedMarginRate' },
  { field: 'status', title: '状态', width: 145, slot: 'status' },
  { field: 'validUntil', title: '有效期至', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 280, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const tableData = ref<OrderQuoteVO[]>([])
const total = ref(0)

const sites = ref<CmsSiteVO[]>([])
const opportunities = ref<CrmOpportunityVO[]>([])
const users = ref<UserVO[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  status: undefined as OrderQuoteStatus | undefined,
})

const saveDialogRef = ref<InstanceType<typeof QuoteSaveDialog>>()
const detailDialogRef = ref<InstanceType<typeof QuoteDetailPreviewDialog>>()
const workflowRef = ref<InstanceType<typeof QuoteWorkflowDialogs>>()

onMounted(() => {
  loadOptions()
  loadTable()
})

async function loadOptions(): Promise<void> {
  const [siteRes, oppRes, userRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getOpportunityPageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  opportunities.value = oppRes.list
  users.value = userRes.list
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getQuotePageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      keyword: queryParam.keyword.trim() || undefined,
      siteId: queryParam.siteId || undefined,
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
  queryParam.keyword = ''
  queryParam.siteId = undefined
  queryParam.status = undefined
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

function openCreate(): void {
  saveDialogRef.value?.openCreate()
}

function openEdit(row: OrderQuoteVO): void {
  saveDialogRef.value?.openEdit(row)
}

function openDetail(row: OrderQuoteVO, tab: 'items' | 'versions' | 'pdf' | 'audit'): void {
  detailDialogRef.value?.open(row.id, tab)
}

async function handleGeneratePdf(row: OrderQuoteVO): Promise<void> {
  await generateQuotePdfApi(row.id, { docKind: 'QUOTE', templateLang: 'bilingual' })
  ElMessage.success('双语报价 PDF 已生成并写入私有存储')
  await loadTable()
}

function handleConverted(orderNo: string): void {
  router.push({ name: 'OrderSales', query: { keyword: orderNo } }).catch(() => undefined)
}
</script>
