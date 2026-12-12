<!--
  作者: Void
  创建: 2026-12-11

  描述: 站点模板新增 / 编辑弹窗：模板编码、名称、主题 Token 与默认页面蓝图配置
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑模板 — ${form.code}` : '新增站点模板'"
    width="680px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="115px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="模板编码" prop="code">
            <el-input
              v-model="form.code"
              placeholder="如 tpl-industrial-b2b"
              maxlength="64"
              :disabled="!!form.id"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="模板名称" prop="name">
            <el-input v-model="form.name" placeholder="如 工业机械标准站模板" maxlength="100" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="适用场景说明">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="2"
          placeholder="描述行业与结构特点"
          maxlength="500"
        />
      </el-form-item>

      <el-form-item label="状态">
        <el-radio-group v-model="form.status">
          <el-radio :value="1">
            启用
          </el-radio>
          <el-radio :value="0">
            停用
          </el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item label="主题 Token JSON">
        <el-input
          v-model="form.themeTokensText"
          type="textarea"
          :rows="4"
          placeholder="{&quot;primaryColor&quot;:&quot;#0d9488&quot;,&quot;radius&quot;:&quot;8px&quot;}"
        />
      </el-form-item>

      <el-form-item label="默认页面蓝图">
        <el-input
          v-model="form.defaultPagesText"
          type="textarea"
          :rows="6"
          placeholder="[{&quot;slug&quot;:&quot;/&quot;,&quot;pageType&quot;:1,&quot;blocks&quot;:[]}]"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsTemplateVO } from '@/api/cms/template'
import { createTemplateApi, updateTemplateApi } from '@/api/cms/template'

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  code: '',
  name: '',
  description: '',
  status: 1,
  themeTokensText: '{}',
  defaultPagesText: '[]',
})

const rules: FormRules = {
  code: [{ required: true, message: '请输入模板编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入模板名称', trigger: 'blur' }],
}

function open(template?: CmsTemplateVO): void {
  visible.value = true
  if (template) {
    form.id = template.id
    form.code = template.code
    form.name = template.name
    form.description = template.description ?? ''
    form.status = template.status
    form.themeTokensText = JSON.stringify(template.themeTokens ?? {}, null, 2)
    form.defaultPagesText = JSON.stringify(template.defaultPagesSchema ?? [], null, 2)
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.code = ''
  form.name = ''
  form.description = ''
  form.status = 1
  form.themeTokensText = '{}'
  form.defaultPagesText = '[]'
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  let themeTokens: Record<string, unknown> = {}
  let defaultPagesSchema: unknown[] = []
  try {
    themeTokens = form.themeTokensText.trim()
      ? (JSON.parse(form.themeTokensText) as Record<string, unknown>)
      : {}
    defaultPagesSchema = form.defaultPagesText.trim()
      ? (JSON.parse(form.defaultPagesText) as unknown[])
      : []
  }
  catch {
    ElMessage.error('主题 Token 或默认页面蓝图 JSON 格式不合法')
    return
  }
  submitting.value = true
  try {
    if (form.id) {
      await updateTemplateApi(form.id, {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        status: form.status,
        themeTokens,
        defaultPagesSchema,
      })
      ElMessage.success('模板已更新')
    }
    else {
      await createTemplateApi({
        code: form.code.trim(),
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        status: form.status,
        themeTokens,
        defaultPagesSchema,
      })
      ElMessage.success('模板创建成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
