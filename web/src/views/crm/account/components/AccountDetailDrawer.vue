<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）客户详情与完整活动时间线抽屉（含联系人、多项目商机推进与丢单重开）
-->
<template>
  <el-drawer
    v-model="visible"
    :title="detail ? `客户详情：${detail.companyName}` : '客户详情'"
    size="780px"
    destroy-on-close
  >
    <div v-loading="loading" class="detail-wrap">
      <el-descriptions v-if="detail" :column="2" border size="small">
        <el-descriptions-item label="客户编号">
          {{ detail.accountNo }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getAccountStatusMeta(detail.status).tagType" size="small">
            {{ getAccountStatusMeta(detail.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="国家代码">
          {{ detail.countryCode || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="企业邮箱域名">
          {{ detail.emailDomain || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="主负责人">
          {{ detail.ownerName || '未分配' }}
        </el-descriptions-item>
        <el-descriptions-item label="首建来源站点">
          {{ detail.primarySiteName || detail.primarySiteId || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="客户分层">
          <el-tag :type="getCustomerTierMeta(detail.customerTier).tagType" size="small">
            {{ getCustomerTierMeta(detail.customerTier).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="所属行业">
          {{ detail.industry || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="客户标签" :span="2">
          <div v-if="detail.tags?.length" class="tag-list">
            <el-tag
              v-for="tag in detail.tags"
              :key="tag"
              size="small"
              type="primary"
              effect="plain"
            >
              {{ tag }}
            </el-tag>
          </div>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item v-if="detail.aiProfileSummary" label="AI 企业画像" :span="2">
          <div class="profile-summary">
            {{ detail.aiProfileSummary }}
          </div>
        </el-descriptions-item>
      </el-descriptions>

      <div v-if="detail" class="section-block">
        <CrmContactManager
          :account-id="detail.id"
          :contacts="detail.contacts || []"
          @changed="handleChildUpdated"
        />
      </div>

      <div v-if="detail" class="section-block">
        <div class="section-header">
          <h4 class="section-title">
            多项目商机（一客多项目）
          </h4>
          <el-button
            v-hasPermi="'crm:opportunity:create'"
            type="primary"
            size="small"
            @click="$emit('createOpportunity', detail.id)"
          >
            新增采购项目
          </el-button>
        </div>
        <N1Table
          persist-key="CrmAccount:opportunities"
          :columns="oppColumns"
          :data="detail.opportunities || []"
        >
          <template #stage="{ row }">
            <el-tag :type="getOpportunityStageMeta(row.stage).tagType" size="small">
              {{ getOpportunityStageMeta(row.stage).label }}
            </el-tag>
          </template>
          <template #action="{ row }">
            <el-button
              v-hasPermi="'crm:opportunity:update'"
              link
              type="primary"
              @click="$emit('editOpportunity', row)"
            >
              推进
            </el-button>
            <el-button
              v-if="canReopenOpportunity(row.stage)"
              v-hasPermi="'crm:opportunity:reopen'"
              link
              type="warning"
              @click="handleReopen(row)"
            >
              重开
            </el-button>
          </template>
        </N1Table>
      </div>

      <div v-if="detail" class="section-block">
        <CrmFollowUpForm
          :account-id="detail.id"
          @saved="handleChildUpdated"
        />
      </div>

      <div v-if="detail" class="section-block">
        <h4 class="section-title">
          客户活动时间线（不可篡改审计轨迹）
        </h4>
        <div v-if="!detail.activities?.length" class="empty-tip">
          暂无活动记录
        </div>
        <el-timeline v-else>
          <el-timeline-item
            v-for="act in detail.activities"
            :key="act.id"
            :timestamp="formatDateTime(act.occurredAt)"
            placement="top"
          >
            <div class="timeline-card">
              <div class="timeline-head">
                <el-tag size="small" type="info">
                  {{ act.activityType }}
                </el-tag>
                <span class="timeline-actor">{{ act.actorName || (act.actorId?'销售人员':'系统') }}</span>
              </div>
              <div class="timeline-summary">
                {{ act.summary }}
              </div>
            </div>
          </el-timeline-item>
        </el-timeline>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref } from 'vue'

import type { CrmAccountDetailVO, CrmOpportunityVO } from '@/api/crm/account'
import {
  canReopenOpportunity,
  getAccountDetailApi,
  getAccountStatusMeta,
  getCustomerTierMeta,
  getOpportunityStageMeta,
  reopenOpportunityApi,
} from '@/api/crm/account'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter, formatDateTime } from '@/utils/format'
import CrmContactManager from '@/views/crm/components/CrmContactManager.vue'
import CrmFollowUpForm from '@/views/crm/components/CrmFollowUpForm.vue'

defineOptions({ name: 'AccountDetailDrawer' })

const emit = defineEmits<{
  createOpportunity: [accountId: string]
  editOpportunity: [opportunity: CrmOpportunityVO]
  updated: []
}>()

const oppColumns: N1TableColumn[] = [
  { field: 'oppNo', title: '商机编号', minWidth: 140 },
  { field: 'title', title: '项目名称', minWidth: 160 },
  { field: 'originSiteName', title: '来源站点', minWidth: 120 },
  { field: 'stage', title: '阶段', width: 100, slot: 'stage' },
  { field: 'estimatedAmount', title: '预估金额', width: 110, align: 'right' },
  { field: 'firstResponseAt', title: '可核实首复', minWidth: 160, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 120, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const detail = ref<CrmAccountDetailVO | null>(null)

async function open(accountId: string): Promise<void> {
  visible.value = true
  loading.value = true
  try {
    detail.value = await getAccountDetailApi(accountId)
  }
  finally {
    loading.value = false
  }
}

async function refresh(): Promise<void> {
  if (detail.value && visible.value) {
    detail.value = await getAccountDetailApi(detail.value.id)
  }
}

async function handleChildUpdated(): Promise<void> {
  await refresh()
  emit('updated')
}

async function handleReopen(opp: CrmOpportunityVO): Promise<void> {
  const promptResult = await ElMessageBox.prompt(
    `请输入重开已丢单商机「${opp.oppNo}」的原因`,
    '丢单重开',
    { inputPlaceholder: '例如：客户重新启动年度预算采购' },
  ).catch(() => null)
  if (!promptResult || !promptResult.value?.trim()) {
    return
  }
  await reopenOpportunityApi(opp.id, { reason: promptResult.value.trim() })
  ElMessage.success('已重开商机至需求确认阶段')
  await refresh()
  emit('updated')
}

defineExpose({ open, refresh })
</script>

<style scoped>
.detail-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.empty-tip {
  font-size: 13px;
  color: var(--n1-text-3);
}

.timeline-card {
  padding: 8px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.timeline-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.timeline-actor {
  font-size: 12px;
  color: var(--n1-text-2);
}

.timeline-summary {
  font-size: 13px;
  color: var(--n1-text-1);
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.profile-summary {
  white-space: pre-wrap;
  font-size: 13px;
  color: var(--n1-text-1);
}
</style>
