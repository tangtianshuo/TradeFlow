<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）站点品牌发信身份配置弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="新增站点品牌发信身份"
    width="520px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="115px">
      <el-form-item label="归属站点" prop="siteId">
        <el-select v-model="form.siteId" placeholder="请选择站点" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="关联物理邮箱" prop="mailboxId">
        <el-select v-model="form.mailboxId" placeholder="请选择物理邮箱" style="width: 100%">
          <el-option
            v-for="mb in mailboxes"
            :key="mb.id"
            :label="`${mb.name} (${mb.emailAddress})`"
            :value="mb.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="品牌显示名" prop="displayName">
        <el-input v-model="form.displayName" placeholder="例如：Apex CNC Sales" />
      </el-form-item>
      <el-form-item label="From 地址" prop="fromEmail">
        <el-input v-model="form.fromEmail" placeholder="sales@apexcnc.com" />
      </el-form-item>
      <el-form-item label="Reply-To 地址" prop="replyToEmail">
        <el-input v-model="form.replyToEmail" placeholder="sales@apexcnc.com" />
      </el-form-item>
      <el-form-item label="设为站点默认">
        <el-switch v-model="form.isDefault" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存身份
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { MailMailboxVO } from '@/api/mail/mailbox'
import { createSenderIdentityApi } from '@/api/mail/mailbox'

defineOptions({ name: 'MailSenderIdentityDialog' })

defineProps<{
  sites: CmsSiteVO[]
  mailboxes: MailMailboxVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  siteId: '',
  mailboxId: '',
  displayName: '',
  fromEmail: '',
  replyToEmail: '',
  isDefault: true,
})

const rules: FormRules = {
  siteId: [{ required: true, message: '请选择归属站点', trigger: 'change' }],
  mailboxId: [{ required: true, message: '请选择关联物理邮箱', trigger: 'change' }],
  displayName: [{ required: true, message: '请输入品牌显示名', trigger: 'blur' }],
  fromEmail: [{ required: true, message: '请输入 From 地址', trigger: 'blur' }],
  replyToEmail: [{ required: true, message: '请输入 Reply-To 地址', trigger: 'blur' }],
}

function open(): void {
  form.siteId = ''
  form.mailboxId = ''
  form.displayName = ''
  form.fromEmail = ''
  form.replyToEmail = ''
  form.isDefault = true
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  saving.value = true
  try {
    await createSenderIdentityApi({
      siteId: form.siteId,
      mailboxId: form.mailboxId,
      displayName: form.displayName.trim(),
      fromEmail: form.fromEmail.trim(),
      replyToEmail: form.replyToEmail.trim(),
      isDefault: form.isDefault,
    })
    ElMessage.success('品牌发信身份已新增')
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
