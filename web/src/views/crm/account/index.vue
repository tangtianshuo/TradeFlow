<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）客户公司主档、时间线详情、多项目商机推进、丢单重开与合并页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="客户公司主档" name="account">
          <el-form class="search-bar" inline :model="accountQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="accountQuery.keyword"
                placeholder="客户编号 / 公司名称 / 域名"
                clearable
                @keyup.enter="handleAccountQuery"
              />
            </el-form-item>
            <el-form-item label="首建站点">
              <el-select
                v-model="accountQuery.primarySiteId"
                placeholder="全部站点"
                clearable
                style="width: 160px"
                @change="handleAccountQuery"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="accountQuery.status"
                placeholder="全部"
                clearable
                style="width: 130px"
                @change="handleAccountQuery"
              >
                <el-option
                  v-for="item in CRM_ACCOUNT_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleAccountQuery">
                查询
              </el-button>
              <el-button @click="handleAccountReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane v-if="canQueryOpportunity" label="多项目商机" name="opportunity">
          <el-form class="search-bar" inline :model="oppQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="oppQuery.keyword"
                placeholder="商机编号 / 项目名称"
                clearable
                @keyup.enter="handleOppQuery"
              />
            </el-form-item>
            <el-form-item label="来源站点">
              <el-select
                v-model="oppQuery.originSiteId"
                placeholder="全部站点"
                clearable
                style="width: 160px"
                @change="handleOppQuery"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="商机阶段">
              <el-select
                v-model="oppQuery.stage"
                placeholder="全部阶段"
                clearable
                style="width: 130px"
                @change="handleOppQuery"
              >
                <el-option
                  v-for="item in CRM_OPPORTUNITY_STAGE_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleOppQuery">
                查询
              </el-button>
              <el-button @click="handleOppReset">
                重置
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'crm:opportunity:create'"
                type="primary"
                @click="openCreateOpportunity()"
              >
                新建商机
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'account'" class="table-card">
      <N1Table
        persist-key="CrmAccount:accounts"
        :columns="accountColumns"
        :data="accountList"
        :loading="accountLoading"
      >
        <template #status="{ row }">
          <el-tag :type="getAccountStatusMeta(row.status).tagType" size="small">
            {{ getAccountStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openAccountDetail(row)">
            时间线详情
          </el-button>
          <el-button
            v-hasPermi="'crm:account:update'"
            link
            type="warning"
            @click="openEditAccount(row)"
          >
            编辑
          </el-button>
          <el-button
            v-if="row.status === 1"
            v-hasPermi="'crm:account:merge'"
            link
            type="danger"
            @click="openMergeAccount(row)"
          >
            合并
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="accountTotal"
        :current-page="accountQuery.pageNo"
        :page-size="accountQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleAccountPageChange"
        @size-change="handleAccountSizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="CrmAccount:opportunities"
        :columns="oppColumns"
        :data="oppList"
        :loading="oppLoading"
      >
        <template #stage="{ row }">
          <el-tag :type="getOpportunityStageMeta(row.stage).tagType" size="small">
            {{ getOpportunityStageMeta(row.stage).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'crm:opportunity:update'"
            link
            type="primary"
            @click="openEditOpportunity(row)"
          >
            推进阶段
          </el-button>
          <el-button
            v-if="canReopenOpportunity(row.stage)"
            v-hasPermi="'crm:opportunity:reopen'"
            link
            type="warning"
            @click="handleReopenOpportunity(row)"
          >
            丢单重开
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="oppTotal"
        :current-page="oppQuery.pageNo"
        :page-size="oppQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleOppPageChange"
        @size-change="handleOppSizeChange"
      />
    </el-card>

    <AccountDetailDrawer
      ref="detailDrawerRef"
      @create-opportunity="openCreateOpportunity"
      @edit-opportunity="openEditOpportunity"
      @updated="handleDataUpdated"
    />
    <AccountEditDialog ref="editDialogRef" :users="users" @saved="handleDataUpdated" />
    <AccountMergeDialog ref="mergeDialogRef" :accounts="accountList" @merged="handleDataUpdated" />
    <OpportunitySaveDialog
      ref="oppDialogRef"
      :accounts="accountList"
      :sites="sites"
      @saved="handleDataUpdated"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  CrmAccountStatus,
  CrmAccountVO,
  CrmOpportunityStage,
  CrmOpportunityVO,
} from '@/api/crm/account'
import {
  CRM_ACCOUNT_STATUS_OPTIONS,
  CRM_OPPORTUNITY_STAGE_OPTIONS,
  canReopenOpportunity,
  getAccountPageApi,
  getAccountStatusMeta,
  getOpportunityPageApi,
  getOpportunityStageMeta,
  reopenOpportunityApi,
} from '@/api/crm/account'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter } from '@/utils/format'
import AccountDetailDrawer from '@/views/crm/account/components/AccountDetailDrawer.vue'
import AccountEditDialog from '@/views/crm/account/components/AccountEditDialog.vue'
import AccountMergeDialog from '@/views/crm/account/components/AccountMergeDialog.vue'
import OpportunitySaveDialog from '@/views/crm/account/components/OpportunitySaveDialog.vue'

defineOptions({ name: 'CrmAccount' })

const authStore = useAuthStore()
const canQueryOpportunity = computed(() => authStore.permissions.includes('crm:opportunity:query'))

const activeTab = ref<'account' | 'opportunity'>('account')
const sites = ref<CmsSiteVO[]>([])
const users = ref<UserVO[]>([])

const accountColumns: N1TableColumn[] = [
  { field: 'accountNo', title: '客户编号', minWidth: 145 },
  { field: 'companyName', title: '公司名称', minWidth: 200 },
  { field: 'countryCode', title: '国家', width: 85 },
  { field: 'emailDomain', title: '企业域名', minWidth: 150 },
  { field: 'primarySiteName', title: '首建站点', minWidth: 130 },
  { field: 'ownerName', title: '主负责人', width: 110 },
  { field: 'openOpportunityCount', title: '开放商机', width: 90, align: 'right' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'createTime', title: '建档时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 210, fixed: 'right', slot: 'action' },
]

const oppColumns: N1TableColumn[] = [
  { field: 'oppNo', title: '商机编号', minWidth: 145 },
  { field: 'title', title: '采购项目名称', minWidth: 200 },
  { field: 'companyName', title: '客户公司', minWidth: 170 },
  { field: 'originSiteName', title: '来源站点', minWidth: 130 },
  { field: 'ownerName', title: '负责人', width: 110 },
  { field: 'stage', title: '阶段', width: 105, slot: 'stage' },
  { field: 'estimatedAmount', title: '预估金额', width: 115, align: 'right' },
  { field: 'firstResponseAt', title: '可核实首复', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const accountLoading = ref(false)
const accountList = ref<CrmAccountVO[]>([])
const accountTotal = ref(0)
const accountQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  primarySiteId: undefined as string | undefined,
  status: undefined as CrmAccountStatus | undefined,
})

const oppLoading = ref(false)
const oppList = ref<CrmOpportunityVO[]>([])
const oppTotal = ref(0)
const oppQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  originSiteId: undefined as string | undefined,
  stage: undefined as CrmOpportunityStage | undefined,
})

const detailDrawerRef = ref<InstanceType<typeof AccountDetailDrawer>>()
const editDialogRef = ref<InstanceType<typeof AccountEditDialog>>()
const mergeDialogRef = ref<InstanceType<typeof AccountMergeDialog>>()
const oppDialogRef = ref<InstanceType<typeof OpportunitySaveDialog>>()

const route = useRoute()
function openLinkedAccount() {
  const id = route.query.accountId
  if (route.name === 'CrmAccount' && typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
    void detailDrawerRef.value?.open(id)
}
watch(() => route.query.accountId, openLinkedAccount)
onMounted(() => {
  openLinkedAccount()
  loadBaseOptions()
  loadAccounts()
})

async function loadBaseOptions(): Promise<void> {
  const [siteRes, userRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  users.value = userRes.list
}

async function loadAccounts(): Promise<void> {
  accountLoading.value = true
  try {
    const page = await getAccountPageApi({
      pageNo: accountQuery.pageNo,
      pageSize: accountQuery.pageSize,
      keyword: accountQuery.keyword.trim() || undefined,
      primarySiteId: accountQuery.primarySiteId || undefined,
      status: accountQuery.status,
    })
    accountList.value = page.list
    accountTotal.value = page.total
  }
  finally {
    accountLoading.value = false
  }
}

async function loadOpportunities(): Promise<void> {
  oppLoading.value = true
  try {
    const page = await getOpportunityPageApi({
      pageNo: oppQuery.pageNo,
      pageSize: oppQuery.pageSize,
      keyword: oppQuery.keyword.trim() || undefined,
      originSiteId: oppQuery.originSiteId || undefined,
      stage: oppQuery.stage,
    })
    oppList.value = page.list
    oppTotal.value = page.total
  }
  finally {
    oppLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'opportunity') {
    loadOpportunities()
  }
}

function handleAccountQuery(): void {
  accountQuery.pageNo = 1
  loadAccounts()
}

function handleAccountReset(): void {
  accountQuery.keyword = ''
  accountQuery.primarySiteId = undefined
  accountQuery.status = undefined
  handleAccountQuery()
}

function handleAccountPageChange(page: number): void {
  accountQuery.pageNo = page
  loadAccounts()
}

function handleAccountSizeChange(size: number): void {
  accountQuery.pageSize = size
  accountQuery.pageNo = 1
  loadAccounts()
}

function handleOppQuery(): void {
  oppQuery.pageNo = 1
  loadOpportunities()
}

function handleOppReset(): void {
  oppQuery.keyword = ''
  oppQuery.originSiteId = undefined
  oppQuery.stage = undefined
  handleOppQuery()
}

function handleOppPageChange(page: number): void {
  oppQuery.pageNo = page
  loadOpportunities()
}

function handleOppSizeChange(size: number): void {
  oppQuery.pageSize = size
  oppQuery.pageNo = 1
  loadOpportunities()
}

function openAccountDetail(row: CrmAccountVO): void {
  detailDrawerRef.value?.open(row.id)
}

function openEditAccount(row: CrmAccountVO): void {
  editDialogRef.value?.open(row)
}

function openMergeAccount(row: CrmAccountVO): void {
  mergeDialogRef.value?.open(row)
}

function openCreateOpportunity(accountId?: string): void {
  oppDialogRef.value?.openCreate(accountId)
}

function openEditOpportunity(opp: CrmOpportunityVO): void {
  oppDialogRef.value?.openEdit(opp)
}

async function handleReopenOpportunity(opp: CrmOpportunityVO): Promise<void> {
  const promptResult = await ElMessageBox.prompt(
    `请输入重开已丢单商机「${opp.oppNo}」的原因`,
    '丢单重开',
    { inputPlaceholder: '例如：客户重启采购需求' },
  ).catch(() => null)
  if (!promptResult || !promptResult.value?.trim()) {
    return
  }
  await reopenOpportunityApi(opp.id, { reason: promptResult.value.trim() })
  ElMessage.success('已重开商机')
  await handleDataUpdated()
}

async function handleDataUpdated(): Promise<void> {
  await Promise.all([
    loadAccounts(),
    canQueryOpportunity.value && activeTab.value === 'opportunity' ? loadOpportunities() : Promise.resolve(),
    detailDrawerRef.value?.refresh() ?? Promise.resolve(),
  ])
}
</script>
