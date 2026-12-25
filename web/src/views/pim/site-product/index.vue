<!--
  作者: Void
  创建: 2026-12-11

  描述: 商品中心（PIM）站点选品上架与双语/SEO 覆写页：按站点筛选、上下架切换与站内文案覆写
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline :model="queryParam" @submit.prevent>
        <el-form-item label="目标站点">
          <el-select
            v-model="queryParam.siteId"
            placeholder="选择授权站点"
            clearable
            style="width: 200px"
            @change="handleQuery"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input
            v-model="queryParam.keyword"
            placeholder="SPU / 覆写标题 / Slug"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="上架状态">
          <el-select
            v-model="queryParam.isPublished"
            placeholder="全部"
            clearable
            style="width: 120px"
            @change="handleQuery"
          >
            <el-option label="已上架" :value="true" />
            <el-option label="未上架" :value="false" />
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
            v-if="canOpenWizard"
            type="primary"
            @click="openWizardForCurrentSite"
          >
            + 向导式新建并上架
          </el-button>
          <el-button
            v-hasPermi="'pim:site-product:update'"
            type="primary"
            plain
            @click="openBatchAssign"
          >
            批量选品分配
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="tableData" :loading="loading">
        <template #productName="{ row }">
          {{
            formatI18nText(row.resolvedTitleI18n) !== '-'
              ? formatI18nText(row.resolvedTitleI18n)
              : formatI18nText(row.overrideTitleI18n) !== '-'
                ? formatI18nText(row.overrideTitleI18n)
                : formatI18nText(row.productNameI18n)
          }}
        </template>
        <template #isPublished="{ row }">
          <el-tag :type="row.isPublished ? 'success' : 'info'" size="small">
            {{ row.isPublished ? '已上架' : '未上架' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'pim:site-product:update'"
            link
            type="primary"
            @click="openOverride(row)"
          >
            双语/SEO覆写
          </el-button>
          <el-button
            v-hasPermi="'pim:site-product:update'"
            link
            :type="row.isPublished ? 'warning' : 'success'"
            @click="handleTogglePublish(row)"
          >
            {{ row.isPublished ? '下架' : '上架' }}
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

    <SiteProductOverrideDialog ref="overrideDialogRef" @saved="loadTable" />
    <SiteProductAssignDialog
      ref="assignDialogRef"
      :sites="sites"
      @assigned="loadTable"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import { formatI18nText } from '@/api/pim/category'
import type { PimSiteProductVO } from '@/api/pim/site-product'
import { getSiteProductPageApi, updateSiteProductApi } from '@/api/pim/site-product'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter } from '@/utils/format'
import SiteProductAssignDialog from '@/views/pim/site-product/components/SiteProductAssignDialog.vue'
import SiteProductOverrideDialog from '@/views/pim/site-product/components/SiteProductOverrideDialog.vue'

defineOptions({ name: 'PimSiteProduct' })

const columns: N1TableColumn[] = [
  { field: 'spuCode', title: 'SPU 编码', minWidth: 130 },
  { field: 'resolvedTitleI18n', title: '站点展示名称', minWidth: 200, slot: 'productName' },
  { field: 'siteSlug', title: '站内 Slug', minWidth: 150 },
  { field: 'sort', title: '排序', width: 80, align: 'center' },
  { field: 'isPublished', title: '状态', width: 90, slot: 'isPublished' },
  { field: 'publishedAt', title: '最近上架时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const sites = ref<CmsSiteVO[]>([])
const tableData = ref<PimSiteProductVO[]>([])
const total = ref(0)

const queryParam = reactive({
  pageNo: 1,
  pageSize: 10,
  siteId: undefined as string | undefined,
  keyword: '',
  isPublished: undefined as boolean | undefined,
})

const overrideDialogRef = ref<InstanceType<typeof SiteProductOverrideDialog>>()
const assignDialogRef = ref<InstanceType<typeof SiteProductAssignDialog>>()
const router = useRouter()
const authStore = useAuthStore()

const canOpenWizard = computed(
  () => authStore.hasPermission('pim:product:create') && authStore.hasPermission('pim:sku:create'),
)

function openWizardForCurrentSite(): void {
  void router.push({
    path: '/pim/product',
    query: queryParam.siteId
      ? { action: 'wizard', siteId: queryParam.siteId }
      : { action: 'wizard' },
  })
}

onMounted(async () => {
  await loadSites()
  await loadTable()
})

async function loadSites(): Promise<void> {
  try {
    const page = await getSitePageApi({ pageNo: 1, pageSize: 100 })
    sites.value = page.list
    if (!queryParam.siteId && sites.value.length > 0) {
      queryParam.siteId = sites.value[0].id
    }
  }
  catch {
    sites.value = []
  }
}

async function loadTable(): Promise<void> {
  loading.value = true
  try {
    const page = await getSiteProductPageApi({
      pageNo: queryParam.pageNo,
      pageSize: queryParam.pageSize,
      siteId: queryParam.siteId,
      keyword: queryParam.keyword.trim() || undefined,
      isPublished: queryParam.isPublished,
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
  queryParam.isPublished = undefined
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

function openOverride(row: PimSiteProductVO): void {
  overrideDialogRef.value?.open(row)
}

function openBatchAssign(): void {
  assignDialogRef.value?.open(queryParam.siteId)
}

async function handleTogglePublish(row: PimSiteProductVO): Promise<void> {
  const nextState = !row.isPublished
  await updateSiteProductApi(row.id, { isPublished: nextState })
  ElMessage.success(nextState ? '已上架至站点' : '已从站点下架')
  await loadTable()
}
</script>
