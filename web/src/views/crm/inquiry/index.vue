<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）询盘管理页：检索、详情抽屉、手工登记、原子认领、改派、有效性判定与去重裁决
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="询盘号 / 联系人 / 客户公司"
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
            <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="来源">
          <el-select
            v-model="queryParam.sourceType"
            placeholder="全部来源"
            clearable
            style="width: 130px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in CRM_INQUIRY_SOURCE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="分配状态">
          <el-select
            v-model="queryParam.assignmentStatus"
            placeholder="全部"
            clearable
            style="width: 135px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in CRM_INQUIRY_ASSIGNMENT_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="有效性">
          <el-select
            v-model="queryParam.validityStatus"
            placeholder="全部"
            clearable
            style="width: 120px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in CRM_INQUIRY_VALIDITY_OPTIONS"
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
            v-hasPermi="'crm:inquiry:create'"
            type="primary"
            @click="openManualDialog"
          >
            手工登记询盘
          </el-button>
          <el-button
            v-hasPermi="'crm:inquiry:assign'"
            type="warning"
            @click="openMatchReview()"
          >
            去重与跨站裁决
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #sourceType="{ row }">
          <el-tag :type="getInquirySourceMeta(row.sourceType).tagType" size="small">
            {{ getInquirySourceMeta(row.sourceType).label }}
          </el-tag>
        </template>
        <template #assignmentStatus="{ row }">
          <el-tag :type="getAssignmentStatusMeta(row.assignmentStatus).tagType" size="small">
            {{ getAssignmentStatusMeta(row.assignmentStatus).label }}
          </el-tag>
        </template>
        <template #validityStatus="{ row }">
          <el-tag :type="getValidityStatusMeta(row.validityStatus).tagType" size="small">
            {{ getValidityStatusMeta(row.validityStatus).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openDetail(row)">
            详情
          </el-button>
          <el-button
            v-if="canClaimInquiry(row.assignmentStatus)"
            v-hasPermi="'crm:inquiry:claim'"
            link
            type="success"
            @click="handleClaim(row)"
          >
            认领
          </el-button>
          <el-button
            v-hasPermi="'crm:inquiry:assign'"
            link
            type="warning"
            @click="openReassign(row)"
          >
            改派
          </el-button>
          <el-button
            v-hasPermi="'crm:inquiry:update'"
            link
            type="info"
            @click="openValidity(row)"
          >
            有效性
          </el-button>
          <el-button
            v-if="row.assignmentStatus === CRM_INQUIRY_ASSIGNMENT_STATUS.DISPUTED"
            v-hasPermi="'crm:inquiry:assign'"
            link
            type="danger"
            @click="openMatchReview(row.id)"
          >
            裁决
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

    <InquiryDetailDrawer ref="detailDrawerRef" :sites="sites" @updated="loadTable" />
    <InquiryManualDialog ref="manualDialogRef" :sites="sites" @saved="loadTable" />
    <InquiryReassignDialog ref="reassignDialogRef" :users="users" @saved="loadTable" />
    <InquiryValidityDialog ref="validityDialogRef" @saved="loadTable" />
    <MatchReviewDialog ref="matchReviewDialogRef" :users="users" @resolved="loadTable" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  CrmInquiryAssignmentStatus,
  CrmInquirySourceType,
  CrmInquiryVO,
  CrmInquiryValidityStatus,
} from '@/api/crm/inquiry'
import {
  CRM_INQUIRY_ASSIGNMENT_OPTIONS,
  CRM_INQUIRY_ASSIGNMENT_STATUS,
  CRM_INQUIRY_SOURCE_OPTIONS,
  CRM_INQUIRY_VALIDITY_OPTIONS,
  canClaimInquiry,
  claimInquiryApi,
  getAssignmentStatusMeta,
  getInquiryPageApi,
  getInquirySourceMeta,
  getValidityStatusMeta,
} from '@/api/crm/inquiry'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import InquiryDetailDrawer from '@/views/crm/inquiry/components/InquiryDetailDrawer.vue'
import InquiryManualDialog from '@/views/crm/inquiry/components/InquiryManualDialog.vue'
import InquiryReassignDialog from '@/views/crm/inquiry/components/InquiryReassignDialog.vue'
import InquiryValidityDialog from '@/views/crm/inquiry/components/InquiryValidityDialog.vue'
import MatchReviewDialog from '@/views/crm/inquiry/components/MatchReviewDialog.vue'

defineOptions({ name: 'CrmInquiry' })

const route = useRoute()

const columns: N1TableColumn[] = [
  { field: 'inquiryNo', title: '询盘编号', minWidth: 160 },
  { field: 'siteName', title: '来源站点', minWidth: 130 },
  { field: 'sourceType', title: '来源渠道', width: 115, slot: 'sourceType' },
  { field: 'accountName', title: '客户公司', minWidth: 160 },
  { field: 'contactName', title: '联系人', minWidth: 120 },
  { field: 'ownerName', title: '负责人', width: 105 },
  { field: 'assignmentStatus', title: '分配状态', width: 115, slot: 'assignmentStatus' },
  { field: 'validityStatus', title: '有效性', width: 100, slot: 'validityStatus' },
  { field: 'receivedAt', title: '接收时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'firstReplyDeadlineAt', title: '首复 SLA 截止', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 250, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const tableData = ref<CrmInquiryVO[]>([])
const total = ref(0)
const sites = ref<CmsSiteVO[]>([])
const users = ref<UserVO[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  sourceType: undefined as CrmInquirySourceType | undefined,
  assignmentStatus: undefined as CrmInquiryAssignmentStatus | undefined,
  validityStatus: undefined as CrmInquiryValidityStatus | undefined,
})

const detailDrawerRef = ref<InstanceType<typeof InquiryDetailDrawer>>()
const manualDialogRef = ref<InstanceType<typeof InquiryManualDialog>>()
const reassignDialogRef = ref<InstanceType<typeof InquiryReassignDialog>>()
const validityDialogRef = ref<InstanceType<typeof InquiryValidityDialog>>()
const matchReviewDialogRef = ref<InstanceType<typeof MatchReviewDialog>>()

async function openDeepLinkedInquiry(): Promise<void> {
  const inquiryId = typeof route.query.inquiryId === 'string' ? route.query.inquiryId.trim() : ''
  if (inquiryId) {
    await detailDrawerRef.value?.open(inquiryId)
    return
  }
  const opportunityId = typeof route.query.opportunityId === 'string' ? route.query.opportunityId.trim() : ''
  if (!opportunityId) {
    return
  }
  const matchedInCurrent = tableData.value.find(item => item.opportunityId === opportunityId)
  if (matchedInCurrent) {
    await detailDrawerRef.value?.open(matchedInCurrent.id)
    return
  }
  const page = await getInquiryPageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 }))
  const matched = page.list.find(item => item.opportunityId === opportunityId)
  if (matched) {
    await detailDrawerRef.value?.open(matched.id)
  }
}

