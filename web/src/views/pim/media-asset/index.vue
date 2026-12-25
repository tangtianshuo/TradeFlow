<!--
  作者: Void
  创建: 2026-12-25

  描述: 商品中心-统一素材资产与公开授权管理页（展示 SHA-256、旧站 /api/media/file 路径兼容与公开授权状态）
-->
<template>
  <div class="n1-page">
    <el-card shadow="never" class="n1-card">
      <div class="n1-toolbar">
        <div class="n1-toolbar__left">
          <el-select
            v-model="query.siteId"
            clearable
            placeholder="全部授权站点 / 中央库"
            style="width: 240px"
            @change="loadAssets"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
          <el-select
            v-model="query.isPublic"
            clearable
            placeholder="公开授权状态"
            style="width: 150px"
            @change="loadAssets"
          >
            <el-option label="已公开授权" :value="true" />
            <el-option label="仅内部私有" :value="false" />
          </el-select>
          <el-button @click="loadAssets">
            刷新
          </el-button>
        </div>
        <el-button
          v-permission="'pim:media:manage'"
          type="primary"
          @click="dialogVisible = true"
        >
          登记素材资产
        </el-button>
      </div>

      <el-table v-loading="loading" :data="assets" border style="width: 100%; margin-top: 16px">
        <el-table-column prop="originalFilename" label="文件名" min-width="180" show-overflow-tooltip />
        <el-table-column prop="mimeType" label="MIME" width="130" />
        <el-table-column prop="legacyPublicPath" label="旧站公开路径" min-width="220" show-overflow-tooltip />
        <el-table-column label="公开授权" width="110">
          <template #default="{ row }">
            <el-tag :type="row.isPublic ? 'success' : 'warning'">
              {{ row.isPublic ? '允许公开' : '内部私有' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sha256" label="SHA-256" min-width="180" show-overflow-tooltip />
      </el-table>
    </el-card>

    <el-dialog v-model="dialogVisible" title="登记素材资产" width="560px" :close-on-click-modal="false">
      <el-form :model="form" label-width="110px">
        <el-form-item label="归属站点">
          <el-select v-model="form.siteId" clearable placeholder="留空表示企业中央公共库" style="width: 100%">
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="存储键" required>
          <el-input v-model="form.storageKey" placeholder="public/... 或 private/..." />
        </el-form-item>
        <el-form-item label="SHA-256" required>
          <el-input v-model="form.sha256" maxlength="64" placeholder="64 位十六进制摘要" />
        </el-form-item>
        <el-form-item label="MIME 类型" required>
          <el-input v-model="form.mimeType" placeholder="image/jpeg 或 application/pdf" />
        </el-form-item>
        <el-form-item label="旧站公开路径">
          <el-input v-model="form.legacyPublicPath" placeholder="/api/media/file/xxx.jpg（可选）" />
        </el-form-item>
        <el-form-item label="允许公开展示">
          <el-switch v-model="form.isPublic" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="saving" @click="handleCreate">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { PimMediaAssetVO } from '@/api/pim/media-asset'
import { createMediaAssetApi, getMediaAssetPageApi } from '@/api/pim/media-asset'

defineOptions({ name: 'PimMediaAsset' })

const sites = ref<CmsSiteVO[]>([])
const assets = ref<PimMediaAssetVO[]>([])
const loading = ref(false)
const dialogVisible = ref(false)
const saving = ref(false)

const query = reactive({
  siteId: undefined as string | undefined,
  isPublic: undefined as boolean | undefined,
})

const form = reactive({
  siteId: null as string | null,
  storageKey: '',
  sha256: '',
  mimeType: 'image/jpeg',
  legacyPublicPath: '',
  isPublic: true,
})

async function loadAssets(): Promise<void> {
  loading.value = true
  try {
    const res = await getMediaAssetPageApi({
      pageNo: 1,
      pageSize: 50,
      siteId: query.siteId,
      isPublic: query.isPublic,
    })
    assets.value = res.list
  }
  finally {
    loading.value = false
  }
}

async function handleCreate(): Promise<void> {
  if (!form.storageKey.trim() || !form.sha256.trim()) {
    ElMessage.warning('请填写存储键与 SHA-256 摘要')
    return
  }
  saving.value = true
  try {
    await createMediaAssetApi({
      siteId: form.siteId,
      storageKey: form.storageKey.trim(),
      sha256: form.sha256.trim(),
      mimeType: form.mimeType.trim(),
      legacyPublicPath: form.legacyPublicPath.trim() || null,
      isPublic: form.isPublic,
    })
    ElMessage.success('素材资产已登记')
    dialogVisible.value = false
    form.storageKey = ''
    form.sha256 = ''
    form.legacyPublicPath = ''
    await loadAssets()
  }
  finally {
    saving.value = false
  }
}

onMounted(async () => {
  const res = await getSitePageApi({ pageNo: 1, pageSize: 100 })
  sites.value = res.list
  await loadAssets()
})
</script>

<style scoped>
.n1-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.n1-toolbar__left {
  display: flex;
  gap: 8px;
  align-items: center;
}
</style>
