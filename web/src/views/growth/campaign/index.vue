<!--
  作者: Void
  创建: 2026-12-11

  描述: 增长运营（Growth）推广活动、标准 UTM 追踪链接生成与归因汇总页
-->
<template>
  <div class="page-container">
    <div v-if="summary" class="status-grid">
      <div class="stat-card">
        <div class="stat-label">
          可核实来源提交总计
        </div>
        <div class="stat-value">
          {{ summary.totalVerifiableSubmissions }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          未知来源提交（显式隔离）
        </div>
        <div class="stat-value">
          {{ summary.unknownSourceSubmissions }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          WhatsApp / 邮件引导点击总计
        </div>
        <div class="stat-value">
          {{ summary.totalLeadClicks }}
        </div>
      </div>
    </div>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      class="isolation-tip"
      title="统计口径隔离说明"
      description="本页归因统计严格基于独立站可核实表单提交与引导点击（First-Touch / Submit-Touch + gclid/fbclid/tf_cid），不与 GSC 搜索展现/点击混算转化率。"
    />

    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="推广活动" name="campaign">
          <el-form class="search-bar" inline :model="campaignQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="campaignQuery.keyword"
                placeholder="活动编码 / 名称"
                clearable
                @keyup.enter="handleCampaignQuery"
              />
            </el-form-item>
            <el-form-item label="渠道">
              <el-select
                v-model="campaignQuery.channel"
                placeholder="全部渠道"
                clearable
                style="width: 150px"
                @change="handleCampaignQuery"
              >
                <el-option
                  v-for="item in GROWTH_CHANNEL_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="campaignQuery.status"
                placeholder="全部"
                clearable
                style="width: 120px"
                @change="handleCampaignQuery"
              >
                <el-option
                  v-for="item in GROWTH_CAMPAIGN_STATUS_OPTIONS"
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
                v-hasPermi="'growth:campaign:create'"
                type="primary"
                @click="openCreateCampaign"
              >
                新建推广活动
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="UTM 追踪链接" name="link">
          <el-form class="search-bar" inline :model="linkQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="linkQuery.keyword"
                placeholder="linkCode / 用途备注 / 落地路径"
                clearable
                @keyup.enter="handleLinkQuery"
              />
            </el-form-item>
            <el-form-item label="所属站点">
              <el-select
                v-model="linkQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 180px"
                @change="handleLinkQuery"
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
              <el-button type="primary" @click="handleLinkQuery">
                查询
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-hasPermi="'growth:campaign:create'"
                type="primary"
                @click="openCreateLink()"
              >
                生成 UTM 链接
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="渠道归因汇总" name="summary">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="按站点筛选">
              <el-select
                v-model="summarySiteId"
                placeholder="全站汇总"
                clearable
                style="width: 220px"
                @change="loadSummary"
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
              <el-button type="primary" @click="loadSummary">
                刷新汇总
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'campaign'" class="table-card">
      <N1Table
        persist-key="GrowthCampaign:campaigns"
        :columns="campaignColumns"
        :data="campaignList"
        :loading="campaignLoading"
      >
        <template #channel="{ row }">
          {{ getGrowthChannelLabel(row.channel) }}
        </template>
        <template #budget="{ row }">
          {{ row.budgetAmount != null ? `${row.budgetCurrency} ${Number(row.budgetAmount).toFixed(2)}` : '-' }}
        </template>
        <template #status="{ row }">
          <el-tag :type="getCampaignStatusMeta(row.status).tagType" size="small">
            {{ getCampaignStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'growth:campaign:update'"
            link
            type="primary"
            @click="openEditCampaign(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'growth:campaign:create'"
            link
            type="success"
            @click="openCreateLink(row)"
          >
            生成链接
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

    <el-card v-else-if="activeTab === 'link'" class="table-card">
      <N1Table
        persist-key="GrowthCampaign:links"
        :columns="linkColumns"
        :data="linkList"
        :loading="linkLoading"
      >
        <template #action="{ row }">
          <el-button link type="primary" @click="copyFullUrl(row.fullUrl)">
            复制 URL
          </el-button>
          <el-button
            v-hasPermi="'growth:campaign:update'"
            link
            type="danger"
            @click="handleDeleteLink(row)"
          >
            删除
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="linkTotal"
        :current-page="linkQuery.pageNo"
        :page-size="linkQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleLinkPageChange"
        @size-change="handleLinkSizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="GrowthCampaign:summary"
        :columns="summaryColumns"
        :data="summary?.rows ?? []"
        :loading="summaryLoading"
      >
        <template #channel="{ row }">
          {{ getGrowthChannelLabel(row.channel) }}
        </template>
      </N1Table>
    </el-card>

    <CampaignSaveDialog
      ref="campaignDialogRef"
      :sites="sites"
      @saved="loadCampaigns"
    />
    <TrackingLinkCreateDialog
      ref="linkDialogRef"
      :sites="sites"
      :campaigns="campaignList"
      @created="handleLinkCreated"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  GrowthAttributionSummaryVO,
  GrowthCampaignStatus,
  GrowthCampaignVO,
  GrowthTrackingLinkVO,
} from '@/api/growth/campaign'
import {
  GROWTH_CAMPAIGN_STATUS_OPTIONS,
  GROWTH_CHANNEL_OPTIONS,
  deleteTrackingLinkApi,
  getAttributionSummaryApi,
  getCampaignPageApi,
  getCampaignStatusMeta,
  getGrowthChannelLabel,
  getTrackingLinkPageApi,
} from '@/api/growth/campaign'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import CampaignSaveDialog from '@/views/growth/campaign/components/CampaignSaveDialog.vue'
import TrackingLinkCreateDialog from '@/views/growth/campaign/components/TrackingLinkCreateDialog.vue'

defineOptions({ name: 'GrowthCampaign' })

const campaignColumns: N1TableColumn[] = [
  { field: 'code', title: '活动编码', minWidth: 140 },
  { field: 'name', title: '活动名称', minWidth: 170 },
  { field: 'channel', title: '渠道', width: 130, slot: 'channel' },
  { field: 'budgetAmount', title: '预算', width: 130, slot: 'budget' },
  { field: 'status', title: '状态', width: 90, slot: 'status' },
  { field: 'startAt', title: '开始时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'endAt', title: '结束时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 160, fixed: 'right', slot: 'action' },
]

const linkColumns: N1TableColumn[] = [
  { field: 'linkCode', title: 'tf_cid', width: 120 },
  { field: 'label', title: '用途备注', minWidth: 150 },
  { field: 'landingPath', title: '落地路径', minWidth: 140 },
  { field: 'utmSource', title: 'utm_source', width: 120 },
  { field: 'utmMedium', title: 'utm_medium', width: 120 },
  { field: 'utmCampaign', title: 'utm_campaign', minWidth: 130 },
  { field: 'fullUrl', title: '完整标准追踪 URL', minWidth: 260 },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 140, fixed: 'right', slot: 'action' },
]

const summaryColumns: N1TableColumn[] = [
  { field: 'channel', title: '投放渠道', minWidth: 140, slot: 'channel' },
  { field: 'campaignName', title: '活动名称', minWidth: 180 },
  { field: 'verifiableSubmissions', title: '可核实表单提交', width: 140, align: 'right' },
  { field: 'leadClicks', title: '引导点击总计', width: 130, align: 'right' },
  { field: 'whatsappClicks', title: 'WhatsApp 点击', width: 130, align: 'right' },
  { field: 'mailtoClicks', title: 'Mailto 点击', width: 120, align: 'right' },
]

const activeTab = ref<'campaign' | 'link' | 'summary'>('campaign')
const sites = ref<CmsSiteVO[]>([])

const campaignLoading = ref(false)
const campaignList = ref<GrowthCampaignVO[]>([])
const campaignTotal = ref(0)
const campaignQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: '',
  channel: undefined as string | undefined,
  status: undefined as GrowthCampaignStatus | undefined,
})

