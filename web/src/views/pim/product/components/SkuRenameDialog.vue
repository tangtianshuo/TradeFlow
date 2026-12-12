<!--
  作者: Void
  创建: 2026-12-11

  描述: SKU 改码弹窗：变更 sku_code 并自动将旧编码留存为历史别名（pim_sku_code_alias）
-->
<template>
  <el-dialog
    v-model="visible"
    title="SKU 改码（历史别名自动留存）"
    width="480px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      class="rename-tip"
      title="改码契约说明"
      description="旧 SKU 编码将自动写入历史别名表（pim_sku_code_alias）并生成新版本快照，保障老报价/历史表格仍可通过旧编码反查当前 SKU。"
    />
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
    >
      <el-form-item label="当前编码">
        <el-input :model-value="currentSkuCode" disabled />
      </el-form-item>
      <el-form-item label="新 SKU 编码" prop="newSkuCode">
        <el-input v-model="form.newSkuCode" placeholder="输入新的唯一 SKU 编码" maxlength="64" />
      </el-form-item>
      <el-form-item label="改码原因" prop="reason">
        <el-input
          v-model="form.reason"
          type="textarea"
          :rows="2"
          placeholder="如：统一编码规范 / 供应商切换"
          maxlength="255"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认改码
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { PimSkuVO } from '@/api/pim/product'
import { renameSkuCodeApi } from '@/api/pim/product'

const emit = defineEmits<{ renamed: [] }>()

const visible = ref(false)
const submitting = ref(false)
const skuId = ref('')
const currentSkuCode = ref('')
const formRef = ref<FormInstance>()

const form = reactive({
  newSkuCode: '',
  reason: '',
})

const rules: FormRules = {
  newSkuCode: [
    { required: true, message: '请输入新 SKU 编码', trigger: 'blur' },
    {
      validator: (_rule, value: string, callback) => {
        if (value?.trim() === currentSkuCode.value) {
          callback(new Error('新编码不能与当前编码相同'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

function open(sku: PimSkuVO): void {
  skuId.value = sku.id
  currentSkuCode.value = sku.skuCode
  form.newSkuCode = ''
  form.reason = ''
  visible.value = true
}

function resetForm(): void {
  formRef.value?.resetFields()
  skuId.value = ''
  currentSkuCode.value = ''
  form.newSkuCode = ''
  form.reason = ''
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    await renameSkuCodeApi(skuId.value, {
      newSkuCode: form.newSkuCode.trim(),
      reason: form.reason.trim() || undefined,
    })
    ElMessage.success('SKU 改码成功，旧编码已沉淀为历史别名')
    visible.value = false
    emit('renamed')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.rename-tip {
  margin-bottom: 14px;
}
</style>
