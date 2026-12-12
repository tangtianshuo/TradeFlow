<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点发布历史与一键回滚抽屉：展示不可变发布版本快照记录并支持回滚至指定历史版本
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`发布历史与回滚 — ${site?.name ?? ''}`"
    size="760px"
  >
    <N1Table
      persist-key="CmsSite:releases"
      :columns="columns"
      :data="releases"
      :loading="loading"
    >
      <template #versionNo="{ row }">
        <el-tag size="small" type="primary">
          v{{ row.versionNo }}
        </el-tag>
      </template>
      <template #status="{ row }">
        <el-tag :type="getReleaseStatusMeta(row.status).tagType" size="small">
          {{ getReleaseStatusMeta(row.status).label }}
        </el-tag>
      </template>
      <template #action="{ row }">
        <el-button
          v-hasPermi="'cms:site:publish'"
          link
          type="warning"
          :disabled="row.status === CMS_RELEASE_STATUS.ACTIVE || row.status === CMS_RELEASE_STATUS.FAILED"
          @click="handleRollback(row)"
        >
          回滚到此版
        </el-button>
      </template>
    </N1Table>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref } from 'vue'

import type { CmsPublishReleaseVO, CmsSiteVO } from '@/api/cms/site'
import {
  CMS_RELEASE_STATUS,
  getReleaseStatusMeta,
  getSiteReleasesApi,
  rollbackSiteReleaseApi,
} from '@/api/cms/site'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

const emit = defineEmits<{ rolledBack: [] }>()

const columns: N1TableColumn[] = [
  { field: 'versionNo', title: '版本号', width: 90, slot: 'versionNo' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'releaseNote', title: '发布/回滚说明', minWidth: 190 },
  { field: 'publishedAt', title: '生效时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 110, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const site = ref<CmsSiteVO | null>(null)
const releases = ref<CmsPublishReleaseVO[]>([])

async function open(targetSite: CmsSiteVO): Promise<void> {
  site.value = targetSite
  visible.value = true
  await reload()
}

async function reload(): Promise<void> {
  if (!site.value) {
    return
  }
  loading.value = true
  try {
    releases.value = await getSiteReleasesApi(site.value.id)
  }
  finally {
    loading.value = false
  }
}

async function handleRollback(release: CmsPublishReleaseVO): Promise<void> {
  if (!site.value) {
    return
  }
  const confirmed = await ElMessageBox.confirm(
    `确定将站点「${site.value.name}」立即回滚至版本 v${release.versionNo} 吗？`,
    '回滚确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await rollbackSiteReleaseApi(site.value.id, release.id)
  ElMessage.success(`已回滚至 v${release.versionNo}`)
  await reload()
  emit('rolledBack')
}

defineExpose({ open })
</script>
