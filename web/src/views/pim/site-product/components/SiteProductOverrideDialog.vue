<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点商品双语内容、SKU 白名单排序、单品 FAQ 与 SEO 覆写弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    :title="`站点商品配置与覆写 — ${record?.spuCode ?? ''}`"
    width="820px"
    top="5vh"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      label-width="115px"
    >
      <el-tabs v-model="activeMainTab">
        <!-- Tab 1: 上架、分类、SKU 白名单排序与文案覆写 -->
        <el-tab-pane label="1. 上架白名单与文案覆写" name="override">
          <el-row :gutter="16">
            <el-col :span="10">
              <el-form-item label="站内 URL Slug">
                <el-input v-model="form.siteSlug" placeholder="如 fire-backpack-18l" maxlength="120" />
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

          <el-row :gutter="16">
            <el-col :span="14">
              <el-form-item label="单品 WhatsApp">
                <el-input
                  v-model="form.whatsappOverride"
                  placeholder="可选：留空继承站点默认 WhatsApp"
                  maxlength="32"
                />
              </el-form-item>
            </el-col>
            <el-col :span="10">
              <el-form-item label="号码地区码">
                <el-input
                  v-model="form.whatsappOverrideRegion"
                  placeholder="如 CN / US（可选）"
                  maxlength="16"
                />
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="关联站点分类">
            <el-select
              v-model="form.categoryIds"
              multiple
              filterable
              placeholder="必选：绑定本站启用中的站点分类（未绑分类的商品不在前台目录展示）"
              style="width: 100%"
            >
              <el-option
                v-for="cat in siteCategories"
                :key="cat.id"
                :label="`${cat.nameI18n?.['zh-CN'] || cat.nameI18n?.en || cat.slug} / ${cat.nameI18n?.en || cat.slug} (${cat.slug})`"
                :value="cat.id"
              />
            </el-select>
          </el-form-item>

          <el-form-item label="展示 SKU 白名单">
            <div class="sku-whitelist-box">
              <el-select
                v-model="form.enabledSkuIds"
                multiple
                filterable
                placeholder="勾选允许在本站展示的 SKU"
                style="width: 100%"
              >
                <el-option
                  v-for="sku in productSkus"
                  :key="sku.id"
                  :label="formatSkuOptionLabel(sku)"
                  :value="sku.id"
                />
              </el-select>
              <div v-if="form.enabledSkuIds.length > 1" class="sku-order-list">
                <div class="sku-order-tip">
                  前台详情页下拉框展示顺序（#1 为默认选中 SKU）：
                </div>
                <div
                  v-for="(skuId, idx) in form.enabledSkuIds"
                  :key="skuId"
                  class="sku-order-row"
                >
                  <span class="sku-order-label">
                    <strong>#{{ idx + 1 }}</strong> {{ skuLabelById(skuId) }}
                  </span>
                  <div class="sku-order-actions">
                    <el-button
                      link
                      size="small"
                      :disabled="idx === 0"
                      @click="moveItem(form.enabledSkuIds, idx, -1)"
                    >
                      上移
                    </el-button>
                    <el-button
                      link
                      size="small"
                      :disabled="idx === form.enabledSkuIds.length - 1"
                      @click="moveItem(form.enabledSkuIds, idx, 1)"
                    >
                      下移
                    </el-button>
                  </div>
                </div>
              </div>
            </div>
          </el-form-item>

          <el-tabs v-model="activeLocaleTab" type="border-card">
            <el-tab-pane label="英文覆写 (en)" name="en">
              <el-form-item label="覆写标题">
                <el-input v-model="form.titleEn" placeholder="留空则自动继承产品主档英文名称" />
              </el-form-item>
              <el-form-item label="覆写卖点">
                <el-input
                  v-model="form.summaryEn"
                  type="textarea"
                  :rows="2"
                  placeholder="留空则自动继承产品主档英文卖点摘要"
                />
              </el-form-item>
              <el-form-item label="覆写详情">
                <el-input
                  v-model="form.descriptionEn"
                  type="textarea"
                  :rows="3"
                  placeholder="留空则自动继承产品主档英文详情正文"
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
                <el-input v-model="form.titleZh" placeholder="留空则自动继承产品主档中文名称" />
              </el-form-item>
              <el-form-item label="覆写卖点">
                <el-input
                  v-model="form.summaryZh"
                  type="textarea"
                  :rows="2"
                  placeholder="留空则自动继承产品主档中文卖点摘要"
                />
              </el-form-item>
              <el-form-item label="覆写详情">
                <el-input
                  v-model="form.descriptionZh"
                  type="textarea"
                  :rows="3"
                  placeholder="留空则自动继承产品主档中文详情正文"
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
        </el-tab-pane>

        <!-- Tab 2: 单品常见问题 FAQ -->
        <el-tab-pane :label="`2. 单品 FAQ 问答 (${validFaqCount})`" name="faq">
          <el-alert
            type="info"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
            title="详情页单品 FAQ（同时输出 FAQPage 结构化数据辅助 SEO）"
            description="为该商品配置采购常见问答（如定制起订量、认证标准、交期、配件兼容性等），将在商品详情页底部渲染并自动注入 JSON-LD。"
          />
          <div style="margin-bottom: 12px">
            <el-button type="primary" plain @click="addFaqRow">
              + 新增 FAQ 问答
            </el-button>
          </div>

          <div v-if="form.faqs.length === 0" class="faq-empty-box">
            暂无单品 FAQ，点击「+ 新增 FAQ 问答」添加
          </div>

          <div v-else class="faq-list">
            <div
              v-for="(faq, idx) in form.faqs"
              :key="idx"
              class="faq-card"
            >
              <div class="faq-card__header">
                <span class="faq-card__title">问答 #{{ idx + 1 }}</span>
                <div>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === 0"
                    @click="moveItem(form.faqs, idx, -1)"
                  >
                    上移
                  </el-button>
                  <el-button
                    link
                    size="small"
                    :disabled="idx === form.faqs.length - 1"
                    @click="moveItem(form.faqs, idx, 1)"
                  >
                    下移
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="form.faqs.splice(idx, 1)"
                  >
                    删除
                  </el-button>
                </div>
              </div>
              <el-row :gutter="12">
                <el-col :span="12">
                  <el-input
                    v-model="faq.questionEn"
                    placeholder="英文问题 (Question in English)"
                    style="margin-bottom: 8px"
                  />
                  <el-input
                    v-model="faq.answerEn"
                    type="textarea"
                    :rows="2"
                    placeholder="英文回答 (Answer in English)"
                  />
                </el-col>
                <el-col :span="12">
                  <el-input
                    v-model="faq.questionZh"
                    placeholder="中文问题"
                    style="margin-bottom: 8px"
                  />
                  <el-input
                    v-model="faq.answerZh"
                    type="textarea"
                    :rows="2"
                    placeholder="中文回答"
                  />
                </el-col>
              </el-row>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存配置与覆写
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteCategoryVO } from '@/api/cms/category'
import {
  bindSiteProductCategoriesApi,
  listSiteCategoriesApi,
  listSiteProductCategoryIdsApi,
} from '@/api/cms/category'
import type { PimSkuVO } from '@/api/pim/product'
import { formatSkuSpecsSummary, getSkuPageApi } from '@/api/pim/product'
import type {
  PimSiteProductSeoMap,
  PimSiteProductVO,
  SiteProductFaqItem,
} from '@/api/pim/site-product'
import { updateSiteProductApi } from '@/api/pim/site-product'

