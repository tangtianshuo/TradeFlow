<!--
  作者: Void
  创建: 2026-12-25

  描述: 站群管理-站点独立分类树管理页（按站隔离分类 slug、父子层级、SEO、双语选购指南与型号对比参数矩阵）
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
          v-hasPermi="'cms:category:manage'"
          type="primary"
          :disabled="!selectedSiteId"
          @click="openDialog()"
        >
          新增站点分类
        </el-button>
      </div>

      <el-table v-loading="loading" :data="categories" border style="width: 100%; margin-top: 16px">
        <el-table-column prop="slug" label="URL Slug" min-width="150" />
        <el-table-column label="英文名称" min-width="150">
          <template #default="{ row }">
            {{ row.nameI18n?.en || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="中文名称" min-width="135">
          <template #default="{ row }">
            {{ row.nameI18n?.['zh-CN'] || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="上级分类" min-width="130">
          <template #default="{ row }">
            {{ parentNameOf(row.parentId) }}
          </template>
        </el-table-column>
        <el-table-column label="横向对比参数" min-width="140">
          <template #default="{ row }">
            <el-tag v-if="countCompareParams(row) > 0" size="small" type="info">
              {{ countCompareParams(row) }} 项对比规格
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column prop="sort" label="排序" width="75" />
        <el-table-column label="状态" width="85">
          <template #default="{ row }">
            <el-tag :type="row.isEnabled ? 'success' : 'info'">
              {{ row.isEnabled ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button
              v-hasPermi="'cms:category:manage'"
              link
              type="primary"
              @click="openDialog(row)"
            >
              编辑
            </el-button>
            <el-button
              v-hasPermi="'cms:category:manage'"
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
      :title="form.id ? `编辑站点分类 — ${form.slug}` : '新增站点分类'"
      width="740px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="115px">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="分类 Slug" required>
              <el-input v-model="form.slug" placeholder="如 tumblers / wildland-gear" maxlength="120" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="上级分类">
              <el-select v-model="form.parentId" clearable placeholder="顶级分类" style="width: 100%">
                <el-option
                  v-for="cat in categories.filter(c => c.id !== form.id && !c.parentId)"
                  :key="cat.id"
                  :label="`${cat.nameI18n?.['zh-CN'] || cat.nameI18n?.en || cat.slug} (${cat.slug})`"
                  :value="cat.id"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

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

        <el-tabs v-model="activeLocaleTab" type="border-card">
          <el-tab-pane label="英文内容与对比参数 (en)" name="en">
            <el-form-item label="英文名称" required>
              <el-input v-model="form.nameEn" placeholder="如 Tumblers / Wildland Gear" />
            </el-form-item>
            <el-form-item label="英文分类描述">
              <el-input v-model="form.descEn" type="textarea" :rows="2" placeholder="分类页首屏导语 (en)" />
            </el-form-item>
            <el-form-item label="英文选购指南">
              <el-input
                v-model="form.guideEn"
                type="textarea"
                :rows="3"
                placeholder="分类页底部 Buying Guide 正文（空行分段）"
              />
            </el-form-item>
            <el-form-item label="英文对比参数">
              <el-input
                v-model="form.compareEn"
                type="textarea"
                :rows="4"
                placeholder="每行填写一个与 SPU 技术参数表一致的英文参数名（最多 8 项，如 Capacity、Weight、Hose Length）；该分类下 ≥2 款产品含有该参数时将自动生成横向对比表"
              />
            </el-form-item>
          </el-tab-pane>

          <el-tab-pane label="中文内容与对比参数 (zh-CN)" name="zh-CN">
            <el-form-item label="中文名称">
              <el-input v-model="form.nameZh" placeholder="如 保温杯 / 森林消防装备" />
            </el-form-item>
            <el-form-item label="中文分类描述">
              <el-input v-model="form.descZh" type="textarea" :rows="2" placeholder="分类页首屏导语 (zh-CN)" />
            </el-form-item>
            <el-form-item label="中文选购指南">
              <el-input
                v-model="form.guideZh"
                type="textarea"
                :rows="3"
                placeholder="分类页底部选购指南正文（空行分段）"
              />
            </el-form-item>
            <el-form-item label="中文对比参数">
              <el-input
                v-model="form.compareZh"
                type="textarea"
                :rows="4"
                placeholder="每行填写一个与 SPU 技术参数表一致的中文参数名（最多 8 项，如 容量、净重、软管长度）"
              />
            </el-form-item>
          </el-tab-pane>
        </el-tabs>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">
          保存站点分类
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
const activeLocaleTab = ref('en')
const saving = ref(false)

const preservedSeoI18n = ref<Record<string, unknown>>({})
const preservedImageAssetId = ref<string | null>(null)

const form = reactive({
  id: '' as string,
  parentId: null as string | null,
  slug: '',
  nameEn: '',
  nameZh: '',
  descEn: '',
  descZh: '',
  guideEn: '',
  guideZh: '',
  compareEn: '',
  compareZh: '',
  sort: 0,
  isEnabled: true,
})

function parentNameOf(parentId: string | null): string {
  if (!parentId)
    return '顶级'
  const parent = categories.value.find(c => c.id === parentId)
  return parent ? (parent.nameI18n?.['zh-CN'] || parent.nameI18n?.en || parent.slug) : parentId
}

function countCompareParams(row: CmsSiteCategoryVO): number {
  const raw = row.comparisonParametersI18n?.en || row.comparisonParametersI18n?.['zh-CN'] || ''
  return raw
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean).length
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
  activeLocaleTab.value = 'en'
  form.id = row?.id ?? ''
  form.parentId = row?.parentId ?? null
  form.slug = row?.slug ?? ''
  form.nameEn = row?.nameI18n?.en ?? ''
  form.nameZh = row?.nameI18n?.['zh-CN'] ?? ''
  form.descEn = row?.descriptionI18n?.en ?? ''
  form.descZh = row?.descriptionI18n?.['zh-CN'] ?? ''
  form.guideEn = row?.buyingGuideI18n?.en ?? ''
  form.guideZh = row?.buyingGuideI18n?.['zh-CN'] ?? ''
  form.compareEn = row?.comparisonParametersI18n?.en ?? ''
  form.compareZh = row?.comparisonParametersI18n?.['zh-CN'] ?? ''
  form.sort = row?.sort ?? 0
  form.isEnabled = row?.isEnabled ?? true
  preservedSeoI18n.value = row?.seoI18n ? { ...row.seoI18n } : {}
  preservedImageAssetId.value = row?.imageAssetId ?? null
  dialogVisible.value = true
}

function buildI18nPair(enText: string, zhText: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (enText.trim())
    out.en = enText.trim()
  if (zhText.trim())
    out['zh-CN'] = zhText.trim()
  return out
}

async function handleSave(): Promise<void> {
  if (!form.slug.trim() || !form.nameEn.trim()) {
    ElMessage.warning('请填写分类 Slug 与英文名称')
    activeLocaleTab.value = 'en'
    return
  }
  saving.value = true
  try {
    const payload = {
      parentId: form.parentId,
      slug: form.slug.trim(),
      nameI18n: buildI18nPair(form.nameEn, form.nameZh),
      descriptionI18n: buildI18nPair(form.descEn, form.descZh),
      buyingGuideI18n: buildI18nPair(form.guideEn, form.guideZh),
      comparisonParametersI18n: buildI18nPair(form.compareEn, form.compareZh),
      imageAssetId: preservedImageAssetId.value,
      seoI18n: preservedSeoI18n.value,
      sort: form.sort,
      isEnabled: form.isEnabled,
    }
    if (form.id) {
      await updateSiteCategoryApi(form.id, payload)
      ElMessage.success('站点分类与对比规格已更新')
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
