<!--
  作者: Void
  创建: 2026-12-11

  描述: 推广活动新增 / 编辑弹窗：配置站点范围、活动编码、投放渠道、预算、起止时间与状态
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? `编辑推广活动 — ${form.code}` : '新建推广活动'"
    width="620px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="105px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="活动编码" prop="code">
            <el-input
              v-model="form.code"
              placeholder="如 cmp-2026-q4-cnc"
              maxlength="64"
              :disabled="!!form.id"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="活动名称" prop="name">
            <el-input v-model="form.name" placeholder="如 Q4 北美 Google Ads" maxlength="120" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="所属站点">
            <el-select
              v-model="form.siteId"
              clearable
              placeholder="留空表示跨站全局活动"
              style="width: 100%"
            >
              <el-option
                v-for="site in sites"
                :key="site.id"
                :label="`${site.name} (${site.code})`"
                :value="site.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="投放渠道" prop="channel">
            <el-select v-model="form.channel" style="width: 100%">
              <el-option
                v-for="item in GROWTH_CHANNEL_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="8">
          <el-form-item label="预算金额">
            <el-input-number
              v-model="form.budgetAmount"
              :min="0"
              :precision="2"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="预算币种">
            <el-input v-model="form.budgetCurrency" placeholder="USD" maxlength="8" />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="活动状态">
            <el-select v-model="form.status" style="width: 100%">
              <el-option
                v-for="item in GROWTH_CAMPAIGN_STATUS_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="起止日期">
        <el-date-picker
          v-model="dateRange"
          type="datetimerange"
          value-format="x"
          range-separator="至"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
          style="width: 100%"
        />
      </el-form-item>

      <el-form-item label="活动备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="2"
          placeholder="可选投放说明"
          maxlength="500"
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

import type { CmsSiteVO } from '@/api/cms/site'
import type { GrowthCampaignStatus, GrowthCampaignVO } from '@/api/growth/campaign'
import {
  GROWTH_CAMPAIGN_STATUS,
  GROWTH_CAMPAIGN_STATUS_OPTIONS,
  GROWTH_CHANNEL_OPTIONS,
  createCampaignApi,
  updateCampaignApi,
} from '@/api/growth/campaign'

defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()
const dateRange = ref<[string, string] | null>(null)

const form = reactive({
  id: undefined as string | undefined,
  code: '',
  name: '',
  siteId: null as string | null,
  channel: 'google_ads',
  budgetAmount: 0 as number | undefined,
  budgetCurrency: 'USD',
  status: GROWTH_CAMPAIGN_STATUS.ACTIVE as GrowthCampaignStatus,
  remark: '',
})

const rules: FormRules = {
  code: [{ required: true, message: '请输入活动编码', trigger: 'blur' }],
  name: [{ required: true, message: '请输入活动名称', trigger: 'blur' }],
  channel: [{ required: true, message: '请选择投放渠道', trigger: 'change' }],
}

function open(campaign?: GrowthCampaignVO): void {
  visible.value = true
  if (campaign) {
    form.id = campaign.id
    form.code = campaign.code
    form.name = campaign.name
    form.siteId = campaign.siteId
    form.channel = campaign.channel
    form.budgetAmount = campaign.budgetAmount != null ? Number(campaign.budgetAmount) : undefined
    form.budgetCurrency = campaign.budgetCurrency || 'USD'
    form.status = campaign.status
    form.remark = campaign.remark ?? ''
    dateRange.value =
      campaign.startAt && campaign.endAt
        ? [String(campaign.startAt), String(campaign.endAt)]
        : null
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.code = ''
  form.name = ''
  form.siteId = null
  form.channel = 'google_ads'
  form.budgetAmount = 0
  form.budgetCurrency = 'USD'
  form.status = GROWTH_CAMPAIGN_STATUS.ACTIVE
  form.remark = ''
  dateRange.value = null
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const startAt = dateRange.value?.[0] ? Number(dateRange.value[0]) : null
    const endAt = dateRange.value?.[1] ? Number(dateRange.value[1]) : null
    const common = {
      siteId: form.siteId || null,
      name: form.name.trim(),
      channel: form.channel,
      budgetAmount: form.budgetAmount ?? null,
      budgetCurrency: form.budgetCurrency.trim() || 'USD',
      startAt,
      endAt,
      status: form.status,
      remark: form.remark.trim() || undefined,
    }
    if (form.id) {
      await updateCampaignApi(form.id, common)
      ElMessage.success('推广活动已更新')
    }
    else {
      await createCampaignApi({
        code: form.code.trim(),
        ...common,
      })
      ElMessage.success('推广活动创建成功')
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