const linkLoading = ref(false)
const linkList = ref<GrowthTrackingLinkVO[]>([])
const linkTotal = ref(0)
const linkQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: '',
  siteId: undefined as string | undefined,
})

const summaryLoading = ref(false)
const summarySiteId = ref<string | undefined>(undefined)
const summary = ref<GrowthAttributionSummaryVO | null>(null)

const campaignDialogRef = ref<InstanceType<typeof CampaignSaveDialog>>()
const linkDialogRef = ref<InstanceType<typeof TrackingLinkCreateDialog>>()

onMounted(() => {
  loadSites()
  loadCampaigns()
  loadSummary()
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

async function loadCampaigns(): Promise<void> {
  campaignLoading.value = true
  try {
    const page = await getCampaignPageApi({
      pageNo: campaignQuery.pageNo,
      pageSize: campaignQuery.pageSize,
      keyword: campaignQuery.keyword.trim() || undefined,
      channel: campaignQuery.channel,
      status: campaignQuery.status,
    })
    campaignList.value = page.list
    campaignTotal.value = page.total
  }
  finally {
    campaignLoading.value = false
  }
}

async function loadLinks(): Promise<void> {
  linkLoading.value = true
  try {
    const page = await getTrackingLinkPageApi({
      pageNo: linkQuery.pageNo,
      pageSize: linkQuery.pageSize,
      keyword: linkQuery.keyword.trim() || undefined,
      siteId: linkQuery.siteId,
    })
    linkList.value = page.list
    linkTotal.value = page.total
  }
  finally {
    linkLoading.value = false
  }
}

async function loadSummary(): Promise<void> {
  summaryLoading.value = true
  try {
    summary.value = await getAttributionSummaryApi({
      siteId: summarySiteId.value,
    })
  }
  catch {
    summary.value = null
  }
  finally {
    summaryLoading.value = false
  }
}

function handleTabChange(tab: string | number): void {
  if (tab === 'link' && linkList.value.length === 0) {
    loadLinks()
  }
  else if (tab === 'summary') {
    loadSummary()
  }
}

function handleCampaignQuery(): void {
  campaignQuery.pageNo = 1
  loadCampaigns()
}

function handleCampaignReset(): void {
  campaignQuery.keyword = ''
  campaignQuery.channel = undefined
  campaignQuery.status = undefined
  handleCampaignQuery()
}

function handleCampaignPageChange(pageNo: number): void {
  campaignQuery.pageNo = pageNo
  loadCampaigns()
}

function handleCampaignSizeChange(pageSize: number): void {
  campaignQuery.pageSize = pageSize
  campaignQuery.pageNo = 1
  loadCampaigns()
}

function handleLinkQuery(): void {
  linkQuery.pageNo = 1
  loadLinks()
}

function handleLinkPageChange(pageNo: number): void {
  linkQuery.pageNo = pageNo
  loadLinks()
}

function handleLinkSizeChange(pageSize: number): void {
  linkQuery.pageSize = pageSize
  linkQuery.pageNo = 1
  loadLinks()
}

function openCreateCampaign(): void {
  campaignDialogRef.value?.open()
}

function openEditCampaign(campaign: GrowthCampaignVO): void {
  campaignDialogRef.value?.open(campaign)
}

function openCreateLink(campaign?: GrowthCampaignVO): void {
  linkDialogRef.value?.open(campaign)
}

async function handleLinkCreated(): Promise<void> {
  activeTab.value = 'link'
  await loadLinks()
}

async function copyFullUrl(url: string): Promise<void> {
  await navigator.clipboard?.writeText(url).catch(() => undefined)
  ElMessage.success('已复制追踪链接')
}

async function handleDeleteLink(link: GrowthTrackingLinkVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定删除追踪链接「${link.label} (${link.linkCode})」吗？`,
    '删除确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteTrackingLinkApi(link.id)
  ElMessage.success('已删除追踪链接')
  await loadLinks()
}
</script>

<style scoped>
.status-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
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

.isolation-tip {
  margin-bottom: 12px;
}
</style>
