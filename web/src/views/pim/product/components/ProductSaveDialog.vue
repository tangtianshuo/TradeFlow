<!--
  作者: Void
  创建: 2026-12-11

  描述: 产品主档（SPU）新增 / 编辑弹窗：支持 SPU 编码、类目树、双语名称与卖点详情、品牌与状态
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? '编辑产品 (SPU)' : '新增产品 (SPU)'"
    width="680px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="SPU 编码" prop="spuCode">
            <el-input
              v-model="form.spuCode"
              placeholder="如 SPU-CNC-001"
              maxlength="64"
              :disabled="!!form.id"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="所属类目" prop="categoryId">
            <el-tree-select
              v-model="form.categoryId"
              :data="categoryTreeOptions"
              :props="{ label: 'label', value: 'id', children: 'children' }"
              check-strictly
              clearable
              placeholder="选择产品类目"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="品牌 / 系列" prop="brandName">
            <el-input v-model="form.brandName" placeholder="可选" maxlength="80" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="主档状态" prop="status">
            <el-select v-model="form.status" style="width: 100%">
              <el-option
                v-for="item in PIM_ITEM_STATUS_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="主图存储键" prop="coverImageKey">
        <el-input
          v-model="form.coverImageKey"
          placeholder="如 public/shared/pim/cover.jpg"
          maxlength="300"
        />
      </el-form-item>

      <el-tabs v-model="activeLocaleTab">
        <el-tab-pane label="英文主档 (en)" name="en">
          <el-form-item label="英文产品名" prop="nameEn">
            <el-input v-model="form.nameEn" placeholder="English Product Name" maxlength="160" />
          </el-form-item>
          <el-form-item label="英文卖点摘要">
            <el-input
              v-model="form.summaryEn"
              type="textarea"
              :rows="2"
              placeholder="Core highlights in English"
            />
          </el-form-item>
          <el-form-item label="英文详情描述">
            <el-input
              v-model="form.descriptionEn"
              type="textarea"
              :rows="4"
              placeholder="Detailed description in English"
            />
          </el-form-item>
        </el-tab-pane>
        <el-tab-pane label="中文主档 (zh-CN)" name="zh-CN">
          <el-form-item label="中文产品名" prop="nameZh">
            <el-input v-model="form.nameZh" placeholder="中文产品名称" maxlength="160" />
          </el-form-item>
          <el-form-item label="中文卖点摘要">
            <el-input
              v-model="form.summaryZh"
              type="textarea"
              :rows="2"
              placeholder="核心卖点摘要"
            />
          </el-form-item>
          <el-form-item label="中文详情描述">
            <el-input
              v-model="form.descriptionZh"
              type="textarea"
              :rows="4"
              placeholder="产品详情描述"
            />
          </el-form-item>
        </el-tab-pane>
      </el-tabs>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { PimCategoryVO } from '@/api/pim/category'
import { formatI18nText } from '@/api/pim/category'
import type { PimItemStatus, PimProductVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  PIM_ITEM_STATUS_OPTIONS,
  createProductApi,
  updateProductApi,
} from '@/api/pim/product'

const props = defineProps<{
  categories: PimCategoryVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const activeLocaleTab = ref('en')
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  spuCode: '',
  categoryId: null as string | null,
  brandName: '',
  coverImageKey: '',
  status: PIM_ITEM_STATUS.DRAFT as PimItemStatus,
  nameEn: '',
  nameZh: '',
  summaryEn: '',
  summaryZh: '',
  descriptionEn: '',
  descriptionZh: '',
})

const rules: FormRules = {
  spuCode: [{ required: true, message: '请输入 SPU 编码', trigger: 'blur' }],
  nameEn: [{ required: true, message: '请输入英文产品名', trigger: 'blur' }],
  nameZh: [{ required: true, message: '请输入中文产品名', trigger: 'blur' }],
}

interface TreeOption {
  id: string
  label: string
  children: TreeOption[]
}

const categoryTreeOptions = computed<TreeOption[]>(() => {
  const mapNodes = (nodes: PimCategoryVO[]): TreeOption[] =>
    nodes.map(node => ({
      id: node.id,
      label: `${formatI18nText(node.nameI18n)} (${node.code})`,
      children: node.children ? mapNodes(node.children) : [],
    }))
  return mapNodes(props.categories)
})

function open(product?: PimProductVO): void {
  visible.value = true
  activeLocaleTab.value = 'en'
  if (product) {
    form.id = product.id
    form.spuCode = product.spuCode
    form.categoryId = product.categoryId
    form.brandName = product.brandName ?? ''
    form.coverImageKey = product.coverImageKey ?? ''
    form.status = product.status
    form.nameEn = product.nameI18n?.en ?? ''
    form.nameZh = product.nameI18n?.['zh-CN'] ?? ''
    form.summaryEn = product.summaryI18n?.en ?? ''
    form.summaryZh = product.summaryI18n?.['zh-CN'] ?? ''
    form.descriptionEn = product.descriptionI18n?.en ?? ''
    form.descriptionZh = product.descriptionI18n?.['zh-CN'] ?? ''
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.spuCode = ''
  form.categoryId = null
  form.brandName = ''
  form.coverImageKey = ''
  form.status = PIM_ITEM_STATUS.DRAFT
  form.nameEn = ''
  form.nameZh = ''
  form.summaryEn = ''
  form.summaryZh = ''
  form.descriptionEn = ''
  form.descriptionZh = ''
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const payload = {
      categoryId: form.categoryId || null,
      brandName: form.brandName.trim() || undefined,
      coverImageKey: form.coverImageKey.trim() || undefined,
      status: form.status,
      nameI18n: {
        en: form.nameEn.trim(),
        'zh-CN': form.nameZh.trim(),
      },
      summaryI18n: {
        en: form.summaryEn.trim(),
        'zh-CN': form.summaryZh.trim(),
      },
      descriptionI18n: {
        en: form.descriptionEn.trim(),
        'zh-CN': form.descriptionZh.trim(),
      },
    }
    if (form.id) {
      await updateProductApi(form.id, payload)
      ElMessage.success('产品更新成功')
    }
    else {
      await createProductApi({
        spuCode: form.spuCode.trim(),
        ...payload,
      })
      ElMessage.success('产品创建成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
