<!--
  作者: Void
  创建: 2026-12-25

  描述: 站群管理-站点独立分类树管理页（按站隔离分类 slug、父子层级、SEO、双语选购指南与型号对比参数）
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
            @change="loadCategories"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="`${site.name} (${site.code})`"
              :value="site.id"
            />
          </el-select>
          <el-button @click="loadCategories">
            刷新
          </el-button>
        </div>
        <el-button
          v-permission="'cms:category:manage'"
          type="primary"
          :disabled="!selectedSiteId"
          @click="openDialog()"
        >
          新增站点分类
        </el-button>
      </div>

      <el-table v-loading="loading" :data="categories" border style="width: 100%; margin-top: 16px">
        <el-table-column prop="slug" label="URL Slug" min-width="160" />
        <el-table-column label="英文名称" min-width="160">
          <template #default="{ row }">
            {{ row.nameI18n?.en || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="中文名称" min-width="140">
          <template #default="{ row }">
            {{ row.nameI18n?.['zh-CN'] || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="上级分类" min-width="140">
          <template #default="{ row }">
            {{ parentNameOf(row.parentId) }}
          </template>
        </el-table-column>
        <el-table-column prop="sort" label="排序" width="80" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="row.isEnabled ? 'success' : 'info'">
              {{ row.isEnabled ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <el-button
              v-permission="'cms:category:manage'"
              link
              type="primary"
              @click="openDialog(row)"
            >
              编辑
            </el-button>
            <el-button
              v-permission="'cms:category:manage'"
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

    <el-dialog
      v-model="dialogVisible"
      :title="form.id ? '编辑站点分类' : '新增站点分类'"
      width="640px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="110px">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="分类 Slug" required>
              <el-input v-model="form.slug" placeholder="如 tumblers" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="上级分类">
              <el-select v-model="form.parentId" clearable placeholder="顶级分类" style="width: 100%">
                <el-option
                  v-for="cat in categories.filter(c => c.id !== form.id)"
                  :key="cat.id"
                  :label="`${cat.nameI18n?.en || cat.slug} (${cat.slug})`"
                  :value="cat.id"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="英文名称" required>
              <el-input v-model="form.nameEn" placeholder="Tumblers" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="中文名称">
              <el-input v-model="form.nameZh" placeholder="保温杯" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="英文描述">
          <el-input v-model="form.descEn" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="英文选购指南">
          <el-input v-model="form.guideEn" type="textarea" :rows="2" placeholder="空行分段" />
        </el-form-item>
        <el-form-item label="型号对比参数">
          <el-input v-model="form.compareEn" type="textarea" :rows="2" placeholder="每行一个参数名" />
        </el-form-item>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="排序权重">
              <el-input-number v-model="form.sort" :min="0" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="是否启用">
              <el-switch v-model="form.isEnabled" />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { CmsSiteCategoryVO } from '@/api/cms/category'
import {
  createSiteCategoryApi,
  deleteSiteCategoryApi,
  listSiteCategoriesApi,
  updateSiteCategoryApi,
} from '@/api/cms/category'
import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'

defineOptions({ name: 'CmsSiteCategory' })

const sites = ref<CmsSiteVO[]>([])
const selectedSiteId = ref('')
const categories = ref<CmsSiteCategoryVO[]>([])
const loading = ref(false)
const dialogVisible = ref(false)
const saving = ref(false)

const form = reactive({
  id: '' as string,
  parentId: null as string | null,
  slug: '',
  nameEn: '',
  nameZh: '',
  descEn: '',
  guideEn: '',
  compareEn: '',
  sort: 0,
  isEnabled: true,
})

function parentNameOf(parentId: string | null): string {
  if (!parentId)
    return '顶级'
  const parent = categories.value.find(c => c.id === parentId)
  return parent ? (parent.nameI18n?.en || parent.slug) : parentId
}

async function loadCategories(): Promise<void> {
  if (!selectedSiteId.value)
    return
  loading.value = true
  try {
    categories.value = await listSiteCategoriesApi(selectedSiteId.value)
  }
  finally {
    loading.value = false
  }
}

function openDialog(row?: CmsSiteCategoryVO): void {
  form.id = row?.id ?? ''
  form.parentId = row?.parentId ?? null
  form.slug = row?.slug ?? ''
  form.nameEn = row?.nameI18n?.en ?? ''
  form.nameZh = row?.nameI18n?.['zh-CN'] ?? ''
  form.descEn = row?.descriptionI18n?.en ?? ''
  form.guideEn = row?.buyingGuideI18n?.en ?? ''
  form.compareEn = row?.comparisonParametersI18n?.en ?? ''
  form.sort = row?.sort ?? 0
  form.isEnabled = row?.isEnabled ?? true
  dialogVisible.value = true
}

async function handleSave(): Promise<void> {
  if (!form.slug.trim() || !form.nameEn.trim()) {
    ElMessage.warning('请填写分类 Slug 与英文名称')
    return
  }
  saving.value = true
  try {
    const payload = {
      parentId: form.parentId,
      slug: form.slug.trim(),
      nameI18n: { en: form.nameEn.trim(), 'zh-CN': form.nameZh.trim() },
      descriptionI18n: { en: form.descEn.trim() },
      buyingGuideI18n: { en: form.guideEn.trim() },
      comparisonParametersI18n: { en: form.compareEn.trim() },
      sort: form.sort,
      isEnabled: form.isEnabled,
    }
    if (form.id) {
      await updateSiteCategoryApi(form.id, payload)
      ElMessage.success('站点分类已更新')
    }
    else {
      await createSiteCategoryApi({ ...payload, siteId: selectedSiteId.value })
      ElMessage.success('站点分类已创建')
    }
    dialogVisible.value = false
    await loadCategories()
  }
  finally {
    saving.value = false
  }
}

async function handleDelete(row: CmsSiteCategoryVO): Promise<void> {
  await ElMessageBox.confirm(`确认删除站点分类「${row.slug}」？若仍被子分类或商品引用将被拦截。`, '删除确认')
  await deleteSiteCategoryApi(row.id)
  ElMessage.success('已删除')
  await loadCategories()
}

onMounted(async () => {
  const res = await getSitePageApi({ pageNo: 1, pageSize: 100 })
  sites.value = res.list
  if (sites.value.length > 0) {
    selectedSiteId.value = sites.value[0].id
    await loadCategories()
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
