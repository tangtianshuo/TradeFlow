<!--
  作者: Void
  创建: 2026-12-11

  描述: 异步任务取消弹窗：支持单条与批量取消，强制校验填写取消原因并留痕
-->
<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="480px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <div class="cancel-body">
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        :title="warningText"
      />
      <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
        <el-form-item label="取消原因（必填，将写入审计与任务记录）" prop="reason">
          <el-input
            v-model="form.reason"
            type="textarea"
            :rows="3"
            maxlength="200"
            show-word-limit
            placeholder="例如：冷备恢复演练清理历史待发邮件 / 外部系统已人工处理"
          />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="danger" :loading="submitting" @click="handleSubmit">
        确认取消任务
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { OutboxTaskVO } from '@/api/system/outbox'
import { batchCancelOutboxTasksApi, cancelOutboxTaskApi } from '@/api/system/outbox'

const emit = defineEmits<{ cancelled: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const mode = ref<'single' | 'batch'>('single')
const targetTask = ref<OutboxTaskVO | null>(null)
const batchIds = ref<string[]>([])

const form = reactive({
  reason: '',
})

const rules: FormRules = {
  reason: [
    {
      required: true,
      validator: (_rule, value: string, callback) => {
        if (!value || value.trim().length === 0) {
          callback(new Error('请填写取消原因'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

const dialogTitle = computed(() =>
  mode.value === 'single' ? '取消异步任务' : `批量取消任务（${batchIds.value.length} 项）`,
)

const warningText = computed(() => {
  if (mode.value === 'single' && targetTask.value) {
    return `即将取消任务「${targetTask.value.taskType}」（${targetTask.value.idempotencyKey}），取消后不可自动恢复。`
  }
  return `即将批量取消已勾选的 ${batchIds.value.length} 条任务，取消后状态置为 CANCELLED 且不可自动恢复。`
})

function openSingle(task: OutboxTaskVO): void {
  mode.value = 'single'
  targetTask.value = task
  batchIds.value = []
  visible.value = true
}

function openBatch(ids: string[]): void {
  mode.value = 'batch'
  targetTask.value = null
  batchIds.value = [...ids]
  visible.value = true
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.reason = ''
  targetTask.value = null
  batchIds.value = []
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  const reason = form.reason.trim()
  submitting.value = true
  try {
    if (mode.value === 'single' && targetTask.value) {
      await cancelOutboxTaskApi(targetTask.value.id, reason)
      ElMessage.success('任务已取消')
    }
    else if (mode.value === 'batch' && batchIds.value.length > 0) {
      await batchCancelOutboxTasksApi({ ids: batchIds.value, reason })
      ElMessage.success('批量取消完成')
    }
    visible.value = false
    emit('cancelled')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ openSingle, openBatch })
</script>

<style scoped>
.cancel-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
</style>
