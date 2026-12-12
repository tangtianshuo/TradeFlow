<!--
  作者: Void
  创建: 2026-12-11

  描述: 发起 AI 文案草稿生成（或直接创建纯人工草稿）弹窗：锁定站点、产品、SKU 版本快照与提示词上下文
-->
<template>
  <el-dialog
    v-model="visible"
    title="发起文案草稿生成"
    width="620px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="115px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="目标站点" prop="siteId">
            <el-select v-model="form.siteId" placeholder="选择站点" style="width: 100%">
              <el-option
                v-for="site in sites"
                :key="site.id"
                :label="`${site.name} (${site.code})`"
                :value="site.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="目标语种" prop="locale">
            <el-select v-model="form.locale" style="width: 100%">
              <el-option label="English (en)" value="en" />
              <el-option label="简体中文 (zh-CN)" value="zh-CN" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="草稿类型" prop="draftType">
            <el-select v-model="form.draftType" style="width: 100%">
              <el-option
                v-for="item in GROWTH_AI_DRAFT_TYPE_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="创作方式">
            <el-switch
              v-model="form.manualFallback"
              active-text="纯人工撰写"
              inactive-text="AI 生成"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="关联产品">
            <el-select
              v-model="form.productId"
              clearable
              filterable
              placeholder="可选：选择 PIM 产品"
              style="width: 100%"
              @change="handleProductChange"
            >
              <el-option
                v-for="prod in products"
                :key="prod.id"
                :label="`${prod.spuCode} - ${formatI18nText(prod.nameI18n)}`"
                :value="prod.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="依据 SKU 版本">
            <el-select
              v-model="form.skuVersionId"
              clearable
              placeholder="可选：锁定 SKU 快照"
              style="width: 100%"
            >
              <el-option
                v-for="sku in currentSkus"
                :key="sku.id"
                :label="`${sku.skuCode} (v${sku.currentVersionNo})`"
                :value="sku.currentVersionId || sku.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <template v-if="!form.manualFallback">
        <el-form-item label="AI 模型配置">
          <el-select
            v-model="form.providerId"
            clearable
            placeholder="留空则使用默认启用模型"
            style="width: 100%"
          >
            <el-option
              v-for="p in providers"
              :key="p.id"
              :label="`${p.name} (${p.modelName})`"
              :value="p.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="核心关键词">
          <el-input v-model="form.keywords" placeholder="如 high precision CNC lathe, ISO9001" />
        </el-form-item>
        <el-form-item label="卖点与语气说明">
          <el-input
            v-model="form.sellingPoints"
            type="textarea"
            :rows="3"
            placeholder="补充目标买家痛点、认证要求或语气要求"
          />
        </el-form-item>
      </template>

      <template v-else>
        <el-form-item label="人工标题">
          <el-input v-model="form.manualTitle" placeholder="直接撰写草稿标题" />
        </el-form-item>
        <el-form-item label="人工正文">
          <el-input
            v-model="form.manualBody"
            type="textarea"
            :rows="4"
            placeholder="直接撰写草稿正文（不依赖海外模型 API）"
          />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        {{ form.manualFallback ? '创建人工草稿' : '入队 AI 生成' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { GrowthAiDraftType, GrowthAiProviderVO } from '@/api/growth/ai-draft'
import {
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_DRAFT_TYPE_OPTIONS,
  generateAiDraftApi,
} from '@/api/growth/ai-draft'
import { formatI18nText } from '@/api/pim/category'
import type { PimProductVO, PimSkuVO } from '@/api/pim/product'
import { getProductDetailApi, getProductPageApi } from '@/api/pim/product'

defineProps<{
  sites: CmsSiteVO[]
  providers: GrowthAiProviderVO[]
}>()

const emit = defineEmits<{ generated: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const products = ref<PimProductVO[]>([])
const currentSkus = ref<PimSkuVO[]>([])

const form = reactive({
  siteId: '',
  locale: 'en',
  draftType: GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL as GrowthAiDraftType,
  manualFallback: false,
  productId: undefined as string | undefined,
  skuVersionId: undefined as string | undefined,
  providerId: undefined as string | undefined,
  keywords: '',
  sellingPoints: '',
  manualTitle: '',
  manualBody: '',
})

const rules: FormRules = {
  siteId: [{ required: true, message: '请选择目标站点', trigger: 'change' }],
  locale: [{ required: true, message: '请选择目标语种', trigger: 'change' }],
}

async function open(defaultSiteId?: string): Promise<void> {
  form.siteId = defaultSiteId ?? ''
  visible.value = true
  try {
    const page = await getProductPageApi({ pageNo: 1, pageSize: 50 })
    products.value = page.list
  }
  catch {
    products.value = []
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.productId = undefined
  form.skuVersionId = undefined
  form.providerId = undefined
  form.manualFallback = false
  form.keywords = ''
  form.sellingPoints = ''
  form.manualTitle = ''
  form.manualBody = ''
  currentSkus.value = []
}

async function handleProductChange(productId?: string): Promise<void> {
  form.skuVersionId = undefined
  currentSkus.value = []
  if (!productId) {
    return
  }
  try {
    const detail = await getProductDetailApi(productId)
    currentSkus.value = detail.skus ?? []
  }
  catch {
    currentSkus.value = []
  }
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    await generateAiDraftApi({
      siteId: form.siteId,
      productId: form.productId || null,
      skuVersionId: form.skuVersionId || null,
      providerId: form.providerId || null,
      locale: form.locale,
      draftType: form.draftType,
      manualFallback: form.manualFallback,
      promptInputs: form.manualFallback
        ? {}
        : {
          keywords: form.keywords.trim(),
          sellingPoints: form.sellingPoints.trim(),
        },
      finalContent: form.manualFallback
        ? {
          title: form.manualTitle.trim(),
          body: form.manualBody.trim(),
        }
        : undefined,
    })
    ElMessage.success(form.manualFallback ? '纯人工草稿已创建' : 'AI 草稿生成任务已入队')
    visible.value = false
    emit('generated')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
