<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）独立子域名 ESP 群发批次、通道配置与全局抑制名单管理页
-->
<template>
  <div class="page-container">
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="日常业务域与营销群发域物理隔离"
      description="授权群发统一走独立发信子域名（如 news.brand.com）及第三方 ESP 通道，严禁占用日常业务邮箱 SMTP；所有群发与一对一推荐共享全局退订/硬退信抑制名单。"
      class="isolation-banner"
    />

    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="授权群发批次" name="campaign">
          <el-form class="search-bar" inline :model="campaignQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="campaignQuery.keyword"
                placeholder="群发主题"
                clearable
                @keyup.enter="handleCampaignQuery"
              />
            </el-form-item>
            <el-form-item label="站点">
              <el-select
                v-model="campaignQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 170px"
                @change="handleCampaignQuery"
              >
                <el-option
                  v-for="site in sites"
                  :key="site.id"
                  :label="site.name"
                  :value="site.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="campaignQuery.status"
                placeholder="全部状态"
                clearable
                style="width: 130px"
                @change="handleCampaignQuery"
              >
                <el-option
                  v-for="item in MAIL_CAMPAIGN_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleCampaignQuery">
                查询
              </el-button>
              <el-button @click="handleCampaignReset">
                重置
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'mail:campaign:send'"
                type="primary"
                @click="openCreateCampaign"
              >
                创建群发批次
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="独立子域名 ESP 通道" name="esp">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item>
              <el-button type="primary" @click="loadEspChannels">
                刷新通道列表
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="退订与抑制名单" name="suppression">
          <el-form class="search-bar" inline :model="suppressionQuery" @submit.prevent>
            <el-form-item label="邮箱">
              <el-input
                v-model="suppressionQuery.keyword"
                placeholder="邮箱地址精确或模糊搜索"
                clearable
                @keyup.enter="handleSuppressionQuery"
              />
            </el-form-item>
            <el-form-item label="抑制原因">
              <el-select
                v-model="suppressionQuery.reasonType"
                placeholder="全部原因"
                clearable
                style="width: 140px"
                @change="handleSuppressionQuery"
              >
                <el-option
                  v-for="item in MAIL_SUPPRESSION_REASON_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleSuppressionQuery">
                查询
              </el-button>
              <el-button @click="handleSuppressionReset">
                重置
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'mail:suppression:manage'"
                type="primary"
                @click="openAddSuppression"
              >
                加入抑制名单
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'campaign'" class="table-card">
      <N1Table
        persist-key="MailCampaign:batches"
        :columns="campaignColumns"
        :data="campaignList"
        :loading="campaignLoading"
      >
        <template #status="{ row }">
          <el-tag :type="getCampaignSendStatusMeta(row.status).tagType" size="small">
            {{ getCampaignSendStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-if="canCancelMailCampaign(row.status)"
            v-hasPermi="'mail:campaign:send'"
            link
            type="danger"
            @click="handleCancelCampaign(row)"
          >
            取消队列
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="campaignTotal"
        :current-page="campaignQuery.pageNo"
        :page-size="campaignQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleCampaignPageChange"
        @size-change="handleCampaignSizeChange"
      />
    </el-card>

    <el-card v-else-if="activeTab === 'esp'" class="table-card">
      <N1Table
        persist-key="MailCampaign:esp"
        :columns="espColumns"
        :data="espChannels"
        :loading="espLoading"
      >
        <template #sendingDomain="{ row }">
          <span>{{ row.sendingDomain }}</span>
          <el-tag
            :type="isValidEspSubdomain(row.sendingDomain) ? 'success' : 'danger'"
            size="small"
            style="margin-left: 6px"
          >
            {{ isValidEspSubdomain(row.sendingDomain) ? '独立子域名' : '域名隔离异常' }}
          </el-tag>
        </template>
        <template #isEnabled="{ row }">
          <el-tag :type="row.isEnabled ? 'success' : 'info'" size="small">
            {{ row.isEnabled ? '启用' : '停用' }}
          </el-tag>
        </template>
      </N1Table>
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="MailCampaign:suppressions"
        :columns="suppressionColumns"
        :data="suppressionList"
        :loading="suppressionLoading"
      >
        <template #reasonType="{ row }">
          <el-tag :type="getSuppressionReasonMeta(row.reasonType).tagType" size="small">
            {{ getSuppressionReasonMeta(row.reasonType).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'mail:suppression:manage'"
            link
            type="danger"
            @click="handleDeleteSuppression(row)"
          >
            移出名单
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="suppressionTotal"
        :current-page="suppressionQuery.pageNo"
        :page-size="suppressionQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleSuppressionPageChange"
        @size-change="handleSuppressionSizeChange"
      />
    </el-card>

    <MailCampaignCreateDialog
      ref="campaignDialogRef"
      :channels="espChannels"
      :sites="sites"
      @saved="loadCampaigns"
    />
    <MailSuppressionDialog ref="suppressionDialogRef" @saved="loadSuppressions" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  MailCampaignSendVO,
  MailCampaignStatus,
  MailEspChannelVO,
  MailSuppressionReason,
  MailSuppressionVO,
} from '@/api/mail/campaign'
import {
  MAIL_CAMPAIGN_STATUS_OPTIONS,
  MAIL_SUPPRESSION_REASON_OPTIONS,
  canCancelMailCampaign,
  cancelMailCampaignApi,
  deleteMailSuppressionApi,
  getCampaignSendStatusMeta,
  getEspChannelsApi,
  getMailCampaignPageApi,
  getMailSuppressionPageApi,
  getSuppressionReasonMeta,
  isValidEspSubdomain,
} from '@/api/mail/campaign'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import MailCampaignCreateDialog from '@/views/mail/campaign/components/MailCampaignCreateDialog.vue'
import MailSuppressionDialog from '@/views/mail/campaign/components/MailSuppressionDialog.vue'

defineOptions({ name: 'MailCampaign' })

const activeTab = ref<'campaign' | 'esp' | 'suppression'>('campaign')
const sites = ref<CmsSiteVO[]>([])
const espChannels = ref<MailEspChannelVO[]>([])

const campaignColumns: N1TableColumn[] = [
  { field: 'subject', title: '群发主题', minWidth: 220 },
  { field: 'siteName', title: '归属站点', minWidth: 130 },
  { field: 'sendingDomain', title: 'ESP 发信子域', minWidth: 170 },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'totalCount', title: '总人数', width: 85, align: 'right' },
  { field: 'sentCount', title: '已发', width: 80, align: 'right' },
  { field: 'suppressedCount', title: '抑制跳过', width: 90, align: 'right' },
  { field: 'bouncedCount', title: '退信', width: 80, align: 'right' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 110, fixed: 'right', slot: 'action' },
]

const espColumns: N1TableColumn[] = [
  { field: 'name', title: '通道名称', minWidth: 160 },
  { field: 'providerCode', title: '服务商', width: 120 },
  { field: 'sendingDomain', title: '独立发信子域', minWidth: 220, slot: 'sendingDomain' },
  { field: 'fromEmail', title: 'From 地址', minWidth: 190 },
  { field: 'replyToEmail', title: '业务 Reply-To', minWidth: 190 },
  { field: 'dailyLimit', title: '日发信限额', width: 110, align: 'right' },
  { field: 'isEnabled', title: '状态', width: 90, slot: 'isEnabled' },
]

const suppressionColumns: N1TableColumn[] = [
  { field: 'email', title: '抑制邮箱', minWidth: 220 },
  { field: 'reasonType', title: '抑制原因', width: 130, slot: 'reasonType' },
  { field: 'sourceDetail', title: '来源详情', minWidth: 240 },
  { field: 'suppressedAt', title: '抑制生效时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 110, fixed: 'right', slot: 'action' },
]

const campaignLoading = ref(false)
const campaignList = ref<MailCampaignSendVO[]>([])
const campaignTotal = ref(0)
const campaignQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  status: undefined as MailCampaignStatus | undefined,
})

const espLoading = ref(false)

const suppressionLoading = ref(false)
const suppressionList = ref<MailSuppressionVO[]>([])
const suppressionTotal = ref(0)
const suppressionQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  reasonType: undefined as MailSuppressionReason | undefined,
})

