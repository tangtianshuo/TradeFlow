<!--
  作者: Void
  创建: 2026-12-25

  描述: CRM 共享人工跟进小记表单组件：支持 WhatsApp/电话/邮件外部沟通/会面/备注登记，可选推进商机阶段与设置下次跟进提醒
-->
<template>
  <div class="follow-up-box">
    <h4 class="section-title">
      登记人工跟进小记
    </h4>
    <el-form :model="form" label-width="92px" size="small">
      <el-row :gutter="12">
        <el-col :span="8">
          <el-form-item label="跟进渠道">
            <el-select v-model="form.channel" style="width: 100%">
              <el-option
                v-for="item in CRM_FOLLOW_UP_CHANNEL_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="推进阶段">
            <el-select
              v-model="form.advanceStage"
              clearable
              placeholder="保持当前阶段"
              style="width: 100%"
            >
              <el-option
                v-for="item in CRM_OPPORTUNITY_STAGE_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="下次跟进">
            <el-date-picker
              v-model="form.nextFollowAt"
              type="datetime"
              placeholder="自动生成提醒待办"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item v-if="form.advanceStage === CRM_OPPORTUNITY_STAGE.LOST" label="丢单原因">
        <el-input
          v-model="form.lostReason"
          placeholder="例如：目标价低于成本 / 客户项目取消"
          maxlength="255"
        />
      </el-form-item>

      <el-form-item label="跟进内容">
        <el-input
          v-model="form.content"
          type="textarea"
          :rows="3"
          placeholder="记录与买家的沟通要点、报价反馈或样品需求..."
          maxlength="5000"
          show-word-limit
        />
      </el-form-item>

      <el-form-item label="下一步计划">
        <div class="submit-row">
          <el-input
            v-model="form.nextStep"
            placeholder="可选：例如下周二发送打样快递单号"
            maxlength="255"
          />
          <el-button
            v-hasPermi="'crm:opportunity:update'"
            type="primary"
            :loading="submitting"
            @click="handleSubmit"
          >
            保存跟进记录
          </el-button>
        </div>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmFollowUpChannel, CrmOpportunityStage } from '@/api/crm/account'
import {
  CRM_FOLLOW_UP_CHANNEL,
  CRM_FOLLOW_UP_CHANNEL_OPTIONS,
  CRM_OPPORTUNITY_STAGE,
  CRM_OPPORTUNITY_STAGE_OPTIONS,
  createFollowUpApi,
} from '@/api/crm/account'

defineOptions({ name: 'CrmFollowUpForm' })

const props = defineProps<{
  inquiryId?: string | null
  opportunityId?: string | null
  accountId?: string | null
}>()

const emit = defineEmits<{
  saved: []
}>()

const submitting = ref(false)
const form = reactive({
  channel: CRM_FOLLOW_UP_CHANNEL.WHATSAPP as CrmFollowUpChannel,
  content: '',
  nextStep: '',
  nextFollowAt: null as Date | string | null,
  advanceStage: undefined as CrmOpportunityStage | undefined,
  lostReason: '',
})

async function handleSubmit(): Promise<void> {
  const content = form.content.trim()
  if (!content) {
    ElMessage.warning('请先填写跟进内容')
    return
  }
  if (!props.inquiryId && !props.opportunityId && !props.accountId) {
    ElMessage.warning('缺少关联的询盘、商机或客户标识')
    return
  }

  let nextFollowAtIso: string | undefined
  if (form.nextFollowAt instanceof Date) {
    nextFollowAtIso = form.nextFollowAt.toISOString()
  }
  else if (typeof form.nextFollowAt === 'string' && form.nextFollowAt.trim()) {
    nextFollowAtIso = new Date(form.nextFollowAt).toISOString()
  }

  submitting.value = true
  try {
    await createFollowUpApi({
      inquiryId: props.inquiryId || undefined,
      opportunityId: props.opportunityId || undefined,
      accountId: props.accountId || undefined,
      channel: form.channel,
      content,
      nextStep: form.nextStep.trim() || undefined,
      nextFollowAt: nextFollowAtIso,
      advanceStage: form.advanceStage,
      lostReason: form.advanceStage === CRM_OPPORTUNITY_STAGE.LOST
        ? form.lostReason.trim() || undefined
        : undefined,
    })
    ElMessage.success('跟进小记已保存')
    form.content = ''
    form.nextStep = ''
    form.nextFollowAt = null
    form.advanceStage = undefined
    form.lostReason = ''
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.follow-up-box {
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.section-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.submit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
</style>
