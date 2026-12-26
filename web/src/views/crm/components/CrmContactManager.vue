<!--
  作者: Void
  创建: 2026-12-25

  描述: CRM 共享联系人维护组件：支持联系人列表、新增/编辑、设为主联系人、软删除与 Email/Phone/WhatsApp 渠道身份维护
-->
<template>
  <div class="contact-manager">
    <div class="manager-header">
      <h4 class="section-title">
        联系人与多渠道身份
      </h4>
      <el-button
        v-hasPermi="'crm:account:update'"
        type="primary"
        size="small"
        :disabled="!accountId || disabled"
        @click="openCreate"
      >
        新增联系人
      </el-button>
    </div>

    <N1Table
      persist-key="CrmContact:list"
      :columns="columns"
      :data="contacts"
    >
      <template #fullName="{ row }">
        <div class="name-cell">
          <span>{{ row.fullName }}</span>
          <el-tag v-if="row.isPrimary" type="success" size="small">
            主联系人
          </el-tag>
        </div>
      </template>
      <template #whatsapp="{ row }">
        <span>{{ resolveWhatsapp(row) || '-' }}</span>
      </template>
      <template #identities="{ row }">
        <div class="identity-tags">
          <el-tag
            v-for="idn in row.identities || []"
            :key="idn.id"
            size="small"
            type="info"
          >
            {{ getIdentityTypeLabel(idn.identityType) }}: {{ idn.identityValue }}
          </el-tag>
          <span v-if="!row.identities?.length" class="empty-dash">-</span>
        </div>
      </template>
      <template #action="{ row }">
        <el-button
          v-hasPermi="'crm:account:update'"
          link
          type="primary"
          size="small"
          @click="openEdit(row)"
        >
          编辑
        </el-button>
        <el-button
          v-if="!row.isPrimary"
          v-hasPermi="'crm:account:update'"
          link
          type="success"
          size="small"
          @click="handleSetPrimary(row)"
        >
          设为主联系
        </el-button>
        <el-button
          v-hasPermi="'crm:account:update'"
          link
          type="danger"
          size="small"
          @click="handleDelete(row)"
        >
          删除
        </el-button>
      </template>
    </N1Table>

    <el-dialog
      v-model="dialogVisible"
      :title="editingContactId ? '编辑联系人' : '新增联系人'"
      width="500px"
      append-to-body
      destroy-on-close
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
        <el-form-item label="姓名" prop="fullName">
          <el-input v-model="form.fullName" placeholder="请输入联系人全名" maxlength="120" />
        </el-form-item>
        <el-form-item label="职位">
          <el-input v-model="form.jobTitle" placeholder="例如：Purchasing Manager" maxlength="80" />
        </el-form-item>
        <el-form-item label="主邮箱" prop="primaryEmail">
          <el-input v-model="form.primaryEmail" placeholder="buyer@company.com" maxlength="160" />
        </el-form-item>
        <el-form-item label="联系电话">
          <el-input v-model="form.phone" placeholder="+1 555 0100" maxlength="40" />
        </el-form-item>
        <el-form-item label="WhatsApp">
          <el-input v-model="form.whatsapp" placeholder="+1 555 0100" maxlength="80" />
        </el-form-item>
        <el-form-item label="偏好语种">
          <el-input v-model="form.locale" placeholder="en / zh-CN / es" maxlength="16" />
        </el-form-item>
        <el-form-item label="主联系人">
          <el-switch v-model="form.isPrimary" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="saving" @click="handleSubmit">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmContactVO } from '@/api/crm/account'
import {
  CRM_IDENTITY_TYPE,
  createAccountContactApi,
  deleteContactApi,
  getIdentityTypeLabel,
  updateContactApi,
} from '@/api/crm/account'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

defineOptions({ name: 'CrmContactManager' })

