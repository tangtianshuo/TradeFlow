<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 员工卡新建/编辑弹窗：基本信息 + 授权清单（可选权限点 = 当前操作者的权限全集，delegation 语义）
-->
<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? '编辑 AI 员工' : '新增 AI 员工'"
    width="640px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" label-width="96px">
      <el-form-item label="员工名称" prop="name" required>
        <el-input v-model="form.name" placeholder="如：询盘分诊员" maxlength="60" />
      </el-form-item>
      <el-form-item label="职责描述">
        <el-input
          v-model="form.roleDesc"
          type="textarea"
          :rows="3"
          placeholder="注入 AI 的人设与工作边界说明"
          maxlength="300"
        />
      </el-form-item>
      <el-form-item v-if="!isEdit" label="主人" prop="ownerUserId" required>
        <el-select v-model="form.ownerUserId" filterable placeholder="选择主人用户" style="width: 100%">
          <el-option
            v-for="user in ownerOptions"
            :key="user.id"
            :label="user.nickname"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="绑定模型">
        <el-select
          v-model="form.modelProviderId"
          clearable
          placeholder="留空 = 自动使用默认启用模型"
          style="width: 100%"
        >
          <el-option
            v-for="provider in providerOptions"
            :key="provider.id"
            :label="`${provider.name}（${provider.modelName}${provider.isDefault ? ' · 默认' : ''}）`"
            :value="provider.id"
          />
        </el-select>
        <span class="form-tip">可为不同员工指定不同模型配置（如 DeepSeek-V4.1-Flash）</span>
      </el-form-item>
      <el-form-item label="月度预算">
        <el-input-number
          v-model="form.monthlyBudget"
          :min="0"
          :precision="2"
          :step="10"
          placeholder="空 = 不限"
          style="width: 200px"
        />
        <span class="form-tip">元；超限自动熔断，空为不限</span>
      </el-form-item>
      <el-form-item label="启用">
        <el-switch v-model="form.status" />
      </el-form-item>
      <el-form-item label="代码执行">
        <el-switch v-model="form.enableCodeExec" />
        <span class="form-tip">开启后员工可起草脚本，经沙箱执行；每次执行前脚本全文须主人审批</span>
      </el-form-item>
      <el-form-item label="任务编排">
        <el-switch v-model="form.enableTaskOrchestration" />
        <span class="form-tip">开启后长程任务自动分解为子任务树串行执行，全部完成后汇总结论（每个子任务仍走完整审批门禁）</span>
      </el-form-item>
      <el-form-item label="授权清单">
        <el-select
          v-model="form.permissionCodes"
          multiple
          filterable
          placeholder="从当前操作者权限中选择（不可超出）"
          style="width: 100%"
        >
          <el-option
            v-for="point in permissionOptions"
            :key="point.code"
            :label="`${point.label}（${point.code}）`"
            :value="point.code"
          />
        </el-select>
        <span class="form-tip">授权必须为主人权限的子集；AI 服务账号与专属角色随员工卡自动维护</span>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确定
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import { createAiWorkerApi, getAiWorkerDetailApi, grantAiWorkerApi, updateAiWorkerApi } from '@/api/ai/worker'
import { getAiProviderListApi, type GrowthAiProviderVO } from '@/api/growth/ai-draft'
import { getUserPage } from '@/api/system/user'
import { useAuthStore } from '@/stores/auth'

const emit = defineEmits<{ saved: [] }>()

const authStore = useAuthStore()
const visible = ref(false)
const submitting = ref(false)
const isEdit = ref(false)
const editId = ref<string | null>(null)
const formRef = ref<FormInstance>()
const ownerOptions = ref<{ id: string, nickname: string }[]>([])
const providerOptions = ref<GrowthAiProviderVO[]>([])
/** 原始授权清单（编辑时判断是否需要重绑） */
const originalCodes = ref<string[]>([])

const form = reactive({
  name: '',
  roleDesc: '',
  ownerUserId: '',
  modelProviderId: '' as string,
  monthlyBudget: undefined as number | undefined,
  status: true,
  enableCodeExec: false,
  enableTaskOrchestration: false,
  permissionCodes: [] as string[],
})

/**
 * 可选权限点 = 当前操作者的权限全集（delegation：授予不可超出自身权限）
 */
const permissionOptions = computed(() => {
  return authStore.permissions.map((code) => {
    const tail = code.split(':').slice(1).join(':')
    return { code, label: tail || code }
  })
})

function open(id?: string): void {
  isEdit.value = !!id
  editId.value = id ?? null
  form.name = ''
  form.roleDesc = ''
  form.ownerUserId = ''
  form.modelProviderId = ''
  form.monthlyBudget = undefined
  form.status = true
  form.enableCodeExec = false
  form.enableTaskOrchestration = false
  form.permissionCodes = []
  originalCodes.value = []
  visible.value = true
  void loadOwners()
  void loadProviders()
  if (id)
    void loadDetail(id)
}

async function loadOwners(): Promise<void> {
  const result = await getUserPage({ pageNo: 1, pageSize: 100, status: true })
  ownerOptions.value = result.list.map(user => ({ id: user.id, nickname: user.nickname }))
}

async function loadProviders(): Promise<void> {
  const list = await getAiProviderListApi().catch(() => [])
  providerOptions.value = list.filter(item => item.status === 1)
}

async function loadDetail(id: string): Promise<void> {
  const detail = await getAiWorkerDetailApi(id)
  form.name = detail.name
  form.roleDesc = detail.roleDesc
  form.modelProviderId = detail.modelProviderId ?? ''
  form.monthlyBudget = detail.monthlyBudget ?? undefined
  form.status = detail.status
  form.enableCodeExec = detail.enableCodeExec
  form.enableTaskOrchestration = detail.enableTaskOrchestration
  form.permissionCodes = [...detail.grantedCodes]
  originalCodes.value = [...detail.grantedCodes]
}

async function handleSubmit(): Promise<void> {
  await formRef.value?.validate().catch(() => Promise.reject(new Error('校验未通过')))
  if (!form.name.trim()) {
    ElMessage.warning('请填写员工名称')
    return
  }
  submitting.value = true
  try {
    if (isEdit.value && editId.value) {
      await updateAiWorkerApi(editId.value, {
        name: form.name.trim(),
        roleDesc: form.roleDesc,
        modelProviderId: form.modelProviderId || null,
        monthlyBudget: form.monthlyBudget ?? null,
        status: form.status,
        enableCodeExec: form.enableCodeExec,
        enableTaskOrchestration: form.enableTaskOrchestration,
      })
      // 授权清单变化时全量重绑
      const changed = form.permissionCodes.length !== originalCodes.value.length
        || form.permissionCodes.some(code => !originalCodes.value.includes(code))
      if (changed) {
        await grantAiWorkerApi(editId.value, form.permissionCodes)
      }
      ElMessage.success('已保存')
    }
    else {
      await createAiWorkerApi({
        name: form.name.trim(),
        roleDesc: form.roleDesc,
        ownerUserId: form.ownerUserId,
        modelProviderId: form.modelProviderId || null,
        monthlyBudget: form.monthlyBudget ?? null,
        enableCodeExec: form.enableCodeExec,
        enableTaskOrchestration: form.enableTaskOrchestration,
        permissionCodes: form.permissionCodes,
      })
      ElMessage.success('已创建（服务账号与专属角色已联动建立）')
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

<style scoped>
.form-tip {
  margin-left: 8px;
  font-size: 12px;
  color: var(--n1-text-secondary);
}
</style>
