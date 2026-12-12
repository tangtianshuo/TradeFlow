<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）去重匹配与跨站撞单争议裁决弹窗
-->
<template>
  <el-dialog
    v-model="visible"
    title="去重匹配与跨站撞单裁决"
    width="820px"
    destroy-on-close
  >
    <N1Table
      persist-key="CrmInquiry:matchReviews"
      :columns="columns"
      :data="reviews"
      :loading="loading"
    >
      <template #reviewType="{ row }">
        <el-tag :type="getMatchReviewTypeMeta(row.reviewType).tagType" size="small">
          {{ getMatchReviewTypeMeta(row.reviewType).label }}
        </el-tag>
      </template>
      <template #status="{ row }">
        <el-tag :type="getMatchReviewStatusMeta(row.status).tagType" size="small">
          {{ getMatchReviewStatusMeta(row.status).label }}
        </el-tag>
      </template>
      <template #action="{ row }">
        <el-button
          v-if="row.status === 0"
          link
          type="primary"
          @click="selectReview(row)"
        >
          进入裁决
        </el-button>
      </template>
    </N1Table>

    <div v-if="activeReview" class="resolve-panel">
      <h4 class="resolve-title">
        裁决询盘：{{ activeReview.inquiryNo || activeReview.inquiryId }}
      </h4>

      <div v-if="activeReview.candidates?.length" class="candidate-list">
        <div
          v-for="cand in activeReview.candidates"
          :key="cand.accountId || cand.contactId || Math.random()"
          class="candidate-card"
        >
          <div><strong>客户公司：</strong>{{ cand.companyName || '（跨站受限脱敏）' }}</div>
          <div><strong>所属站点：</strong>{{ cand.siteName || '-' }} | <strong>负责人：</strong>{{ cand.ownerName || '-' }}</div>
          <div><strong>联系人：</strong>{{ cand.contactName || '-' }} ({{ cand.contactEmail || '-' }})</div>
        </div>
      </div>

      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item label="裁决动作" prop="action">
          <el-radio-group v-model="form.action">
            <el-radio value="MERGE">
              归并至既有客户
            </el-radio>
            <el-radio value="CREATE_NEW">
              建为独立新客户/商机
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="form.action === 'MERGE'" label="目标客户">
          <el-select v-model="form.targetAccountId" placeholder="请选择归并目标客户" style="width: 100%">
            <el-option
              v-for="cand in activeReview.candidates || []"
              :key="cand.accountId || ''"
              :label="`${cand.companyName || cand.accountId} (${cand.ownerName || '未分配'})`"
              :value="cand.accountId || ''"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="指定负责人">
          <el-select
            v-model="form.ownerId"
            filterable
            clearable
            placeholder="可选，指定负责销售"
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
        <el-form-item label="裁决原因" prop="decisionNote">
          <el-input
            v-model="form.decisionNote"
            type="textarea"
            :rows="2"
            placeholder="必填，记录归并或拆分理由（写入审计时间线）"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="resolving" @click="handleResolve">
            确认提交裁决
          </el-button>
        </el-form-item>
      </el-form>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'

import type { CrmMatchReviewVO } from '@/api/crm/inquiry'
import {
  getMatchReviewPageApi,
  getMatchReviewStatusMeta,
  getMatchReviewTypeMeta,
  resolveMatchReviewApi,
} from '@/api/crm/inquiry'
import type { UserVO } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'MatchReviewDialog' })

defineProps<{
  users: UserVO[]
}>()

const emit = defineEmits<{ resolved: [] }>()

const columns: N1TableColumn[] = [
  { field: 'inquiryNo', title: '询盘编号', minWidth: 150 },
  { field: 'siteName', title: '来源站点', minWidth: 120 },
  { field: 'reviewType', title: '争议类型', width: 130, slot: 'reviewType' },
  { field: 'status', title: '状态', width: 100, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 100, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const resolving = ref(false)
const reviews = ref<CrmMatchReviewVO[]>([])
const activeReview = ref<CrmMatchReviewVO | null>(null)
const formRef = ref<FormInstance>()

const form = reactive<{
  action: 'MERGE' | 'CREATE_NEW'
  targetAccountId: string
  ownerId: string
  decisionNote: string
}>({
  action: 'MERGE',
  targetAccountId: '',
  ownerId: '',
  decisionNote: '',
})

const rules: FormRules = {
  action: [{ required: true, message: '请选择裁决动作', trigger: 'change' }],
  decisionNote: [{ required: true, message: '请填写裁决原因', trigger: 'blur' }],
}

async function open(highlightInquiryId?: string): Promise<void> {
  visible.value = true
  activeReview.value = null
  await loadReviews(highlightInquiryId)
}

async function loadReviews(highlightInquiryId?: string): Promise<void> {
  loading.value = true
  try {
    const page = await getMatchReviewPageApi({ pageNo: 1, pageSize: 50 })
    reviews.value = page.list
    if (highlightInquiryId) {
      const target = page.list.find(r => r.inquiryId === highlightInquiryId && r.status === 0)
      if (target) {
        selectReview(target)
      }
    }
  }
  finally {
    loading.value = false
  }
}

function selectReview(row: CrmMatchReviewVO): void {
  activeReview.value = row
  form.action = 'MERGE'
  form.targetAccountId = row.candidates?.[0]?.accountId ?? row.candidateAccountIds?.[0] ?? ''
  form.ownerId = row.candidates?.[0]?.ownerId ?? ''
  form.decisionNote = ''
}

async function handleResolve(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid || !activeReview.value) {
    return
  }
  resolving.value = true
  try {
    await resolveMatchReviewApi(activeReview.value.id, {
      action: form.action,
      targetAccountId: form.action === 'MERGE' ? form.targetAccountId || undefined : undefined,
      ownerId: form.ownerId || undefined,
      decisionNote: form.decisionNote.trim(),
    })
    ElMessage.success('已完成去重与跨站争议裁决')
    activeReview.value = null
    await loadReviews()
    emit('resolved')
  }
  finally {
    resolving.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.resolve-panel {
  margin-top: 16px;
  padding: 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
}

.resolve-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.candidate-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}

.candidate-card {
  padding: 8px 10px;
  font-size: 12px;
  color: var(--n1-text-2);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}
</style>
