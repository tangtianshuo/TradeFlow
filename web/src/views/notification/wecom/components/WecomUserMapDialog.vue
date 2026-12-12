<!--
  作者: Void
  创建: 2026-12-11

  描述: 消息通知（Notification）员工企业微信 UserID 映射维护弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="维护企业微信 UserID 映射"
    width="460px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="系统员工">
        <el-input :model-value="userLabel" disabled />
      </el-form-item>
      <el-form-item label="企微 UserID" prop="wecomUserId">
        <el-input
          v-model="form.wecomUserId"
          placeholder="请输入企业微信通讯录成员 UserID"
          clearable
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存映射
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { WecomUserMapVO } from '@/api/notification/wecom'
import { saveWecomUserMapApi } from '@/api/notification/wecom'

defineOptions({ name: 'WecomUserMapDialog' })

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const formRef = ref<FormInstance>()
const currentUser = ref<WecomUserMapVO | null>(null)

const form = reactive({
  wecomUserId: '',
})

const rules: FormRules = {
  wecomUserId: [{ required: true, message: '请输入企业微信 UserID', trigger: 'blur' }],
}

const userLabel = computed(() => {
  if (!currentUser.value) {
    return '-'
  }
  return `${currentUser.value.nickname} (${currentUser.value.username})`
})

function open(row: WecomUserMapVO): void {
  currentUser.value = row
  form.wecomUserId = row.wecomUserId ?? ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !currentUser.value) {
    return
  }
  saving.value = true
  try {
    await saveWecomUserMapApi(currentUser.value.userId, {
      wecomUserId: form.wecomUserId.trim(),
    })
    ElMessage.success('员工企微映射已更新')
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