watch(
  () => [route.query.inquiryId, route.query.opportunityId],
  () => {
    void openDeepLinkedInquiry()
  },
)

onMounted(async () => {
  await Promise.all([loadOptions(), loadTable()])
  await openDeepLinkedInquiry()
})

async function loadOptions(): Promise<void> {
  const [siteRes, userRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  users.value = userRes.list
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getInquiryPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      keyword: queryParam.keyword.trim() || undefined,
      siteId: queryParam.siteId || undefined,
      sourceType: queryParam.sourceType,
      assignmentStatus: queryParam.assignmentStatus,
      validityStatus: queryParam.validityStatus,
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
  queryParam.sourceType = undefined
  queryParam.assignmentStatus = undefined
  queryParam.validityStatus = undefined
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

function openDetail(row: CrmInquiryVO): void {
  detailDrawerRef.value?.open(row.id)
}

function openManualDialog(): void {
  manualDialogRef.value?.open()
}

async function handleClaim(row: CrmInquiryVO): Promise<void> {
  await claimInquiryApi(row.id)
  ElMessage.success(`已成功认领询盘 ${row.inquiryNo}`)
  await loadTable()
}

function openReassign(row: CrmInquiryVO): void {
  reassignDialogRef.value?.open(row)
}

function openValidity(row: CrmInquiryVO): void {
  validityDialogRef.value?.open(row)
}

function openMatchReview(inquiryId?: string): void {
  matchReviewDialogRef.value?.open(inquiryId)
}
</script>
