<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）主管改派询盘与同步迁移未关闭待办弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="改派询盘负责人"
    width="460px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="询盘编号">
        <el-input :model-value="currentInquiry?.inquiryNo || '-'" disabled />
      </el-form-item>
      <el-form-item label="新负责人" prop="ownerId">
        <el-select v-model="form.ownerId" filterable placeholder="请选择接手销售" style="width: 100%">
          <el-option
            v-for="user in users"
            :key="user.id"
            :label="`${user.nickname} (${user.username})`"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="改派原因">
        <el-input
          v-model="form.reason"
          type="textarea"
          :rows="3"
          placeholder="改派后将同步转移商机与未关闭待办，并立即收回原负责人访问权"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认改派
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmInquiryVO } from '@/api/crm/inquiry'
import { reassignInquiryApi } from '@/api/crm/inquiry'
import type { UserVO } from '@/api/system/user'

defineOptions({ name: 'InquiryReassignDialog' })

defineProps<{
  users: UserVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const currentInquiry = ref<CrmInquiryVO | null>(null)

const form = reactive({
  ownerId: '',
  reason: '',
})

const rules: FormRules = {
  ownerId: [{ required: true, message: '请选择新负责人', trigger: 'change' }],
}

function open(inquiry: CrmInquiryVO): void {
  currentInquiry.value = inquiry
  form.ownerId = inquiry.ownerId ?? ''
  form.reason = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentInquiry.value) {
    return
  }
  submitting.value = true
  try {
    await reassignInquiryApi(currentInquiry.value.id, {
      ownerId: form.ownerId,
      reason: form.reason.trim() || undefined,
    })
    ElMessage.success('已改派负责人并联动更新待办')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
