<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）全局退订与退信抑制名单新增弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="加入全局抑制名单"
    width="480px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="邮箱地址" prop="email">
        <el-input v-model="form.email" placeholder="buyer@example.com" />
      </el-form-item>
      <el-form-item label="抑制原因" prop="reasonType">
        <el-select v-model="form.reasonType" style="width: 100%">
          <el-option
            v-for="item in MAIL_SUPPRESSION_REASON_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="来源说明">
        <el-input
          v-model="form.sourceDetail"
          type="textarea"
          :rows="2"
          placeholder="例如：买家回信要求退订 / ESP 硬退信回调"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        确认加入
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { MailSuppressionReason } from '@/api/mail/campaign'
import {
  MAIL_SUPPRESSION_REASON,
  MAIL_SUPPRESSION_REASON_OPTIONS,
  createMailSuppressionApi,
} from '@/api/mail/campaign'

defineOptions({ name: 'MailSuppressionDialog' })

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const formRef = ref<FormInstance>()

const form = reactive<{
  email: string
  reasonType: MailSuppressionReason
  sourceDetail: string
}>({
  email: '',
  reasonType: MAIL_SUPPRESSION_REASON.UNSUBSCRIBE,
  sourceDetail: '',
})

const rules: FormRules = {
  email: [{ required: true, message: '请输入邮箱地址', trigger: 'blur' }],
  reasonType: [{ required: true, message: '请选择抑制原因', trigger: 'change' }],
}

function open(): void {
  form.email = ''
  form.reasonType = MAIL_SUPPRESSION_REASON.UNSUBSCRIBE
  form.sourceDetail = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  saving.value = true
  try {
    await createMailSuppressionApi({
      email: form.email.trim().toLowerCase(),
      reasonType: form.reasonType,
      sourceDetail: form.sourceDetail.trim() || undefined,
    })
    ElMessage.success('已写入全局抑制名单')
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
