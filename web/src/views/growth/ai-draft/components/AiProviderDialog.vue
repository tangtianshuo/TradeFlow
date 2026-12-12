<!--
  作者: Void
  创建: 2026-12-11

  描述: AI 模型提供商配置管理弹窗：查看掩码凭据列表、新增或更新 OpenAI 兼容接口配置
-->
<template>
  <el-dialog
    v-model="visible"
    title="AI 模型提供商配置"
    width="760px"
    :close-on-click-modal="false"
  >
    <div class="provider-toolbar">
      <span class="tip-text">API Key 经 AES-256-GCM 加密存库，列表仅展示掩码，不回显明文</span>
      <el-button type="primary" size="small" @click="startCreate">
        新增模型配置
      </el-button>
    </div>

    <N1Table
      persist-key="GrowthAiDraft:providers"
      :columns="columns"
      :data="providers"
      :loading="loading"
    >
      <template #isDefault="{ row }">
        <el-tag :type="row.isDefault ? 'success' : 'info'" size="small">
          {{ row.isDefault ? '默认' : '备用' }}
        </el-tag>
      </template>
      <template #status="{ row }">
        <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
          {{ row.status === 1 ? '启用' : '停用' }}
        </el-tag>
      </template>
      <template #action="{ row }">
        <el-button link type="primary" @click="startEdit(row)">
          编辑
        </el-button>
      </template>
    </N1Table>

    <el-form
      v-if="showForm"
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="115px"
      class="provider-form"
    >
      <el-divider>{{ form.id ? '编辑模型配置' : '新增模型配置' }}</el-divider>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="配置名称" prop="name">
            <el-input v-model="form.name" placeholder="如 主力海外 OpenAI" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="协议类型" prop="providerType">
            <el-select v-model="form.providerType" style="width: 100%">
              <el-option label="OpenAI Compatible" value="openai_compatible" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="Base URL" prop="baseUrl">
            <el-input v-model="form.baseUrl" placeholder="https://api.openai.com/v1" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="模型标识" prop="modelName">
            <el-input v-model="form.modelName" placeholder="gpt-4o-mini" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="API Key" prop="apiKey">
        <el-input
          v-model="form.apiKey"
          type="password"
          show-password
          :placeholder="form.id ? '留空表示不修改现有 API Key' : '输入 API Key（只写不回显）'"
        />
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="设为默认">
            <el-switch v-model="form.isDefault" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="启用状态">
            <el-radio-group v-model="form.status">
              <el-radio :value="1">
                启用
              </el-radio>
              <el-radio :value="0">
                停用
              </el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>

      <div class="form-actions">
        <el-button @click="showForm = false">
          收起表单
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">
          保存模型配置
        </el-button>
      </div>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        关闭
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { GrowthAiProviderVO } from '@/api/growth/ai-draft'
import {
  createAiProviderApi,
  getAiProviderListApi,
  updateAiProviderApi,
} from '@/api/growth/ai-draft'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

const emit = defineEmits<{ changed: [] }>()

const columns: N1TableColumn[] = [
  { field: 'name', title: '配置名称', minWidth: 130 },
  { field: 'modelName', title: '模型', width: 120 },
  { field: 'baseUrl', title: 'Base URL', minWidth: 180 },
  { field: 'apiKeyMasked', title: 'Key 掩码', width: 120 },
  { field: 'isDefault', title: '默认', width: 75, slot: 'isDefault' },
  { field: 'status', title: '状态', width: 75, slot: 'status' },
  { field: 'action', title: '操作', width: 80, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const showForm = ref(false)
const providers = ref<GrowthAiProviderVO[]>([])
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  name: '',
  providerType: 'openai_compatible',
  baseUrl: 'https://api.openai.com/v1',
  modelName: 'gpt-4o-mini',
  apiKey: '',
  isDefault: false,
  status: 1,
})

const rules: FormRules = {
  name: [{ required: true, message: '请输入配置名称', trigger: 'blur' }],
  baseUrl: [{ required: true, message: '请输入 Base URL', trigger: 'blur' }],
  modelName: [{ required: true, message: '请输入模型标识', trigger: 'blur' }],
  apiKey: [
    {
      validator: (_rule, value: string, callback) => {
        if (!form.id && !value?.trim()) {
          callback(new Error('新增配置必须输入 API Key'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

async function open(): Promise<void> {
  visible.value = true
  showForm.value = false
  await loadProviders()
}

async function loadProviders(): Promise<void> {
  loading.value = true
  try {
    providers.value = await getAiProviderListApi()
  }
  finally {
    loading.value = false
  }
}

function startCreate(): void {
  form.id = undefined
  form.name = ''
  form.providerType = 'openai_compatible'
  form.baseUrl = 'https://api.openai.com/v1'
  form.modelName = 'gpt-4o-mini'
  form.apiKey = ''
  form.isDefault = providers.value.length === 0
  form.status = 1
  showForm.value = true
}

function startEdit(row: GrowthAiProviderVO): void {
  form.id = row.id
  form.name = row.name
  form.providerType = row.providerType
  form.baseUrl = row.baseUrl
  form.modelName = row.modelName
  form.apiKey = ''
  form.isDefault = row.isDefault
  form.status = row.status
  showForm.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    if (form.id) {
      await updateAiProviderApi(form.id, {
        name: form.name.trim(),
        providerType: form.providerType,
        baseUrl: form.baseUrl.trim(),
        modelName: form.modelName.trim(),
        apiKey: form.apiKey.trim() || undefined,
        isDefault: form.isDefault,
        status: form.status,
      })
      ElMessage.success('AI 模型配置已更新')
    }
    else {
      await createAiProviderApi({
        name: form.name.trim(),
        providerType: form.providerType,
        baseUrl: form.baseUrl.trim(),
        modelName: form.modelName.trim(),
        apiKey: form.apiKey.trim(),
        isDefault: form.isDefault,
        status: form.status,
      })
      ElMessage.success('AI 模型配置已创建')
    }
    showForm.value = false
    await loadProviders()
    emit('changed')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.provider-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.tip-text {
  font-size: 13px;
  color: var(--n1-text-2);
}

.provider-form {
  margin-top: 12px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
