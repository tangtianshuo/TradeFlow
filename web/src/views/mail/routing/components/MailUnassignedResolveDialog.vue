<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）待归站歧义邮件与 Client Sent 待归档确认弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="人工认领归站 / Client Sent 归档确认"
    width="540px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="邮件主题">
        <el-input :model-value="currentRow?.subject || '-'" disabled />
      </el-form-item>
      <el-form-item label="发件/收件">
        <el-input :model-value="`${currentRow?.fromAddress || '-'} -> ${(currentRow?.toAddresses || []).join(', ')}`" disabled />
      </el-form-item>
      <el-form-item label="歧义原因">
        <el-input :model-value="currentRow?.reason || '-'" disabled />
      </el-form-item>
      <el-form-item label="处理方式" prop="action">
        <el-radio-group v-model="form.action">
          <el-radio value="ASSIGN_SITE">
            归站并转入 CRM
          </el-radio>
          <el-radio value="ARCHIVE_SENT">
            确认为 Sent 业务邮件归档
          </el-radio>
          <el-radio value="IGNORE">
            忽略（非业务邮件）
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="form.action !== 'IGNORE'" label="归属站点" prop="siteId">
        <el-select v-model="form.siteId" placeholder="请选择归属站点" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="form.action !== 'IGNORE'" label="指派负责人">
        <el-select v-model="form.ownerId" placeholder="可选，不选则走站点分单规则" clearable style="width: 100%">
          <el-option
            v-for="user in users"
            :key="user.id"
            :label="`${user.nickname} (${user.username})`"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="处理备注">
        <el-input
          v-model="form.note"
          type="textarea"
          :rows="2"
          placeholder="填写归站依据或忽略说明"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认处理
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { MailUnassignedVO } from '@/api/mail/thread'
import { resolveUnassignedMailApi } from '@/api/mail/thread'
import type { UserVO } from '@/api/system/user'

defineOptions({ name: 'MailUnassignedResolveDialog' })

defineProps<{
  sites: CmsSiteVO[]
  users: UserVO[]
}>()

const emit = defineEmits<{ resolved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const currentRow = ref<MailUnassignedVO | null>(null)

const form = reactive<{
  action: 'ASSIGN_SITE' | 'ARCHIVE_SENT' | 'IGNORE'
  siteId: string
  ownerId: string
  note: string
}>({
  action: 'ASSIGN_SITE',
  siteId: '',
  ownerId: '',
  note: '',
})

const rules: FormRules = {
  action: [{ required: true, message: '请选择处理方式', trigger: 'change' }],
  siteId: [
    {
      validator: (_rule, val: string, cb) => {
        if (form.action !== 'IGNORE' && !val) {
          cb(new Error('请选择归属站点'))
          return
        }
        cb()
      },
      trigger: 'change',
    },
  ],
}

function open(row: MailUnassignedVO): void {
  currentRow.value = row
  form.action = row.queueType === 'CLIENT_SENT_CONFIRM' ? 'ARCHIVE_SENT' : 'ASSIGN_SITE'
  form.siteId = row.candidateSiteIds?.[0] ?? ''
  form.ownerId = ''
  form.note = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentRow.value) {
    return
  }
  submitting.value = true
  try {
    await resolveUnassignedMailApi(currentRow.value.id, {
      action: form.action,
      siteId: form.action === 'IGNORE' ? undefined : form.siteId,
      ownerId: form.ownerId || undefined,
      note: form.note.trim() || undefined,
    })
    ElMessage.success('已处理待归站邮件')
    visible.value = false
    emit('resolved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
