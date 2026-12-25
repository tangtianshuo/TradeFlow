<!--
  作者: Void
  创建: 2026-12-11

  描述: 站群管理（CMS）运维总览页：健康统计卡片、状态/域名/证书异常筛选、启停、域名探测、预览、预检发布、回滚与批量建站
-->
<template>
  <div class="page-container">
    <div v-if="overview?.summary" class="status-grid">
      <div class="stat-card">
        <div class="stat-label">
          站点总数
        </div>
        <div class="stat-value">
          {{ overview.summary.totalSites }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          已启用发布
        </div>
        <div class="stat-value">
          {{ overview.summary.activeSites }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          草稿 / 已停用
        </div>
        <div class="stat-value">
          {{ overview.summary.draftSites }} / {{ overview.summary.disabledSites }}
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">
          域名异常 / 证书告警 / 缺主域
        </div>
        <div class="stat-value alert-value">
          {{ overview.summary.dnsAbnormalSites }} / {{ overview.summary.tlsAlertSites }} / {{ overview.summary.missingPrimarySites }}
        </div>
      </div>
    </div>

    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="站点编码 / 名称 / 主域"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="站点状态">
          <el-select
            v-model="queryParam.status"
            placeholder="全部"
            clearable
            style="width: 130px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in CMS_SITE_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="仅看异常">
          <el-switch v-model="queryParam.hasAlert" @change="handleQuery" />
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
            v-hasPermi="'cms:site:create'"
            type="primary"
            @click="openCreateSite"
          >
            新建站点
          </el-button>
          <el-button
            v-hasPermi="'cms:site:create'"
            type="success"
            @click="openBatchProvision"
          >
            批量建站
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #primaryDomain="{ row }">
          <div v-if="resolveSitePrimaryDomain(row)" class="domain-cell">
            <span>{{ resolveSitePrimaryDomain(row)!.host }}</span>
            <div class="domain-tags">
              <el-tag :type="getCmsDnsStatusMeta(resolveSitePrimaryDomain(row)!.dnsStatus).tagType" size="small">
                DNS:{{ getCmsDnsStatusMeta(resolveSitePrimaryDomain(row)!.dnsStatus).label }}
              </el-tag>
              <el-tag :type="getCmsTlsStatusMeta(resolveSitePrimaryDomain(row)!.tlsStatus).tagType" size="small">
                TLS:{{ getCmsTlsStatusMeta(resolveSitePrimaryDomain(row)!.tlsStatus).label }}
              </el-tag>
            </div>
          </div>
          <el-tag v-else type="warning" size="small">
            未绑定主域
          </el-tag>
        </template>
        <template #locales="{ row }">
          <span>{{ (row.locales || []).join(', ') }}（主:{{ row.defaultLocale }}）</span>
        </template>
        <template #status="{ row }">
          <el-tag :type="getCmsSiteStatusMeta(row.status).tagType" size="small">
            {{ getCmsSiteStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'cms:site:update'"
            link
            type="primary"
            @click="openEditSite(row)"
          >
            配置
          </el-button>
          <el-button
            v-hasPermi="'cms:domain:manage'"
            link
            type="primary"
            @click="openDomains(row)"
          >
            域名探测
          </el-button>
          <el-button
            v-hasPermi="'cms:site:preview'"
            link
            type="primary"
            :disabled="row.status === CMS_SITE_STATUS.DISABLED"
            @click="openPreview(row)"
          >
            草稿预览
          </el-button>
          <el-button
            v-hasPermi="'cms:site:publish'"
            link
            type="success"
            :disabled="row.status === CMS_SITE_STATUS.DISABLED"
            @click="openPublish(row)"
          >
            预检发布
          </el-button>
          <el-button
            v-hasPermi="'cms:site:query'"
            link
            type="primary"
            @click="openReleases(row)"
          >
            版本回滚
          </el-button>
          <el-button
            v-hasPermi="'cms:site:update'"
            link
            :type="row.status === CMS_SITE_STATUS.DISABLED ? 'success' : 'danger'"
            @click="handleToggleStatus(row)"
          >
            {{ row.status === CMS_SITE_STATUS.DISABLED ? '启用' : '停用' }}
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

    <SiteSaveDialog
      ref="saveDialogRef"
      :templates="templates"
      :collections="collections"
      @saved="refreshAll"
    />
    <SiteDomainDrawer ref="domainDrawerRef" @changed="refreshAll" />
    <SitePreviewDialog ref="previewDialogRef" />
    <SitePublishDialog ref="publishDialogRef" @published="refreshAll" />
    <SiteReleaseDrawer ref="releaseDrawerRef" @rolled-back="refreshAll" />
    <SiteProvisionBatchDialog
      ref="provisionDialogRef"
      :templates="templates"
      :collections="collections"
      @provisioned="refreshAll"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteOverviewVO, CmsSiteStatus, CmsSiteVO } from '@/api/cms/site'
import {
  CMS_SITE_STATUS,
  CMS_SITE_STATUS_OPTIONS,
  getCmsDnsStatusMeta,
  getCmsSiteStatusMeta,
  getCmsTlsStatusMeta,
  getSiteOverviewApi,
  getSitePageApi,
  resolveSitePrimaryDomain,
  updateSiteStatusApi,
} from '@/api/cms/site'
import type { CmsCollectionVO, CmsTemplateVO } from '@/api/cms/template'
import { getCollectionListApi, getTemplateListApi } from '@/api/cms/template'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import SiteDomainDrawer from '@/views/cms/site/components/SiteDomainDrawer.vue'
import SitePreviewDialog from '@/views/cms/site/components/SitePreviewDialog.vue'
import SiteProvisionBatchDialog from '@/views/cms/site/components/SiteProvisionBatchDialog.vue'
import SitePublishDialog from '@/views/cms/site/components/SitePublishDialog.vue'
import SiteReleaseDrawer from '@/views/cms/site/components/SiteReleaseDrawer.vue'
import SiteSaveDialog from '@/views/cms/site/components/SiteSaveDialog.vue'

defineOptions({ name: 'CmsSite' })

const columns: N1TableColumn[] = [
  { field: 'code', title: '站点编码', minWidth: 130 },
  { field: 'name', title: '站点名称', minWidth: 150 },
  { field: 'primaryDomain', title: '主域与 DNS / TLS', minWidth: 240, slot: 'primaryDomain' },
  { field: 'locales', title: '语种配置', minWidth: 160, slot: 'locales' },
  { field: 'status', title: '状态', width: 90, slot: 'status' },
  { field: 'publishedAt', title: '最近发布', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 280, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const overview = ref<CmsSiteOverviewVO | null>(null)
const tableData = ref<CmsSiteVO[]>([])
const total = ref(0)
const templates = ref<CmsTemplateVO[]>([])
const collections = ref<CmsCollectionVO[]>([])

const queryParam = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: '',
  status: undefined as CmsSiteStatus | undefined,
  hasAlert: false,
})

const saveDialogRef = ref<InstanceType<typeof SiteSaveDialog>>()
const domainDrawerRef = ref<InstanceType<typeof SiteDomainDrawer>>()
const previewDialogRef = ref<InstanceType<typeof SitePreviewDialog>>()
const publishDialogRef = ref<InstanceType<typeof SitePublishDialog>>()
const releaseDrawerRef = ref<InstanceType<typeof SiteReleaseDrawer>>()
const provisionDialogRef = ref<InstanceType<typeof SiteProvisionBatchDialog>>()

onMounted(() => {
  loadMetaOptions()
  refreshAll()
})

async function loadMetaOptions(): Promise<void> {
  try {
    const [tplRes, colRes] = await Promise.all([
      getTemplateListApi(),
      getCollectionListApi(),
    ])
    templates.value = Array.isArray(tplRes) ? tplRes : tplRes.list
    collections.value = Array.isArray(colRes) ? colRes : colRes.list
  }
  catch {
    templates.value = []
    collections.value = []
  }
}

async function loadOverview(): Promise<void> {
  try {
    overview.value = await getSiteOverviewApi()
  }
  catch {
    overview.value = null
  }
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const keyword = queryParam.keyword.trim() || undefined
    if (queryParam.hasAlert) {
      const res = await getSiteOverviewApi({
        pageNo: queryParam.pageNo,
        pageSize: queryParam.pageSize,
        keyword,
        status: queryParam.status,
        abnormalOnly: true,
      })
      overview.value = res
      tableData.value = res.list.map(item => ({
        ...item.site,
        primaryDomain: item.primaryDomain,
        domains: item.domains,
      }))
      total.value = res.total
    }
    else {
      const page = await getSitePageApi({
        pageNo: queryParam.pageNo,
        pageSize: queryParam.pageSize,
        keyword,
        status: queryParam.status,
      })
      tableData.value = page.list
      total.value = page.total
    }
  }
  finally {
    loading.value = false
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([loadOverview(), loadTable()])
}

function handleQuery(): void {
  queryParam.pageNo = 1
  loadTable()
}

function handleReset(): void {
  queryParam.keyword = ''
  queryParam.status = undefined
  queryParam.hasAlert = false
  handleQuery()
}

function handlePageChange(pageNo: number): void {
  queryParam.pageNo = pageNo
  loadTable()
}

function handleSizeChange(pageSize: number): void {
  queryParam.pageSize = pageSize
  queryParam.pageNo = 1
  loadTable()
}

function openCreateSite(): void {
  saveDialogRef.value?.open()
}

function openEditSite(site: CmsSiteVO): void {
  saveDialogRef.value?.open(site)
}

function openDomains(site: CmsSiteVO): void {
  domainDrawerRef.value?.open(site)
}

function openPreview(site: CmsSiteVO): void {
  previewDialogRef.value?.open(site)
}

function openPublish(site: CmsSiteVO): void {
  publishDialogRef.value?.open(site)
}

function openReleases(site: CmsSiteVO): void {
  releaseDrawerRef.value?.open(site)
}

function openBatchProvision(): void {
  provisionDialogRef.value?.open()
}

async function handleToggleStatus(site: CmsSiteVO): Promise<void> {
  const isDisabled = site.status === CMS_SITE_STATUS.DISABLED
  const targetStatus = isDisabled ? CMS_SITE_STATUS.ACTIVE : CMS_SITE_STATUS.DISABLED
  const confirmed = await ElMessageBox.confirm(
    isDisabled
      ? `确定重新启用站点「${site.name}」吗？`
      : `停用后「${site.name}」将停止对外访问（返回 404）并暂停新询盘受理，历史数据保留。确定停用吗？`,
    '状态变更确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await updateSiteStatusApi(site.id, targetStatus)
  ElMessage.success(isDisabled ? '站点已启用' : '站点已停用')
  await refreshAll()
}
</script>

<style scoped>
.status-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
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

.alert-value {
  color: var(--n1-board-status-warn);
}

.domain-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.domain-tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
</style>