interface EditableFaqRow {
  questionEn: string
  questionZh: string
  answerEn: string
  answerZh: string
}

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const activeMainTab = ref('override')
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
  whatsappOverride: '',
  whatsappOverrideRegion: '',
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
  faqs: [] as EditableFaqRow[],
})

const validFaqCount = computed(
  () =>
    form.faqs.filter(
      f => f.questionEn.trim() || f.questionZh.trim() || f.answerEn.trim() || f.answerZh.trim(),
    ).length,
)

function formatSkuOptionLabel(sku: PimSkuVO): string {
  const specs = formatSkuSpecsSummary(sku.specs)
  if (specs !== '-') {
    return `${sku.skuCode} (${specs})`
  }
  return `${sku.skuCode} (${sku.nameI18n?.en || sku.nameI18n?.['zh-CN'] || '-'})`
}

function skuLabelById(id: string): string {
  const found = productSkus.value.find(s => s.id === id)
  return found ? formatSkuOptionLabel(found) : id
}

function addFaqRow(): void {
  form.faqs.push({
    questionEn: '',
    questionZh: '',
    answerEn: '',
    answerZh: '',
  })
}

function moveItem<T>(arr: T[], index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= arr.length)
    return
  const [moved] = arr.splice(index, 1)
  arr.splice(target, 0, moved)
}

