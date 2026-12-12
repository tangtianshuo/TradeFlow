<!--
  作者: Void
  创建: 2026-12-11

  描述: Google Search Console 站点授权配置弹窗：设置 Property URI、授权类型与加密凭据
-->
<template>
  <el-dialog
    v-model="visible"
    title="配置站点 GSC 授权连接"
    width="580px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="120px"
    >
      <el-form-item label="目标站点" prop="siteId">
        <el-select
          v-model="form.siteId"
          placeholder="选择独立站"
          :disabled="isEdit"
          style="width: 100%"
        >
          <el-option
            v-for="site in sites"
            :key="site.id"
            :label="`${site.name} (${site.code})`"
            :value="site.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="Property URI" prop="propertyUri">
        <el-input
          v-model="form.propertyUri"
          placeholder="如 sc-domain:brand.com 或 https://www.brand.com/"
        />
      </el-form-item>

      <el-form-item label="授权方式" prop="authType">
        <el-radio-group v-model="form.authType">
          <el-radio :value="1">
            OAuth Refresh Token
          </el-radio>
          <el-radio :value="2">
            Service Account JSON
          </el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item label="授权凭据" prop="credentials">
        <el-input
          v-model="form.credentials"
          type="textarea"
          :rows="4"
          :placeholder="
            isEdit
              ? '留空表示保留原加密凭据；粘贴新 Token 或 SA JSON 即覆盖更新'
              : '粘贴 OAuth Refresh Token 或 Service Account JSON（AES-256-GCM 加密存库）'
          "
        />
      </el-form-item>

      <el-form-item label="启用定期同步">
        <el-switch v-model="form.isEnabled" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存配置
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { GrowthGscConnectionVO } from '@/api/growth/gsc'
import { saveGscConnectionApi } from '@/api/growth/gsc'

defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const isEdit = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  siteId: '',
  propertyUri: '',
  authType: 1,
  credentials: '',
  isEnabled: true,
})

const rules: FormRules = {
  siteId: [{ required: true, message: '请选择目标站点', trigger: 'change' }],
  propertyUri: [{ required: true, message: '请输入 GSC Property URI', trigger: 'blur' }],
  credentials: [
    {
      validator: (_rule, value: string, callback) => {
        if (!isEdit.value && !value?.trim()) {
          callback(new Error('首次配置必须提供授权凭据'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

function open(conn?: GrowthGscConnectionVO): void {
  if (conn) {
    isEdit.value = true
    form.siteId = conn.siteId
    form.propertyUri = conn.propertyUri
    form.authType = conn.authType
    form.credentials = ''
    form.isEnabled = conn.isEnabled
  }
  else {
    isEdit.value = false
  }
  visible.value = true
}

function resetForm(): void {
  formRef.value?.resetFields()
  isEdit.value = false
  form.siteId = ''
  form.propertyUri = ''
  form.authType = 1
  form.credentials = ''
  form.isEnabled = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    await saveGscConnectionApi(form.siteId, {
      propertyUri: form.propertyUri.trim(),
      authType: form.authType,
      credentials: form.credentials.trim() || undefined,
      isEnabled: form.isEnabled,
    })
    ElMessage.success('GSC 授权配置已保存')
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
