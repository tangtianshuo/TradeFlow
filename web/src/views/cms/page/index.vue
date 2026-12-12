<!--
  作者: Void
  创建: 2026-12-11

  描述: 站群管理（CMS）双语页面与区块编排页：按站点筛选页面、维护页面 SEO 与区块内容编排
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="目标站点">
          <el-select
            v-model="selectedSiteId"
            placeholder="选择站点"
            style="width: 240px"
            @change="loadPages"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="Slug 过滤">
          <el-input
            v-model="slugFilter"
            placeholder="按路径过滤"
            clearable
          />
        </el-form-item>
        <el-form-item>
          <el-button @click="loadPages">
            刷新
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'cms:page:update'"
            type="primary"
            :disabled="!selectedSiteId"
            @click="openCreatePage"
          >
            新建页面
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table :columns="columns" :data="filteredPages" :loading="loading">
        <template #pageType="{ row }">
          {{ getCmsPageTypeLabel(row.pageType) }}
        </template>
        <template #titleEn="{ row }">
          {{ row.titleI18n?.en || '-' }}
        </template>
        <template #titleZh="{ row }">
          {{ row.titleI18n?.['zh-CN'] || '-' }}
        </template>
        <template #blocksCount="{ row }">
          {{ row.blocks?.length ?? 0 }} 个区块
        </template>
        <template #isEnabled="{ row }">
          <el-tag :type="row.isEnabled ? 'success' : 'info'" size="small">
            {{ row.isEnabled ? '参与发布' : '已禁用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'cms:page:update'"
            link
            type="primary"
            @click="openEditPage(row)"
          >
            页面配置
          </el-button>
          <el-button
            v-hasPermi="'cms:page:update'"
            link
            type="success"
            @click="openBlocks(row)"
          >
            区块编排
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <PageSaveDialog ref="pageSaveRef" @saved="loadPages" />
    <PageBlocksDrawer ref="blocksDrawerRef" @saved="loadPages" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import type { CmsPageVO } from '@/api/cms/page'
import { getCmsPageTypeLabel, getSitePagesApi } from '@/api/cms/page'
import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import PageBlocksDrawer from '@/views/cms/page/components/PageBlocksDrawer.vue'
import PageSaveDialog from '@/views/cms/page/components/PageSaveDialog.vue'

defineOptions({ name: 'CmsPage' })

const columns: N1TableColumn[] = [
  { field: 'slug', title: '路径 Slug', minWidth: 140 },
  { field: 'pageType', title: '页面类型', minWidth: 160, slot: 'pageType' },
  { field: 'titleEn', title: '英文标题', minWidth: 150, slot: 'titleEn' },
  { field: 'titleZh', title: '中文标题', minWidth: 150, slot: 'titleZh' },
  { field: 'blocks', title: '区块数', width: 100, slot: 'blocksCount' },
  { field: 'sort', title: '排序', width: 75, align: 'center' },
  { field: 'isEnabled', title: '发布状态', width: 95, slot: 'isEnabled' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const sites = ref<CmsSiteVO[]>([])
const selectedSiteId = ref('')
const slugFilter = ref('')
const pages = ref<CmsPageVO[]>([])

const pageSaveRef = ref<InstanceType<typeof PageSaveDialog>>()
const blocksDrawerRef = ref<InstanceType<typeof PageBlocksDrawer>>()

const filteredPages = computed(() => {
  const kw = slugFilter.value.trim().toLowerCase()
  if (!kw) {
    return pages.value
  }
  return pages.value.filter(p => p.slug.toLowerCase().includes(kw))
})

onMounted(async () => {
  await loadSites()
  await loadPages()
})

async function loadSites(): Promise<void> {
  try {
    const page = await getSitePageApi({ pageNo: 1, pageSize: 100 })
    sites.value = page.list
    if (!selectedSiteId.value && sites.value.length > 0) {
      selectedSiteId.value = sites.value[0].id
    }
  }
  catch {
    sites.value = []
  }
}

async function loadPages(): Promise<void> {
  if (!selectedSiteId.value) {
    pages.value = []
    return
  }
  loading.value = true
  try {
    pages.value = await getSitePagesApi(selectedSiteId.value)
  }
  finally {
    loading.value = false
  }
}

function openCreatePage(): void {
  if (!selectedSiteId.value) {
    return
  }
  pageSaveRef.value?.open(selectedSiteId.value)
}

function openEditPage(page: CmsPageVO): void {
  pageSaveRef.value?.open(page.siteId, page)
}

function openBlocks(page: CmsPageVO): void {
  blocksDrawerRef.value?.open(page)
}
</script>
