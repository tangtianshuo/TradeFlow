<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点商品双语内容与 SEO 覆写弹窗：支持站内 Slug、排序、上下架及双语标题/卖点/详情/SEO 覆写
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`站点商品覆写 — ${record?.spuCode ?? ''}`"
    width="720px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="10">
          <el-form-item label="站内 URL Slug">
            <el-input v-model="form.siteSlug" placeholder="如 cnc-lathe-x1" maxlength="120" />
          </el-form-item>
        </el-col>
        <el-col :span="7">
          <el-form-item label="站内排序">
            <el-input-number
              v-model="form.sort"
              :min="0"
              :step="1"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="7">
          <el-form-item label="站点上架">
            <el-switch v-model="form.isPublished" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="公开语种">
            <el-select v-model="form.publicLocales" multiple style="width: 100%">
              <el-option label="English (en)" value="en" />
              <el-option label="简体中文 (zh-CN)" value="zh-CN" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="首页主推">
            <el-switch v-model="form.homePromoted" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="展示 SKU 白名单">
        <el-select
          v-model="form.enabledSkuIds"
          multiple
          filterable
          placeholder="选择该站点允许展示的 SKU（按选择顺序展示）"
          style="width: 100%"
        >
          <el-option
            v-for="sku in productSkus"
            :key="sku.id"
            :label="`${sku.skuCode} (${sku.nameI18n?.en || sku.nameI18n?.['zh-CN'] || '-'})`"
            :value="sku.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="关联站点分类">
        <el-select
          v-model="form.categoryIds"
          multiple
          filterable
          placeholder="可选：绑定本站启用中的站点分类"
          style="width: 100%"
        >
          <el-option
            v-for="cat in siteCategories"
            :key="cat.id"
            :label="`${cat.nameI18n?.en || cat.nameI18n?.['zh-CN'] || cat.slug} (${cat.slug})`"
            :value="cat.id"
          />
        </el-select>
      </el-form-item>

      <el-tabs v-model="activeLocaleTab">
        <el-tab-pane label="英文覆写 (en)" name="en">
          <el-form-item label="覆写标题">
            <el-input v-model="form.titleEn" placeholder="留空则继承产品主档英文名" />
          </el-form-item>
          <el-form-item label="覆写卖点">
            <el-input
              v-model="form.summaryEn"
              type="textarea"
              :rows="2"
              placeholder="英文站点卖点摘要"
            />
          </el-form-item>
          <el-form-item label="覆写详情">
            <el-input
              v-model="form.descriptionEn"
              type="textarea"
              :rows="3"
              placeholder="英文站点详情正文"
            />
          </el-form-item>
          <el-form-item label="SEO Title">
            <el-input v-model="form.seoTitleEn" placeholder="Meta Title (en)" />
          </el-form-item>
          <el-form-item label="SEO Desc">
            <el-input
              v-model="form.seoDescEn"
              type="textarea"
              :rows="2"
              placeholder="Meta Description (en)"
            />
          </el-form-item>
          <el-form-item label="SEO Keywords">
            <el-input v-model="form.seoKeywordsEn" placeholder="逗号分隔关键词" />
          </el-form-item>
        </el-tab-pane>

        <el-tab-pane label="中文覆写 (zh-CN)" name="zh-CN">
          <el-form-item label="覆写标题">
            <el-input v-model="form.titleZh" placeholder="留空则继承产品主档中文名" />
          </el-form-item>
          <el-form-item label="覆写卖点">
            <el-input
              v-model="form.summaryZh"
              type="textarea"
              :rows="2"
              placeholder="中文站点卖点摘要"
            />
          </el-form-item>
          <el-form-item label="覆写详情">
            <el-input
              v-model="form.descriptionZh"
              type="textarea"
              :rows="3"
              placeholder="中文站点详情正文"
            />
          </el-form-item>
          <el-form-item label="SEO Title">
            <el-input v-model="form.seoTitleZh" placeholder="Meta Title (zh-CN)" />
          </el-form-item>
          <el-form-item label="SEO Desc">
            <el-input
              v-model="form.seoDescZh"
              type="textarea"
              :rows="2"
              placeholder="Meta Description (zh-CN)"
            />
          </el-form-item>
          <el-form-item label="SEO Keywords">
            <el-input v-model="form.seoKeywordsZh" placeholder="逗号分隔关键词" />
          </el-form-item>
        </el-tab-pane>
      </el-tabs>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存覆写
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteCategoryVO } from '@/api/cms/category'
import {
  bindSiteProductCategoriesApi,
  listSiteCategoriesApi,
  listSiteProductCategoryIdsApi,
} from '@/api/cms/category'
import type { PimSkuVO } from '@/api/pim/product'
import { getSkuPageApi } from '@/api/pim/product'
import type { PimSiteProductVO } from '@/api/pim/site-product'
import { updateSiteProductApi } from '@/api/pim/site-product'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const activeLocaleTab = ref('en')
const formRef = ref<FormInstance>()
const record = ref<PimSiteProductVO | null>(null)
const productSkus = ref<PimSkuVO[]>([])
const siteCategories = ref<CmsSiteCategoryVO[]>([])