const campaignDialogRef = ref<InstanceType<typeof MailCampaignCreateDialog>>()
const suppressionDialogRef = ref<InstanceType<typeof MailSuppressionDialog>>()

onMounted(() => {
  loadBaseOptions()
  loadCampaigns()
})

async function loadBaseOptions(): Promise<void> {
  const [siteRes, espRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getEspChannelsApi().catch(() => []),
  ])
  sites.value = siteRes.list
  espChannels.value = espRes
}

async function loadEspChannels(): Promise<void> {
  espLoading.value = true
  try {
    espChannels.value = await getEspChannelsApi()
  }
  finally {
    espLoading.value = false
  }
}

async function loadCampaigns(): Promise<void> {
  campaignLoading.value = true
  try {
    const page = await getMailCampaignPageApi({
      pageNo: campaignQuery.pageNo,
      pageSize: campaignQuery.pageSize,
      keyword: campaignQuery.keyword.trim() || undefined,
      siteId: campaignQuery.siteId || undefined,
      status: campaignQuery.status,
    })
    campaignList.value = page.list
    campaignTotal.value = page.total
  }
  finally {
    campaignLoading.value = false
  }
}

async function loadSuppressions(): Promise<void> {
  suppressionLoading.value = true
  try {
    const page = await getMailSuppressionPageApi({
      pageNo: suppressionQuery.pageNo,
      pageSize: suppressionQuery.pageSize,
      keyword: suppressionQuery.keyword.trim() || undefined,
      reasonType: suppressionQuery.reasonType,
    })
    suppressionList.value = page.list
    suppressionTotal.value = page.total
  }
  finally {
    suppressionLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'esp') {
    loadEspChannels()
  }
  else if (name === 'suppression') {
    loadSuppressions()
  }
}

