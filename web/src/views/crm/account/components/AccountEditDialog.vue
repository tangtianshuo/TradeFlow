<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）客户公司主档编辑弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="编辑客户公司主档"
    width="520px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="客户编号">
        <el-input :model-value="currentAccount?.accountNo || '-'" disabled />
      </el-form-item>
      <el-form-item label="公司名称" prop="companyName">
        <el-input v-model="form.companyName" placeholder="请输入客户公司全称" />
      </el-form-item>
      <el-form-item label="国家代码">
        <el-input v-model="form.countryCode" placeholder="例如：US / DE" />
      </el-form-item>
      <el-form-item label="企业邮箱域名">
        <el-input v-model="form.emailDomain" placeholder="例如：acme.com" />
      </el-form-item>
      <el-form-item label="客户官网">
        <el-input v-model="form.website" placeholder="https://www.acme.com" />
      </el-form-item>
      <el-form-item label="主负责人">
        <el-select
          v-model="form.ownerId"
          filterable
          clearable
          placeholder="请选择负责人"
          style="width: 100%"
        >
          <el-option
            v-for="user in users"
            :key="user.id"
            :label="`${user.nickname} (${user.username})`"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存修改
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmAccountVO } from '@/api/crm/account'
import { updateAccountApi } from '@/api/crm/account'
import type { UserVO } from '@/api/system/user'

defineOptions({ name: 'AccountEditDialog' })

defineProps<{
  users: UserVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const formRef = ref<FormInstance>()
const currentAccount = ref<CrmAccountVO | null>(null)

const form = reactive({
  companyName: '',
  countryCode: '',
  emailDomain: '',
  website: '',
  ownerId: '',
})

const rules: FormRules = {
  companyName: [{ required: true, message: '请输入公司名称', trigger: 'blur' }],
}

function open(account: CrmAccountVO): void {
  currentAccount.value = account
  form.companyName = account.companyName
  form.countryCode = account.countryCode ?? ''
  form.emailDomain = account.emailDomain ?? ''
  form.website = account.website ?? ''
  form.ownerId = account.ownerId ?? ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentAccount.value) {
    return
  }
  saving.value = true
  try {
    await updateAccountApi(currentAccount.value.id, {
      companyName: form.companyName.trim(),
      countryCode: form.countryCode.trim() || undefined,
      emailDomain: form.emailDomain.trim() || undefined,
      website: form.website.trim() || undefined,
      ownerId: form.ownerId || undefined,
    })
    ElMessage.success('客户主档已更新')
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
