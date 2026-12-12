<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）多项目商机新建与阶段推进弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    :title="editingId ? '推进商机与更新下一步' : '新建采购项目商机'"
    width="540px"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
      <el-form-item label="采购项目名称" prop="title">
        <el-input v-model="form.title" placeholder="例如：2026 Q1 5-Axis CNC 产线采购" />
      </el-form-item>
      <el-form-item v-if="!editingId" label="所属客户" prop="accountId">
        <el-select v-model="form.accountId" filterable placeholder="请选择客户公司" style="width: 100%">
          <el-option
            v-for="acc in accounts"
            :key="acc.id"
            :label="`${acc.companyName} (${acc.accountNo})`"
            :value="acc.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item v-if="!editingId" label="来源站点" prop="originSiteId">
        <el-select v-model="form.originSiteId" placeholder="请选择承接独立站" style="width: 100%">
          <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="editingId" label="推进阶段" prop="stage">
        <el-select v-model="form.stage" style="width: 100%">
          <el-option
            v-for="item in CRM_OPPORTUNITY_STAGE_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-row :gutter="12">
        <el-col :span="14">
          <el-form-item label="预估金额">
            <el-input-number v-model="form.estimatedAmount" :min="0" :precision="2" style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="10">
          <el-form-item label="币种" label-width="60px">
            <el-input v-model="form.currency" placeholder="USD" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="下一步计划">
        <el-input v-model="form.nextStep" placeholder="例如：发送正式 PI 报价并确认交期" />
      </el-form-item>
      <el-form-item v-if="editingId && form.stage === CRM_OPPORTUNITY_STAGE.LOST" label="丢单原因">
        <el-input v-model="form.lostReason" type="textarea" :rows="2" placeholder="请填写丢单具体原因" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { CrmAccountVO, CrmOpportunityStage, CrmOpportunityVO } from '@/api/crm/account'
import {
  CRM_OPPORTUNITY_STAGE,
  CRM_OPPORTUNITY_STAGE_OPTIONS,
  createOpportunityApi,
  updateOpportunityApi,
} from '@/api/crm/account'

defineOptions({ name: 'OpportunitySaveDialog' })

const props = defineProps<{
  accounts: CrmAccountVO[]
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)
const formRef = ref<FormInstance>()

const form = reactive({
  title: '',
  accountId: '',
  originSiteId: '',
  stage: CRM_OPPORTUNITY_STAGE.NEW as CrmOpportunityStage,
  estimatedAmount: 0,
  currency: 'USD',
  nextStep: '',
  lostReason: '',
})

const rules: FormRules = {
  title: [{ required: true, message: '请输入采购项目名称', trigger: 'blur' }],
  accountId: [{ required: true, message: '请选择所属客户', trigger: 'change' }],
  originSiteId: [{ required: true, message: '请选择来源站点', trigger: 'change' }],
}

function openCreate(defaultAccountId?: string): void {
  editingId.value = null
  form.title = ''
  form.accountId = defaultAccountId ?? ''
  form.originSiteId = props.sites[0]?.id ?? ''
  form.stage = CRM_OPPORTUNITY_STAGE.NEW
  form.estimatedAmount = 0
  form.currency = 'USD'
  form.nextStep = ''
  form.lostReason = ''
  visible.value = true
}

function openEdit(opp: CrmOpportunityVO): void {
  editingId.value = opp.id
  form.title = opp.title
  form.accountId = opp.accountId ?? ''
  form.originSiteId = opp.originSiteId
  form.stage = opp.stage
  form.estimatedAmount = Number(opp.estimatedAmount ?? 0)
  form.currency = opp.currency || 'USD'
  form.nextStep = opp.nextStep ?? ''
  form.lostReason = opp.lostReason ?? ''
  visible.value = true
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  saving.value = true
  try {
    if (editingId.value) {
      await updateOpportunityApi(editingId.value, {
        title: form.title.trim(),
        stage: form.stage,
        estimatedAmount: form.estimatedAmount || undefined,
        currency: form.currency.trim() || 'USD',
        nextStep: form.nextStep.trim() || undefined,
        lostReason: form.stage === CRM_OPPORTUNITY_STAGE.LOST ? form.lostReason.trim() || undefined : undefined,
      })
      ElMessage.success('商机阶段已更新')
    }
    else {
      await createOpportunityApi({
        title: form.title.trim(),
        accountId: form.accountId,
        originSiteId: form.originSiteId,
        estimatedAmount: form.estimatedAmount || undefined,
        currency: form.currency.trim() || 'USD',
        nextStep: form.nextStep.trim() || undefined,
      })
      ElMessage.success('已新建采购项目商机')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    saving.value = false
  }
}

defineExpose({ openCreate, openEdit })
</script>