function handleCampaignQuery(): void {
  campaignQuery.pageNo = 1
  loadCampaigns()
}

function handleCampaignReset(): void {
  campaignQuery.keyword = ''
  campaignQuery.siteId = undefined
  campaignQuery.status = undefined
  handleCampaignQuery()
}

function handleCampaignPageChange(page: number): void {
  campaignQuery.pageNo = page
  loadCampaigns()
}

function handleCampaignSizeChange(size: number): void {
  campaignQuery.pageSize = size
  campaignQuery.pageNo = 1
  loadCampaigns()
}

function openCreateCampaign(): void {
  campaignDialogRef.value?.open()
}

async function handleCancelCampaign(row: MailCampaignSendVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定取消排队中的群发批次「${row.subject}」吗？`,
    '取消确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await cancelMailCampaignApi(row.id)
  ElMessage.success('已取消该群发批次')
  await loadCampaigns()
}

function handleSuppressionQuery(): void {
  suppressionQuery.pageNo = 1
  loadSuppressions()
}

function handleSuppressionReset(): void {
  suppressionQuery.keyword = ''
  suppressionQuery.reasonType = undefined
  handleSuppressionQuery()
}

function handleSuppressionPageChange(page: number): void {
  suppressionQuery.pageNo = page
  loadSuppressions()
}

function handleSuppressionSizeChange(size: number): void {
  suppressionQuery.pageSize = size
  suppressionQuery.pageNo = 1
  loadSuppressions()
}

function openAddSuppression(): void {
  suppressionDialogRef.value?.open()
}

async function handleDeleteSuppression(row: MailSuppressionVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定将「${row.email}」从全局抑制名单中移除吗？`,
    '移除确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteMailSuppressionApi(row.id)
  ElMessage.success('已移出抑制名单')
  await loadSuppressions()
}
</script>

<style scoped>
.isolation-banner {
  margin-bottom: 12px;
}
</style>
