<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）授权群发批次创建弹窗（强制绑定独立发信子域名 ESP 通道）
-->
<template>
  <el-dialog
    v-model="visible"
    title="创建授权群发批次"
    width="640px"
    destroy-on-close
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="物理隔离约束"
      description="营销群发严禁使用日常业务邮箱 SMTP，仅允许选用独立发信子域名 ESP 通道，并在排队与投递前两次实时过滤全局退订/硬退信抑制名单。"
      class="dialog-alert"
    />

    <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
      <el-form-item label="ESP 群发通道" prop="espChannelId">
        <el-select v-model="form.espChannelId" placeholder="请选择独立子域名 ESP 通道" style="width: 100%">
          <el-option
            v-for="ch in channels"
            :key="ch.id"
            :label="`${ch.name} (${ch.sendingDomain} / ${ch.providerCode})`"
            :value="ch.id"
            :disabled="!ch.isEnabled"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="归属站点" prop="siteId">
        <el-select v-model="form.siteId" placeholder="请选择站点" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="群发主题" prop="subject">
        <el-input v-model="form.subject" placeholder="请输入营销邮件主题" />
      </el-form-item>
      <el-form-item label="目标收件邮箱">
        <el-input
          v-model="form.recipientEmailsText"
          type="textarea"
          :rows="3"
          placeholder="可选，多个邮箱用逗号或换行分隔；留空则按站点授权订阅筛选"
        />
      </el-form-item>
      <el-form-item label="HTML 正文" prop="templateHtml">
        <el-input
          v-model="form.templateHtml"
          type="textarea"
          :rows="6"
          placeholder="请输入邮件 HTML 模板内容（须含退订链接占位符）"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        提交排队群发
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { MailEspChannelVO } from '@/api/mail/campaign'
import { createMailCampaignApi } from '@/api/mail/campaign'

defineOptions({ name: 'MailCampaignCreateDialog' })

const props = defineProps<{
  channels: MailEspChannelVO[]
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  espChannelId: '',
  siteId: '',
  subject: '',
  recipientEmailsText: '',
  templateHtml: '',
})

const rules: FormRules = {
  espChannelId: [{ required: true, message: '请选择独立子域名 ESP 通道', trigger: 'change' }],
  siteId: [{ required: true, message: '请选择归属站点', trigger: 'change' }],
  subject: [{ required: true, message: '请输入群发主题', trigger: 'blur' }],
  templateHtml: [{ required: true, message: '请输入 HTML 正文', trigger: 'blur' }],
}

function open(): void {
  const activeChannel = props.channels.find(c => c.isEnabled) ?? props.channels[0]
  form.espChannelId = activeChannel?.id ?? ''
  form.siteId = props.sites[0]?.id ?? ''
  form.subject = ''
  form.recipientEmailsText = ''
  form.templateHtml = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  const recipientEmails = form.recipientEmailsText
    .split(/[\n,]/)
    .map(item => item.trim())
    .filter(Boolean)

  submitting.value = true
  try {
    await createMailCampaignApi({
      espChannelId: form.espChannelId,
      siteId: form.siteId,
      subject: form.subject.trim(),
      templateHtml: form.templateHtml,
      recipientEmails: recipientEmails.length > 0 ? recipientEmails : undefined,
    })
    ElMessage.success('群发批次已创建并进入排队窗口')
    visible.value = false
    emit('saved')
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
