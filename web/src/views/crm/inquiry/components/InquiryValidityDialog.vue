<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）询盘有效性（有效 / 无效垃圾 / 重复）判定弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="询盘有效性判定"
    width="460px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="询盘编号">
        <el-input :model-value="currentInquiry?.inquiryNo || '-'" disabled />
      </el-form-item>
      <el-form-item label="有效性" prop="validityStatus">
        <el-select v-model="form.validityStatus" style="width: 100%">
          <el-option
            v-for="item in CRM_INQUIRY_VALIDITY_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="判定原因">
        <el-input
          v-model="form.invalidReason"
          type="textarea"
          :rows="3"
          placeholder="标记为无效垃圾或重复时建议填写具体原因"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmInquiryVO, CrmInquiryValidityStatus } from '@/api/crm/inquiry'
import {
  CRM_INQUIRY_VALIDITY_OPTIONS,
  CRM_INQUIRY_VALIDITY_STATUS,
  updateInquiryValidityApi,
} from '@/api/crm/inquiry'

defineOptions({ name: 'InquiryValidityDialog' })

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const currentInquiry = ref<CrmInquiryVO | null>(null)

const form = reactive<{
  validityStatus: CrmInquiryValidityStatus
  invalidReason: string
}>({
  validityStatus: CRM_INQUIRY_VALIDITY_STATUS.VALID,
  invalidReason: '',
})

const rules: FormRules = {
  validityStatus: [{ required: true, message: '请选择有效性状态', trigger: 'change' }],
}

function open(inquiry: CrmInquiryVO): void {
  currentInquiry.value = inquiry
  form.validityStatus = inquiry.validityStatus
  form.invalidReason = inquiry.invalidReason ?? ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentInquiry.value) {
    return
  }
  submitting.value = true
  try {
    await updateInquiryValidityApi(currentInquiry.value.id, {
      validityStatus: form.validityStatus,
      invalidReason: form.invalidReason.trim() || undefined,
    })
    ElMessage.success('已更新询盘有效性状态')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
