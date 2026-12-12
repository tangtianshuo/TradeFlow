<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）重复客户公司合并与审计弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="合并重复客户公司"
    width="520px"
    destroy-on-close
  >
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="合并审计说明"
      description="被合并的源客户档案将归档为「已合并」，其名下联系人、商机与活动记录将归入目标客户，合并操作写入审计时间线。"
      class="dialog-alert"
    />
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="被合并源客户">
        <el-input :model-value="sourceLabel" disabled />
      </el-form-item>
      <el-form-item label="并入目标客户" prop="targetAccountId">
        <el-select v-model="form.targetAccountId" filterable placeholder="请选择目标客户" style="width: 100%">
          <el-option
            v-for="acc in candidateTargets"
            :key="acc.id"
            :label="`${acc.companyName} (${acc.accountNo})`"
            :value="acc.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="合并原因" prop="reason">
        <el-input
          v-model="form.reason"
          type="textarea"
          :rows="3"
          placeholder="请填写合并依据（例如：同一采购主体使用不同子公司邮箱咨询）"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="merging" @click="handleSubmit">
        确认合并
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CrmAccountVO } from '@/api/crm/account'
import { mergeAccountApi } from '@/api/crm/account'

defineOptions({ name: 'AccountMergeDialog' })

const props = defineProps<{
  accounts: CrmAccountVO[]
}>()

const emit = defineEmits<{ merged: [] }>()

const visible = ref(false)
const merging = ref(false)
const formRef = ref<FormInstance>()
const sourceAccount = ref<CrmAccountVO | null>(null)

const form = reactive({
  targetAccountId: '',
  reason: '',
})

const rules: FormRules = {
  targetAccountId: [{ required: true, message: '请选择目标客户', trigger: 'change' }],
  reason: [{ required: true, message: '请填写合并原因', trigger: 'blur' }],
}

const sourceLabel = computed(() =>
  sourceAccount.value ? `${sourceAccount.value.companyName} (${sourceAccount.value.accountNo})` : '-',
)

const candidateTargets = computed(() =>
  props.accounts.filter(item => item.id !== sourceAccount.value?.id && item.status === 1),
)

function open(account: CrmAccountVO): void {
  sourceAccount.value = account
  form.targetAccountId = ''
  form.reason = ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !sourceAccount.value) {
    return
  }
  if (form.targetAccountId === sourceAccount.value.id) {
    ElMessage.error('不能将客户合并到自身')
    return
  }
  merging.value = true
  try {
    await mergeAccountApi({
      sourceAccountId: sourceAccount.value.id,
      targetAccountId: form.targetAccountId,
      reason: form.reason.trim(),
    })
    ElMessage.success('客户档案已合并并留存审计日志')
    visible.value = false
    emit('merged')
  }
  finally {
    merging.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.dialog-alert {
  margin-bottom: 14px;
}
</style>