const form = reactive({
  siteSlug: '',
  sort: 0,
  isPublished: false,
  publicLocales: ['en'] as string[],
  homePromoted: false,
  enabledSkuIds: [] as string[],
  categoryIds: [] as string[],
  titleEn: '',
  titleZh: '',
  summaryEn: '',
  summaryZh: '',
  descriptionEn: '',
  descriptionZh: '',
  seoTitleEn: '',
  seoDescEn: '',
  seoKeywordsEn: '',
  seoTitleZh: '',
  seoDescZh: '',
  seoKeywordsZh: '',
})

async function open(row: PimSiteProductVO): Promise<void> {
  record.value = row
  activeLocaleTab.value = 'en'
  form.siteSlug = row.siteSlug ?? ''
  form.sort = row.sort
  form.isPublished = row.isPublished
  form.publicLocales = row.publicLocales?.length ? [...row.publicLocales] : ['en']
  form.homePromoted = Boolean(row.homePromoted)
  form.enabledSkuIds = row.enabledSkuIds ? [...row.enabledSkuIds] : []
  form.categoryIds = []
  form.titleEn = row.overrideTitleI18n?.en ?? ''
  form.titleZh = row.overrideTitleI18n?.['zh-CN'] ?? ''
  form.summaryEn = row.overrideSummaryI18n?.en ?? ''
  form.summaryZh = row.overrideSummaryI18n?.['zh-CN'] ?? ''
  form.descriptionEn = row.overrideDescriptionI18n?.en ?? ''
  form.descriptionZh = row.overrideDescriptionI18n?.['zh-CN'] ?? ''
  form.seoTitleEn = row.overrideSeoI18n?.en?.title ?? ''
  form.seoDescEn = row.overrideSeoI18n?.en?.description ?? ''
  form.seoKeywordsEn = row.overrideSeoI18n?.en?.keywords ?? ''
  form.seoTitleZh = row.overrideSeoI18n?.['zh-CN']?.title ?? ''
  form.seoDescZh = row.overrideSeoI18n?.['zh-CN']?.description ?? ''
  form.seoKeywordsZh = row.overrideSeoI18n?.['zh-CN']?.keywords ?? ''
  visible.value = true

  const [skuPage, cats, boundCategoryIds] = await Promise.all([
    getSkuPageApi({ productId: row.productId, pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    listSiteCategoriesApi(row.siteId).catch(() => []),
    listSiteProductCategoryIdsApi(row.siteId, row.id).catch(() => []),
  ])
  productSkus.value = skuPage.list
  siteCategories.value = cats.filter(c => c.isEnabled)
  form.categoryIds = boundCategoryIds
}

function resetForm(): void {
  record.value = null
  formRef.value?.resetFields()
}

async function handleSubmit(): Promise<void> {
  if (!record.value) {
    return
  }
  submitting.value = true
  try {
    await updateSiteProductApi(record.value.id, {
      siteSlug: form.siteSlug.trim() || null,
      sort: form.sort,
      isPublished: form.isPublished,
      publicLocales: form.publicLocales.length > 0 ? form.publicLocales : ['en'],
      homePromoted: form.homePromoted,
      enabledSkuIds: form.enabledSkuIds,
      overrideTitleI18n: {
        en: form.titleEn.trim(),
        'zh-CN': form.titleZh.trim(),
      },
      overrideSummaryI18n: {
        en: form.summaryEn.trim(),
        'zh-CN': form.summaryZh.trim(),
      },
      overrideDescriptionI18n: {
        en: form.descriptionEn.trim(),
        'zh-CN': form.descriptionZh.trim(),
      },
      overrideSeoI18n: {
        en: {
          title: form.seoTitleEn.trim(),
          description: form.seoDescEn.trim(),
          keywords: form.seoKeywordsEn.trim(),
        },
        'zh-CN': {
          title: form.seoTitleZh.trim(),
          description: form.seoDescZh.trim(),
          keywords: form.seoKeywordsZh.trim(),
        },
      },
    })
    await bindSiteProductCategoriesApi({
      siteId: record.value.siteId,
      siteProductId: record.value.id,
      categoryIds: form.categoryIds,
    })
    ElMessage.success('站点商品覆写与白名单已保存')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
