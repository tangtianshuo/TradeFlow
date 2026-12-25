<!--
  作者: Void
  创建: 2026-12-11

  描述: 模板变更影响预览与批量同步弹窗：扫描关联站点覆写情况并支持增量保留覆写或强制覆盖同步
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`模板影响预览与同步 — ${template?.name ?? ''}`"
    width="760px"
    @closed="resetState"
  >
    <div v-loading="loading" class="sync-body">
      <div class="sync-toolbar">
        <span>当前模板版本：v{{ preview?.templateVersion ?? template?.templateVersion ?? 1 }}</span>
        <el-checkbox v-model="forceOverride">
          强制覆盖站点已人工覆写区块（不勾选则保留站点覆写）
        </el-checkbox>
      </div>

      <N1Table
        persist-key="CmsTemplate:impactPreview"
        :columns="columns"
        :data="preview?.sites ?? []"
        :loading="loading"
      >
        <template #select="{ row }">
          <el-checkbox
            :model-value="selectedSet.has(row.siteId)"
            @change="toggleSite(row.siteId, $event)"
          />
        </template>
        <template #version="{ row }">
          v{{ row.syncedTemplateVersion }} -> v{{ row.latestTemplateVersion }}
        </template>
        <template #syncableBlocks="{ row }">
          {{ (row.syncableBlocks ?? []).length }}
        </template>
        <template #overriddenBlocks="{ row }">
          {{ (row.overriddenBlocks ?? []).length }}
        </template>
        <template #missingPages="{ row }">
          {{ (row.missingPages ?? []).length }}
        </template>
        <template #missingBlocks="{ row }">
          {{ (row.missingBlocks ?? []).length }}
        </template>
      </N1Table>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="syncing"
        :disabled="selectedSiteIds.length === 0"
        @click="handleSync"
      >
        同步至已选站点 ({{ selectedSiteIds.length }})
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { CmsTemplateImpactPreviewVO, CmsTemplateVO } from '@/api/cms/template'
import { getTemplateImpactPreviewApi, syncTemplateToSitesApi } from '@/api/cms/template'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

const emit = defineEmits<{ synced: [] }>()

const columns: N1TableColumn[] = [
  { field: 'select', title: '选', width: 50, align: 'center', slot: 'select' },
  { field: 'siteCode', title: '站点编码', minWidth: 120 },
  { field: 'siteName', title: '站点名称', minWidth: 140 },
  { field: 'version', title: '模板版本变化', minWidth: 110, slot: 'version' },
  { field: 'syncableBlocks', title: '可同步区块', width: 105, align: 'center', slot: 'syncableBlocks' },
  { field: 'overriddenBlocks', title: '已覆写区块', width: 105, align: 'center', slot: 'overriddenBlocks' },
  { field: 'missingPages', title: '缺失页面', width: 95, align: 'center', slot: 'missingPages' },
  { field: 'missingBlocks', title: '缺失区块', width: 95, align: 'center', slot: 'missingBlocks' },
]

const visible = ref(false)
const loading = ref(false)
const syncing = ref(false)
const forceOverride = ref(false)
const template = ref<CmsTemplateVO | null>(null)
const preview = ref<CmsTemplateImpactPreviewVO | null>(null)
const selectedSiteIds = ref<string[]>([])

const selectedSet = computed(() => new Set(selectedSiteIds.value))

async function open(tpl: CmsTemplateVO): Promise<void> {
  template.value = tpl
  forceOverride.value = false
  selectedSiteIds.value = []
  visible.value = true
  loading.value = true
  try {
    preview.value = await getTemplateImpactPreviewApi(tpl.id)
    selectedSiteIds.value = preview.value.sites.map(item => item.siteId)
  }
  finally {
    loading.value = false
  }
}

function resetState(): void {
  template.value = null
  preview.value = null
  selectedSiteIds.value = []
}

function toggleSite(siteId: string, checked: unknown): void {
  if (checked) {
    if (!selectedSet.value.has(siteId)) {
      selectedSiteIds.value = [...selectedSiteIds.value, siteId]
    }
  }
  else {
    selectedSiteIds.value = selectedSiteIds.value.filter(id => id !== siteId)
  }
}

async function handleSync(): Promise<void> {
  if (!template.value || selectedSiteIds.value.length === 0) {
    return
  }
  syncing.value = true
  try {
    const res = await syncTemplateToSitesApi(template.value.id, {
      siteIds: selectedSiteIds.value,
      forceOverride: forceOverride.value,
    })
    ElMessage.success(`同步完成：成功同步 ${res.syncedSiteCount} 个站点`)
    visible.value = false
    emit('synced')
  }
  finally {
    syncing.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.sync-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sync-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}
</style>
