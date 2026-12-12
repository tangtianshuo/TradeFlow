<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）UNKNOWN 投递状态人工核查与重放弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="UNKNOWN 投递结果人工核查"
    width="520px"
    destroy-on-close
  >
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="防重发安全冻结"
      description="因 SMTP 投递中途超时或断连，系统已冻结该邮件防止自动连发。请先人工登录发件箱确认实际是否已发出，再选择补录成功或人工重放。"
      class="dialog-alert"
    />

    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="邮件主题">
        <el-input :model-value="currentMessage?.subject || '-'" disabled />
      </el-form-item>
      <el-form-item label="收件人">
        <el-input :model-value="(currentMessage?.toAddresses || []).join(', ')" disabled />
      </el-form-item>
      <el-form-item label="核查结论" prop="resolution">
        <el-radio-group v-model="form.resolution">
          <el-radio value="MARK_SENT">
            确认已发出（补录 SMTP_ACCEPTED）
          </el-radio>
          <el-radio value="REPLAY">
            确认未发出（人工重放投递）
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="核查说明" prop="note">
        <el-input
          v-model="form.note"
          type="textarea"
          :rows="3"
          placeholder="请记录发件箱核查结果或重放原因"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认提交
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { MailMessageVO } from '@/api/mail/thread'
import { resolveUnknownMailApi } from '@/api/mail/thread'

defineOptions({ name: 'MailUnknownResolveDialog' })

const emit = defineEmits<{ resolved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const currentMessage = ref<MailMessageVO | null>(null)

const form = reactive<{
  resolution: 'MARK_SENT' | 'REPLAY'
  note: string
}>({
  resolution: 'MARK_SENT',
  note: '',
})

const rules: FormRules = {
  resolution: [{ required: true, message: '请选择核查结论', trigger: 'change' }],
  note: [{ required: true, message: '请填写核查说明', trigger: 'blur' }],
}

function open(message: MailMessageVO): void {
  currentMessage.value = message
  form.resolution = 'MARK_SENT'
  form.note = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentMessage.value) {
    return
  }
  submitting.value = true
  try {
    await resolveUnknownMailApi(currentMessage.value.id, {
      resolution: form.resolution,
      note: form.note.trim(),
    })
    ElMessage.success(form.resolution === 'MARK_SENT' ? '已补录为 SMTP_ACCEPTED' : '已提交人工重放队列')
    visible.value = false
    emit('resolved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.dialog-alert {
  margin-bottom: 14px;
}
</style>
