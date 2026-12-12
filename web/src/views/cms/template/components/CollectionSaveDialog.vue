<!--
  作者: Void
  创建: 2026-12-11

  描述: 产品集合新增 / 编辑弹窗：支持静态选品 ID 列表与规则筛选 JSON 条件配置
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑产品集合 — ${form.code}` : '新增产品集合'"
    width="580px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="110px"
    >
      <el-form-item label="集合编码" prop="code">
        <el-input
          v-model="form.code"
          placeholder="如 col-cnc-featured"
          maxlength="64"
          :disabled="!!form.id"
        />
      </el-form-item>
      <el-form-item label="集合名称" prop="name">
        <el-input v-model="form.name" placeholder="如 热销数控系列" maxlength="100" />
      </el-form-item>
      <el-form-item label="选品模式" prop="selectionMode">
        <el-radio-group v-model="form.selectionMode">
          <el-radio :value="CMS_COLLECTION_MODE.STATIC">
            静态选品
          </el-radio>
          <el-radio :value="CMS_COLLECTION_MODE.RULE">
            规则筛选
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="form.selectionMode === CMS_COLLECTION_MODE.STATIC" label="产品 ID 列表">
        <el-input
          v-model="form.productIdsText"
          type="textarea"
          :rows="4"
          placeholder="每行一个产品 UUID"
        />
      </el-form-item>
      <el-form-item v-else label="筛选规则 JSON">
        <el-input
          v-model="form.filterRuleText"
          type="textarea"
          :rows="4"
          placeholder="{&quot;categoryCode&quot;:&quot;cnc-machines&quot;,&quot;brandName&quot;:&quot;Apex&quot;}"
        />
      </el-form-item>
      <el-form-item label="状态">
        <el-radio-group v-model="form.status">
          <el-radio :value="1">
            启用
          </el-radio>
          <el-radio :value="0">
            停用
          </el-radio>
        </el-radio-group>
      </el-form-item>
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
import { reactive, ref } from 'vue'

import type { CmsCollectionMode, CmsCollectionVO } from '@/api/cms/template'
import {
  CMS_COLLECTION_MODE,
  createCollectionApi,
  updateCollectionApi,
} from '@/api/cms/template'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  code: '',
  name: '',
  selectionMode: CMS_COLLECTION_MODE.STATIC as CmsCollectionMode,
  productIdsText: '',
  filterRuleText: '{}',
  status: 1,
})

const rules: FormRules = {
  code: [{ required: true, message: '请输入集合编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入集合名称', trigger: 'blur' }],
}

function open(collection?: CmsCollectionVO): void {
  visible.value = true
  if (collection) {
    form.id = collection.id
    form.code = collection.code
    form.name = collection.name
    form.selectionMode = collection.selectionMode
    form.productIdsText = (collection.productIds ?? []).join('\n')
    form.filterRuleText = JSON.stringify(collection.filterRule ?? {}, null, 2)
    form.status = collection.status
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.code = ''
  form.name = ''
  form.selectionMode = CMS_COLLECTION_MODE.STATIC
  form.productIdsText = ''
  form.filterRuleText = '{}'
  form.status = 1
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  let filterRule: Record<string, unknown> = {}
  if (form.selectionMode === CMS_COLLECTION_MODE.RULE) {
    try {
      filterRule = form.filterRuleText.trim()
        ? (JSON.parse(form.filterRuleText) as Record<string, unknown>)
        : {}
    }
    catch {
      ElMessage.error('筛选规则 JSON 格式不合法')
      return
    }
  }
  const productIds = form.productIdsText
    .split('\n')
    .map(item => item.trim())
    .filter(Boolean)

  submitting.value = true
  try {
    if (form.id) {
      await updateCollectionApi(form.id, {
        name: form.name.trim(),
        selectionMode: form.selectionMode,
        productIds,
        filterRule,
        status: form.status,
      })
      ElMessage.success('产品集合更新成功')
    }
    else {
      await createCollectionApi({
        code: form.code.trim(),
        name: form.name.trim(),
        selectionMode: form.selectionMode,
        productIds,
        filterRule,
        status: form.status,
      })
      ElMessage.success('产品集合创建成功')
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
