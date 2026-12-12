<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户经营（CRM Lifecycle）从历史订单或推荐任务发起复购商机并固化双口径归因弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="发起复购商机（原单来源只读保护）"
    width="540px"
    destroy-on-close
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="双口径归因保护"
      description="系统将基于同一客户公司与联系人新建独立复购商机并写入 crm_repurchase_attribution，原历史订单获客渠道字段永久只读不被覆盖。"
      class="dialog-alert"
    />

    <el-form ref="formRef" :model="form" :rules="rules" label-width="115px">
      <el-form-item label="复购商机名称" prop="title">
        <el-input v-model="form.title" placeholder="例如：耗材刀片季度复购订单" />
      </el-form-item>
      <el-form-item label="承接站点" prop="activeSiteId">
        <el-select v-model="form.activeSiteId" placeholder="请选择承接复购的独立站" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="关联原订单 ID" prop="originOrderId">
        <el-input v-model="form.originOrderId" placeholder="请输入历史已交付订单 UUID" />
      </el-form-item>
      <el-form-item v-if="form.originRecommendationId" label="关联推荐记录">
        <el-input :model-value="form.originRecommendationId" disabled />
      </el-form-item>
      <el-row :gutter="12">
        <el-col :span="14">
          <el-form-item label="预估复购金额">
            <el-input-number v-model="form.estimatedAmount" :min="0" :precision="2" style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="10">
          <el-form-item label="币种" label-width="60px">
            <el-input v-model="form.currency" placeholder="USD" />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确认创建并归因
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import {
  createRepurchaseOpportunityApi,
  getRepurchaseAttributionLabel,
} from '@/api/crm/lifecycle'

defineOptions({ name: 'RepurchaseOpportunityDialog' })

const props = defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ created: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  accountId: '',
  contactId: '',
  originOrderId: '',
  originRecommendationId: '',
  activeSiteId: '',
  title: '',
  estimatedAmount: 0,
  currency: 'USD',
})

const rules: FormRules = {
  title: [{ required: true, message: '请输入复购商机名称', trigger: 'blur' }],
  activeSiteId: [{ required: true, message: '请选择承接站点', trigger: 'change' }],
  originOrderId: [{ required: true, message: '请输入关联原订单 ID', trigger: 'blur' }],
}

function open(params: {
  accountId: string
  contactId?: string
  originOrderId?: string
  originRecommendationId?: string
  activeSiteId?: string
  defaultTitle?: string
}): void {
  form.accountId = params.accountId
  form.contactId = params.contactId ?? ''
  form.originOrderId = params.originOrderId ?? ''
  form.originRecommendationId = params.originRecommendationId ?? ''
  form.activeSiteId = params.activeSiteId || props.sites[0]?.id || ''
  form.title = params.defaultTitle ?? ''
  form.estimatedAmount = 0
  form.currency = 'USD'
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const res = await createRepurchaseOpportunityApi({
      accountId: form.accountId,
      contactId: form.contactId || undefined,
      originOrderId: form.originOrderId.trim(),
      originRecommendationId: form.originRecommendationId || undefined,
      activeSiteId: form.activeSiteId,
      title: form.title.trim(),
      estimatedAmount: form.estimatedAmount || undefined,
      currency: form.currency.trim() || 'USD',
    })
    ElMessage.success(`已创建复购商机（归因口径：${getRepurchaseAttributionLabel(res.attributionKind)}）`)
    visible.value = false
    emit('created')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.dialog-alert {
  margin-bottom: 14px;
}
</style>
