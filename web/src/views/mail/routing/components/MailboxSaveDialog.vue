<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）物理邮箱新增与编辑弹窗（凭据 AES-256-GCM 加密写入不回显）
-->
<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? '编辑物理邮箱' : '新增物理邮箱'"
    width="620px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="130px">
      <el-form-item label="邮箱名称" prop="name">
        <el-input v-model="form.name" placeholder="例如：Brand-A 主销售邮箱" />
      </el-form-item>
      <el-form-item label="邮箱地址" prop="emailAddress">
        <el-input v-model="form.emailAddress" placeholder="sales@brand-a.com" />
      </el-form-item>
      <el-form-item label="登录用户名" prop="username">
        <el-input v-model="form.username" placeholder="IMAP/SMTP 登录账号" />
      </el-form-item>
      <el-form-item label="密码 / 授权令牌" :prop="isEdit ? undefined : 'passwordOrToken'">
        <el-input
          v-model="form.passwordOrToken"
          type="password"
          show-password
          :placeholder="isEdit ? '留空表示不修改已加密凭据' : '请输入授权码或密码（只写不回显）'"
        />
      </el-form-item>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="IMAP 主机" prop="imapHost">
            <el-input v-model="form.imapHost" placeholder="imap.exmail.qq.com" />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="端口" label-width="60px">
            <el-input-number v-model="form.imapPort" :min="1" :max="65535" style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="TLS" label-width="50px">
            <el-switch v-model="form.imapTls" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="SMTP 主机" prop="smtpHost">
            <el-input v-model="form.smtpHost" placeholder="smtp.exmail.qq.com" />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="端口" label-width="60px">
            <el-input-number v-model="form.smtpPort" :min="1" :max="65535" style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="6">
          <el-form-item label="TLS" label-width="50px">
            <el-switch v-model="form.smtpTls" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="12">
        <el-col :span="12">
          <el-form-item label="同步 Sent 归档">
            <el-switch v-model="form.syncSentEnabled" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="首次回溯天数">
            <el-input-number v-model="form.initialLookbackDays" :min="1" :max="90" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="启用状态">
        <el-switch v-model="form.isEnabled" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存配置
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { MailMailboxVO } from '@/api/mail/mailbox'
import { createMailboxApi, updateMailboxApi } from '@/api/mail/mailbox'

defineOptions({ name: 'MailboxSaveDialog' })

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)
const formRef = ref<FormInstance>()

const isEdit = computed(() => Boolean(editingId.value))

const form = reactive({
  name: '',
  emailAddress: '',
  imapHost: '',
  imapPort: 993,
  imapTls: true,
  smtpHost: '',
  smtpPort: 465,
  smtpTls: true,
  username: '',
  passwordOrToken: '',
  syncSentEnabled: true,
  initialLookbackDays: 7,
  isEnabled: true,
})

const rules: FormRules = {
  name: [{ required: true, message: '请输入邮箱名称', trigger: 'blur' }],
  emailAddress: [{ required: true, message: '请输入邮箱地址', trigger: 'blur' }],
  username: [{ required: true, message: '请输入登录用户名', trigger: 'blur' }],
  passwordOrToken: [{ required: true, message: '请输入密码或授权令牌', trigger: 'blur' }],
  imapHost: [{ required: true, message: '请输入 IMAP 主机', trigger: 'blur' }],
  smtpHost: [{ required: true, message: '请输入 SMTP 主机', trigger: 'blur' }],
}

function open(mailbox?: MailMailboxVO): void {
  if (mailbox) {
    editingId.value = mailbox.id
    form.name = mailbox.name
    form.emailAddress = mailbox.emailAddress
    form.imapHost = mailbox.imapHost
    form.imapPort = mailbox.imapPort
    form.imapTls = mailbox.imapTls
    form.smtpHost = mailbox.smtpHost
    form.smtpPort = mailbox.smtpPort
    form.smtpTls = mailbox.smtpTls
    form.username = mailbox.username
    form.passwordOrToken = ''
    form.syncSentEnabled = mailbox.syncSentEnabled
    form.initialLookbackDays = mailbox.initialLookbackDays
    form.isEnabled = mailbox.isEnabled
  }
  else {
    editingId.value = null
    form.name = ''
    form.emailAddress = ''
    form.imapHost = ''
    form.imapPort = 993
    form.imapTls = true
    form.smtpHost = ''
    form.smtpPort = 465
    form.smtpTls = true
    form.username = ''
    form.passwordOrToken = ''
    form.syncSentEnabled = true
    form.initialLookbackDays = 7
    form.isEnabled = true
  }
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  saving.value = true
  try {
    const payload = {
      name: form.name.trim(),
      emailAddress: form.emailAddress.trim(),
      imapHost: form.imapHost.trim(),
      imapPort: form.imapPort,
      imapTls: form.imapTls,
      smtpHost: form.smtpHost.trim(),
      smtpPort: form.smtpPort,
      smtpTls: form.smtpTls,
      username: form.username.trim(),
      passwordOrToken: form.passwordOrToken.trim() || undefined,
      syncSentEnabled: form.syncSentEnabled,
      initialLookbackDays: form.initialLookbackDays,
      isEnabled: form.isEnabled,
    }
    if (editingId.value) {
      await updateMailboxApi(editingId.value, payload)
      ElMessage.success('物理邮箱配置已更新')
    }
    else {
      await createMailboxApi(payload)
      ElMessage.success('物理邮箱已接入')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