const props = defineProps<{
  accountId: string | null
  contacts: CrmContactVO[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const columns: N1TableColumn[] = [
  { field: 'fullName', title: '姓名', minWidth: 135, slot: 'fullName' },
  { field: 'jobTitle', title: '职位', minWidth: 100 },
  { field: 'primaryEmail', title: '邮箱', minWidth: 165 },
  { field: 'phone', title: '电话', minWidth: 115 },
  { field: 'whatsapp', title: 'WhatsApp', minWidth: 120, slot: 'whatsapp' },
  { field: 'identities', title: '渠道身份', minWidth: 170, slot: 'identities' },
  { field: 'action', title: '操作', width: 170, fixed: 'right', slot: 'action' },
]

const dialogVisible = ref(false)
const saving = ref(false)
const editingContactId = ref<string | null>(null)
const formRef = ref<FormInstance>()

const form = reactive({
  fullName: '',
  jobTitle: '',
  primaryEmail: '',
  phone: '',
  whatsapp: '',
  locale: 'en',
  isPrimary: false,
})

const rules: FormRules = {
  fullName: [{ required: true, message: '请输入联系人姓名', trigger: 'blur' }],
  primaryEmail: [{ type: 'email', message: '请输入合法的邮箱地址', trigger: 'blur' }],
}

function resolveWhatsapp(contact: CrmContactVO): string {
  if (contact.whatsapp) {
    return contact.whatsapp
  }
  const matched = (contact.identities || []).find(
    item => item.identityType === CRM_IDENTITY_TYPE.WHATSAPP,
  )
  return matched?.identityValue || ''
}

function openCreate(): void {
  editingContactId.value = null
  form.fullName = ''
  form.jobTitle = ''
  form.primaryEmail = ''
  form.phone = ''
  form.whatsapp = ''
  form.locale = 'en'
  form.isPrimary = props.contacts.length === 0
  dialogVisible.value = true
}

function openEdit(contact: CrmContactVO): void {
  editingContactId.value = contact.id
  form.fullName = contact.fullName
  form.jobTitle = contact.jobTitle ?? ''
  form.primaryEmail = contact.primaryEmail ?? ''
  form.phone = contact.phone ?? ''
  form.whatsapp = resolveWhatsapp(contact)
  form.locale = contact.locale ?? 'en'
  form.isPrimary = Boolean(contact.isPrimary)
  dialogVisible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  const payload = {
    fullName: form.fullName.trim(),
    jobTitle: form.jobTitle.trim() || null,
    primaryEmail: form.primaryEmail.trim() || null,
    phone: form.phone.trim() || null,
    whatsapp: form.whatsapp.trim() || null,
    locale: form.locale.trim() || null,
    isPrimary: form.isPrimary,
  }

  saving.value = true
  try {
    if (editingContactId.value) {
      await updateContactApi(editingContactId.value, payload)
      ElMessage.success('联系人信息已更新')
    }
    else if (props.accountId) {
      await createAccountContactApi(props.accountId, payload)
      ElMessage.success('联系人已添加')
    }
    dialogVisible.value = false
    emit('changed')
  }
  finally {
    saving.value = false
  }
}

async function handleSetPrimary(contact: CrmContactVO): Promise<void> {
  await updateContactApi(contact.id, { isPrimary: true })
  ElMessage.success(`已将 ${contact.fullName} 设为主联系人`)
  emit('changed')
}

async function handleDelete(contact: CrmContactVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确认删除联系人「${contact.fullName}」？其关联的邮箱/电话/WhatsApp 唯一占位将被释放。`,
    '删除联系人',
    { type: 'warning' },
  ).catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteContactApi(contact.id)
  ElMessage.success('联系人已删除')
  emit('changed')
}
</script>

<style scoped>
.contact-manager {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.manager-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.name-cell {
  display: flex;
  align-items: center;
  gap: 6px;
}

.identity-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.empty-dash {
  color: var(--n1-text-3);
}
</style>
