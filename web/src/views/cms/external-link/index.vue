<!--
  作者: Void
  创建: 2026-12-25

  描述: 站群管理-站点商品外链管理页（承接 Alibaba 等受站点 trustedDomains 白名单校验的外站链接）
-->
<template>
  <div class="n1-page">
    <el-card shadow="never" class="n1-card">
      <div class="n1-toolbar">
        <div class="n1-toolbar__left">
          <el-select
            v-model="selectedSiteId"
            placeholder="选择站点"
            style="width: 240px"
            @change="loadLinks"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
          <el-button @click="loadLinks">
            刷新
          </el-button>
        </div>
        <el-button
          v-permission="'pim:external-link:manage'"
          type="primary"
          :disabled="!selectedSiteId"
          @click="dialogVisible = true"
        >
          新增商品外链
        </el-button>
      </div>

      <el-table v-loading="loading" :data="links" border style="width: 100%; margin-top: 16px">
        <el-table-column prop="platform" label="平台" width="120" />
        <el-table-column prop="kind" label="类型" width="100" />
        <el-table-column prop="url" label="外站地址" min-width="300" show-overflow-tooltip />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="row.enabled ? 'success' : 'info'">
              {{ row.enabled ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="{ row }">
            <el-button
              v-permission="'pim:external-link:manage'"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialogVisible" title="新增站点商品外链" width="560px" :close-on-click-modal="false">
      <el-form :model="form" label-width="100px">
        <el-form-item label="产品 ID" required>
          <el-input v-model="form.productId" placeholder="已上架本站的共享产品 UUID" />
        </el-form-item>
        <el-form-item label="平台名" required>
          <el-input v-model="form.platform" placeholder="如 alibaba" />
        </el-form-item>
        <el-form-item label="链接类型" required>
          <el-select v-model="form.kind" style="width: 100%">
            <el-option label="商品详情 (product)" value="product" />
            <el-option label="品牌店铺 (store)" value="store" />
          </el-select>
        </el-form-item>
        <el-form-item label="HTTPS 地址" required>
          <el-input v-model="form.url" placeholder="须命中站点配置的 trustedDomains 白名单" />
        </el-form-item>
        <el-form-item label="立即启用">
          <el-switch v-model="form.enabled" />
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
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteExternalLinkVO } from '@/api/cms/category'
import {
  createSiteExternalLinkApi,
  deleteSiteExternalLinkApi,
  listSiteExternalLinksApi,
} from '@/api/cms/category'
import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'

defineOptions({ name: 'CmsExternalLink' })

const sites = ref<CmsSiteVO[]>([])
const selectedSiteId = ref('')
const links = ref<CmsSiteExternalLinkVO[]>([])
const loading = ref(false)
const dialogVisible = ref(false)
const saving = ref(false)

const form = reactive({
  productId: '',
  platform: 'alibaba',
  kind: 'product' as 'product' | 'store',
  url: '',
  enabled: true,
})

async function loadLinks(): Promise<void> {
  if (!selectedSiteId.value)
    return
  loading.value = true
  try {
    links.value = await listSiteExternalLinksApi(selectedSiteId.value)
  }
  finally {
    loading.value = false
  }
}

async function handleCreate(): Promise<void> {
  if (!form.productId.trim() || !form.url.trim()) {
    ElMessage.warning('请填写产品 ID 与外站 HTTPS 地址')
    return
  }
  saving.value = true
  try {
    await createSiteExternalLinkApi({
      siteId: selectedSiteId.value,
      productId: form.productId.trim(),
      platform: form.platform.trim(),
      kind: form.kind,
      url: form.url.trim(),
      enabled: form.enabled,
    })
    ElMessage.success('外链已保存')
    dialogVisible.value = false
    form.productId = ''
    form.url = ''
    await loadLinks()
  }
  finally {
    saving.value = false
  }
}

async function handleDelete(row: CmsSiteExternalLinkVO): Promise<void> {
  await ElMessageBox.confirm(`确认删除外链「${row.url}」？`, '删除确认')
  await deleteSiteExternalLinkApi(row.id)
  ElMessage.success('已删除')
  await loadLinks()
}

onMounted(async () => {
  const res = await getSitePageApi({ pageNo: 1, pageSize: 100 })
  sites.value = res.list
  if (sites.value.length > 0) {
    selectedSiteId.value = sites.value[0].id
    await loadLinks()
  }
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