async function open(row: PimSiteProductVO): Promise<void> {
  record.value = row
  activeMainTab.value = 'override'
  activeLocaleTab.value = 'en'
  form.siteSlug = row.siteSlug ?? ''
  form.sort = row.sort
  form.isPublished = row.isPublished
  form.publicLocales = row.publicLocales?.length ? [...row.publicLocales] : ['en']
  form.homePromoted = Boolean(row.homePromoted)
  form.whatsappOverride = row.whatsappOverride ?? ''
  form.whatsappOverrideRegion = row.whatsappOverrideRegion ?? ''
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
  form.faqs = (row.faqI18n ?? []).map(item => ({
    questionEn: item.question?.en ?? '',
    questionZh: item.question?.['zh-CN'] ?? '',
    answerEn: item.answer?.en ?? '',
    answerZh: item.answer?.['zh-CN'] ?? '',
  }))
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
  form.faqs = []
}

function buildOptionalI18n(enVal: string, zhVal: string): Record<string, string> | null {
  const out: Record<string, string> = {}
  if (enVal.trim())
    out.en = enVal.trim()
  if (zhVal.trim())
    out['zh-CN'] = zhVal.trim()
  return Object.keys(out).length > 0 ? out : null
}

function buildOptionalSeoI18n(): PimSiteProductSeoMap | null {
  const enTitle = form.seoTitleEn.trim()
  const enDesc = form.seoDescEn.trim()
  const enKw = form.seoKeywordsEn.trim()
  const zhTitle = form.seoTitleZh.trim()
  const zhDesc = form.seoDescZh.trim()
  const zhKw = form.seoKeywordsZh.trim()
  if (!enTitle && !enDesc && !enKw && !zhTitle && !zhDesc && !zhKw) {
    return null
  }
  const out: PimSiteProductSeoMap = {}
  if (enTitle || enDesc || enKw) {
    out.en = {
      title: enTitle,
      description: enDesc,
      keywords: enKw,
    }
  }
  if (zhTitle || zhDesc || zhKw) {
    out['zh-CN'] = {
      title: zhTitle,
      description: zhDesc,
      keywords: zhKw,
    }
  }
  return out
}

async function handleSubmit(): Promise<void> {
  if (!record.value) {
    return
  }
  submitting.value = true
  try {
    const faqI18n: SiteProductFaqItem[] = form.faqs
      .map(f => ({
        question: buildOptionalI18n(f.questionEn, f.questionZh),
        answer: buildOptionalI18n(f.answerEn, f.answerZh),
      }))
      .filter((f): f is SiteProductFaqItem => f.question !== null && f.answer !== null)

    await updateSiteProductApi(record.value.id, {
      siteSlug: form.siteSlug.trim() || null,
      sort: form.sort,
      isPublished: form.isPublished,
      publicLocales: form.publicLocales.length > 0 ? form.publicLocales : ['en'],
      homePromoted: form.homePromoted,
      whatsappOverride: form.whatsappOverride.trim() || null,
      whatsappOverrideRegion: form.whatsappOverrideRegion.trim().toUpperCase() || null,
      enabledSkuIds: form.enabledSkuIds,
      faqI18n,
      overrideTitleI18n: buildOptionalI18n(form.titleEn, form.titleZh),
      overrideSummaryI18n: buildOptionalI18n(form.summaryEn, form.summaryZh),
      overrideDescriptionI18n: buildOptionalI18n(form.descriptionEn, form.descriptionZh),
      overrideSeoI18n: buildOptionalSeoI18n(),
    })
    await bindSiteProductCategoriesApi({
      siteId: record.value.siteId,
      siteProductId: record.value.id,
      categoryIds: form.categoryIds,
    })
    ElMessage.success('站点商品覆写、SKU 顺序与 FAQ 已保存')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.sku-whitelist-box {
  width: 100%;
}

.sku-order-list {
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--n1-border);
  border-radius: 6px;
  background: var(--n1-table-header-bg);
}

.sku-order-tip {
  font-size: 12px;
  color: var(--n1-text-2);
  margin-bottom: 6px;
}

.sku-order-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 13px;
}

.sku-order-row + .sku-order-row {
  border-top: 1px dashed var(--n1-divider);
}

.sku-order-label {
  color: var(--n1-text-1);
}

.sku-order-actions {
  display: flex;
  gap: 4px;
}

.faq-empty-box {
  padding: 28px 16px;
  text-align: center;
  color: var(--n1-text-3);
  border: 1px dashed var(--n1-border);
  border-radius: 8px;
}

.faq-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.faq-card {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
}

.faq-card__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.faq-card__title {
  font-weight: 600;
  font-size: 13px;
  color: var(--n1-text-1);
}
</style>
