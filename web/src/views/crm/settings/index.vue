<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）分单规则、工作日历与 SLA 配置及员工离职一键交接向导页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="单人 + AI 投产配置与联检" name="soloAi">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item>
              <el-button type="primary" :loading="intakeLoading" @click="loadIntakePolicies">
                刷新联检状态
              </el-button>
              <el-button
                v-hasPermi="'crm:routing:manage'"
                type="success"
                :loading="bootstrappingAi"
                @click="handleBootstrapAiWorker"
              >
                一键初始化 AI 外贸跟单专员
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="分单规则配置" name="routing">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item>
              <el-button type="primary" @click="loadRoutingRules">
                刷新规则
              </el-button>
              <el-button
                v-hasPermi="'crm:routing:manage'"
                type="success"
                @click="addRoutingRule"
              >
                新增分单规则
              </el-button>
              <el-button
                v-hasPermi="'crm:routing:manage'"
                type="primary"
                :loading="savingRouting"
                @click="handleSaveRoutingRules"
              >
                保存全部规则
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="工作日历与 SLA 配置" name="sla">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="配置站点">
              <el-select
                v-model="selectedSlaSiteId"
                placeholder="请选择站点"
                style="width: 220px"
                @change="selectSlaSite"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="loadSlaPolicies">
                刷新策略
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="离职一键交接向导" name="handover">
          <el-alert
            type="warning"
            :closable="false"
            show-icon
            title="离职即时失权与全量转移"
            description="执行交接将在同一事务内停用离职员工账号（旧 JWT 下次请求立即拦截），并批量转移名下客户公司、商机、开放待办及授权邮件线程访问权。"
          />
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <div v-if="activeTab === 'soloAi'" v-loading="intakeLoading" class="solo-ai-grid">
      <el-empty v-if="!intakePolicies.length && !intakeLoading" description="暂无可配置的独立站" />
      <el-card v-for="policy in intakePolicies" :key="policy.siteId" class="site-policy-card">
        <template #header>
          <div class="site-card-head">
            <div class="site-title-group">
              <span class="site-name">{{ policy.siteName }}</span>
              <el-tag size="small" type="info">
                {{ policy.siteCode }}
              </el-tag>
              <el-tag :type="policy.readiness.allReady ? 'success' : 'warning'" size="small">
                {{ policy.readiness.allReady ? '四维投产就绪' : '存在待配置项' }}
              </el-tag>
            </div>
            <el-button
              v-hasPermi="'crm:routing:manage'"
              type="primary"
              size="small"
              :loading="savingSitePolicyId === policy.siteId"
              @click="handleSaveSitePolicy(policy)"
            >
              保存该站策略
            </el-button>
          </div>
        </template>

        <!-- 四维投产就绪度联检灯 -->
        <div class="pillar-grid">
          <div class="pillar-item">
            <div class="pillar-head">
              <span class="pillar-name">① 站点与表单发布</span>
              <el-tag :type="getPillarTagType(policy.readiness.pillars.site.status)" size="small">
                {{ getPillarStatusLabel(policy.readiness.pillars.site.status) }}
              </el-tag>
            </div>
            <div class="pillar-msg">
              {{ policy.readiness.pillars.site.message }}
            </div>
          </div>

          <div class="pillar-item">
            <div class="pillar-head">
              <span class="pillar-name">② 单人直通负责人</span>
              <el-tag :type="getPillarTagType(policy.readiness.pillars.directOwner.status)" size="small">
                {{ getPillarStatusLabel(policy.readiness.pillars.directOwner.status) }}
              </el-tag>
            </div>
            <div class="pillar-msg">
              {{ policy.readiness.pillars.directOwner.message }}
            </div>
          </div>

          <div class="pillar-item">
            <div class="pillar-head">
              <span class="pillar-name">③ 品牌邮箱收发链路</span>
              <el-tag :type="getPillarTagType(policy.readiness.pillars.brandMail.status)" size="small">
                {{ getPillarStatusLabel(policy.readiness.pillars.brandMail.status) }}
              </el-tag>
            </div>
            <div class="pillar-msg">
              {{ policy.readiness.pillars.brandMail.message }}
            </div>
            <el-button link type="primary" size="small" @click="goToMailRouting">
              前往 /mail/routing 配置邮箱路由 →
            </el-button>
          </div>

          <div class="pillar-item">
            <div class="pillar-head">
              <span class="pillar-name">④ AI 模型与跟单专员</span>
              <el-tag :type="getPillarTagType(policy.readiness.pillars.aiWorker.status)" size="small">
                {{ getPillarStatusLabel(policy.readiness.pillars.aiWorker.status) }}
              </el-tag>
            </div>
            <div class="pillar-msg">
              {{ policy.readiness.pillars.aiWorker.message }}
            </div>
          </div>
        </div>

        <!-- 单站内联编辑表单 -->
        <el-form :model="policy" label-width="136px" size="small" class="policy-edit-form">
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="启用单人直通免认领">
                <el-switch v-model="policy.directAssignEnabled" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="直通默认负责人">
                <el-select
                  v-model="policy.directOwnerId"
                  filterable
                  clearable
                  placeholder="请选择负责人"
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
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="启用新询盘 AI 预审">
                <el-switch v-model="policy.aiTriageEnabled" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="绑定 AI 跟单专员">
                <el-select
                  v-model="policy.aiWorkerId"
                  filterable
                  clearable
                  placeholder="请先初始化或选择 AI 员工"
                  style="width: 100%"
                >
                  <el-option
                    v-for="worker in aiWorkers"
                    :key="worker.id"
                    :label="`${worker.name} (${worker.username})`"
                    :value="worker.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="AI 自动建报价草稿">
                <el-switch v-model="policy.autoQuoteDraftEnabled" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="表单买家自动回执">
                <el-switch v-model="policy.autoReceiptEnabled" />
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
      </el-card>
    </div>

    <el-card v-else-if="activeTab === 'routing'" class="table-card">
      <N1Table
        persist-key="CrmSettings:routing"
        :columns="routingColumns"
        :data="routingRules"
        :loading="routingLoading"
      >
        <template #priority="{ row }">
          <el-input-number v-model="row.priority" size="small" :min="1" :max="9999" />
        </template>
        <template #name="{ row }">
          <el-input v-model="row.name" size="small" placeholder="规则名称" />
        </template>
        <template #siteIds="{ row }">
          <el-select
            v-model="row.siteIds"
            multiple
            collapse-tags
            size="small"
            placeholder="全部站点"
            style="width: 100%"
          >
            <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
          </el-select>
        </template>
        <template #routingMode="{ row }">
          <el-select v-model="row.routingMode" size="small" style="width: 115px">
            <el-option
              v-for="item in CRM_ROUTING_MODE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </template>
        <template #targetUserIds="{ row }">
          <el-select
            v-model="row.targetUserIds"
            multiple
            collapse-tags
            size="small"
            :disabled="row.routingMode === CRM_ROUTING_MODE.PUBLIC_POOL"
            placeholder="目标成员"
            style="width: 100%"
          >
            <el-option
              v-for="user in users"
              :key="user.id"
              :label="`${user.nickname} (${user.username})`"
              :value="user.id"
            />
          </el-select>
        </template>
        <template #isEnabled="{ row }">
          <el-switch v-model="row.isEnabled" />
        </template>
        <template #action="{ row }">
          <el-button link type="danger" @click="removeRoutingRule(row)">
            移除
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <el-card v-else-if="activeTab === 'sla'" class="table-card">
      <el-form v-loading="slaLoading" :model="slaForm" label-width="160px" class="sla-form">
        <el-form-item label="营业时区">
          <el-input v-model="slaForm.timezone" placeholder="例如：Asia/Shanghai 或 America/New_York" />
        </el-form-item>
        <el-form-item label="每周工作日">
          <el-checkbox-group v-model="slaForm.workDays">
            <el-checkbox :value="1">
              周一
            </el-checkbox>
            <el-checkbox :value="2">
              周二
            </el-checkbox>
            <el-checkbox :value="3">
              周三
            </el-checkbox>
            <el-checkbox :value="4">
              周四
            </el-checkbox>
            <el-checkbox :value="5">
              周五
            </el-checkbox>
            <el-checkbox :value="6">
              周六
            </el-checkbox>
            <el-checkbox :value="7">
              周日
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="工作开始时间">
              <el-input v-model="slaForm.workStart" placeholder="09:00" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="工作结束时间">
              <el-input v-model="slaForm.workEnd" placeholder="18:00" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="节假日排除日期">
          <el-input
            v-model="slaForm.holidaysText"
            placeholder="多个日期用逗号分隔，例如：2026-01-01,2026-10-01"
          />
        </el-form-item>
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="接单超时阈值（分钟）">
              <el-input-number v-model="slaForm.acceptTimeoutMinutes" :min="5" :max="10080" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="首复超时阈值（分钟）">
              <el-input-number v-model="slaForm.firstReplyTimeoutMinutes" :min="5" :max="43200" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="接单超时自动改派">
              <el-switch v-model="slaForm.autoReassignOnAcceptTimeout" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="超时升级通知主管">
              <el-switch v-model="slaForm.escalateOnTimeout" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item>
          <el-button
            v-hasPermi="'crm:sla:manage'"
            type="primary"
            :loading="savingSla"
            :disabled="!selectedSlaSiteId"
            @click="handleSaveSla"
          >
            保存站点工作日历与 SLA
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-else class="table-card">
      <el-steps :active="handoverStep" finish-status="success" align-center class="handover-steps">
        <el-step title="选择移交与接手人" />
        <el-step title="确认失权与迁移范围" />
        <el-step title="执行交接与审计结果" />
      </el-steps>

      <div v-if="handoverStep === 0" class="wizard-panel">
        <el-form label-width="140px">
          <el-form-item label="离职/移交员工">
            <el-select v-model="handoverForm.fromUserId" filterable placeholder="请选择离职员工" style="width: 100%">
              <el-option
                v-for="user in users"
                :key="user.id"
                :label="`${user.nickname} (${user.username})`"
                :value="user.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="主接手员工">
            <el-select v-model="handoverForm.toUserId" filterable placeholder="请选择接手人" style="width: 100%">
              <el-option
                v-for="user in users"
                :key="user.id"
                :label="`${user.nickname} (${user.username})`"
                :value="user.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="同步移交邮件访问权">
            <el-switch v-model="handoverForm.includeMailAccess" />
          </el-form-item>
          <el-form-item label="交接原因">
            <el-input
              v-model="handoverForm.handoverReason"
              type="textarea"
              :rows="3"
              placeholder="例如：员工离职，移交全部客户档案与进行中商机"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="goToHandoverStep2">
              下一步：核对交接影响
            </el-button>
          </el-form-item>
        </el-form>
      </div>

      <div v-else-if="handoverStep === 1" class="wizard-panel">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="离职员工（执行后立即停用账号）">
            {{ getUserLabel(handoverForm.fromUserId) }}
          </el-descriptions-item>
          <el-descriptions-item label="接手员工">
            {{ getUserLabel(handoverForm.toUserId) }}
          </el-descriptions-item>
          <el-descriptions-item label="历史邮件线程访问权">
            {{ handoverForm.includeMailAccess ? '同步移交并更新路由接管' : '仅移交 CRM 客户、商机与开放待办' }}
          </el-descriptions-item>
          <el-descriptions-item label="交接原因">
            {{ handoverForm.handoverReason }}
          </el-descriptions-item>
        </el-descriptions>

        <div class="wizard-actions">
          <el-button @click="handoverStep = 0">
            上一步
          </el-button>
          <el-button
            v-hasPermi="'crm:handover:execute'"
            type="danger"
            :loading="executingHandover"
            @click="handleExecuteHandover"
          >
            确认停用账号并执行交接
          </el-button>
        </div>
      </div>

      <div v-else class="wizard-panel">
        <el-alert
          v-if="handoverResult"
          :type="handoverResult.status === 2 ? 'success' : 'warning'"
          :closable="false"
          show-icon
          :title="`交接批次状态：${getHandoverStatusMeta(handoverResult.status).label}`"
          :description="`已迁移客户 ${handoverResult.summaryCounts.accounts ?? 0} 个、商机 ${handoverResult.summaryCounts.opportunities ?? 0} 个、开放待办 ${handoverResult.summaryCounts.todos ?? 0} 条、邮件线程 ${handoverResult.summaryCounts.mailThreads ?? 0} 条`"
          class="result-alert"
        />

        <N1Table
          v-if="handoverResult"
          persist-key="CrmSettings:handoverItems"
          :columns="handoverItemColumns"
          :data="handoverResult.items || []"
        />

        <div class="wizard-actions">
          <el-button type="primary" @click="resetHandoverWizard">
            发起新的交接
          </el-button>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type {
  CrmHandoverVO,
  CrmRoutingRuleVO,
  CrmSlaPolicyVO,
  SiteIntakePolicyVO,
} from '@/api/crm/routing'
import {
  CRM_ROUTING_MODE,
  CRM_ROUTING_MODE_OPTIONS,
  bootstrapAiWorkerApi,
  executeHandoverApi,
  getHandoverStatusMeta,
  getIntakePoliciesApi,
  getRoutingRulesApi,
  getSlaPoliciesApi,
  isValidHandoverUsers,
  saveIntakePolicyApi,
  saveRoutingRulesApi,
  saveSlaPolicyApi,
} from '@/api/crm/routing'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

defineOptions({ name: 'CrmSettings' })

const router = useRouter()

const activeTab = ref<'soloAi' | 'routing' | 'sla' | 'handover'>('soloAi')
const sites = ref<CmsSiteVO[]>([])
const users = ref<UserVO[]>([])
const aiWorkers = ref<AiWorkerVO[]>([])

const intakeLoading = ref(false)
const bootstrappingAi = ref(false)
const savingSitePolicyId = ref<string | null>(null)
const intakePolicies = ref<SiteIntakePolicyVO[]>([])

const routingColumns: N1TableColumn[] = [
  { field: 'priority', title: '优先级(升序)', width: 140, slot: 'priority' },
  { field: 'name', title: '规则名称', minWidth: 160, slot: 'name' },
  { field: 'siteIds', title: '适用站点', minWidth: 200, slot: 'siteIds' },
  { field: 'routingMode', title: '分单动作', width: 135, slot: 'routingMode' },
  { field: 'targetUserIds', title: '目标人员/轮转组', minWidth: 220, slot: 'targetUserIds' },
  { field: 'isEnabled', title: '启用', width: 80, slot: 'isEnabled' },
  { field: 'action', title: '操作', width: 85, fixed: 'right', slot: 'action' },
]

const handoverItemColumns: N1TableColumn[] = [
  { field: 'objectType', title: '对象类型', width: 130 },
  { field: 'objectLabel', title: '对象标识', minWidth: 200 },
  { field: 'status', title: '执行结果', width: 100 },
  { field: 'errorMessage', title: '异常说明', minWidth: 200 },
]

const routingLoading = ref(false)
const savingRouting = ref(false)
const routingRules = ref<CrmRoutingRuleVO[]>([])

const slaLoading = ref(false)
const savingSla = ref(false)
const slaPolicies = ref<CrmSlaPolicyVO[]>([])
const selectedSlaSiteId = ref('')
const slaForm = reactive({
  timezone: 'Asia/Shanghai',
  workDays: [1, 2, 3, 4, 5] as number[],
  workStart: '09:00',
  workEnd: '18:00',
  holidaysText: '',
  acceptTimeoutMinutes: 30,
  firstReplyTimeoutMinutes: 240,
  autoReassignOnAcceptTimeout: true,
  escalateOnTimeout: true,
})

const handoverStep = ref(0)
const executingHandover = ref(false)
const handoverResult = ref<CrmHandoverVO | null>(null)
const handoverForm = reactive({
  fromUserId: '',
  toUserId: '',
  includeMailAccess: true,
  handoverReason: '',
})

onMounted(() => {
  loadBaseOptions()
  loadIntakePolicies()
})

async function loadBaseOptions(): Promise<void> {
  const [siteRes, userRes, workerRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getAiWorkerPageApi({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  users.value = userRes.list
  aiWorkers.value = workerRes.list
  if (!selectedSlaSiteId.value && sites.value.length > 0) {
    selectedSlaSiteId.value = sites.value[0].id
  }
}

async function loadIntakePolicies(): Promise<void> {
  intakeLoading.value = true
  try {
    intakePolicies.value = await getIntakePoliciesApi()
  }
  finally {
    intakeLoading.value = false
  }
}

async function handleSaveSitePolicy(policy: SiteIntakePolicyVO): Promise<void> {
  savingSitePolicyId.value = policy.siteId
  try {
    const updated = await saveIntakePolicyApi(policy.siteId, {
      directAssignEnabled: policy.directAssignEnabled,
      directOwnerId: policy.directOwnerId || null,
      aiTriageEnabled: policy.aiTriageEnabled,
      aiWorkerId: policy.aiWorkerId || null,
      autoQuoteDraftEnabled: policy.autoQuoteDraftEnabled,
      autoReceiptEnabled: policy.autoReceiptEnabled,
      autoReceiptSenderIdentityId: policy.autoReceiptSenderIdentityId || null,
      autoReceiptTemplateI18n: policy.autoReceiptTemplateI18n,
    })
    const idx = intakePolicies.value.findIndex(item => item.siteId === policy.siteId)
    if (idx >= 0) {
      intakePolicies.value[idx] = updated
    }
    ElMessage.success(`站点「${policy.siteName}」投产策略已保存`)
  }
  finally {
    savingSitePolicyId.value = null
  }
}

async function handleBootstrapAiWorker(): Promise<void> {
  bootstrappingAi.value = true
  try {
    const res = await bootstrapAiWorkerApi({
      bindAllSites: true,
      enableDirectAssign: true,
      enableAiTriage: true,
    })
    ElMessage.success(`已初始化「${res.workerName}」并绑定至 ${res.boundSiteIds.length} 个独立站`)
    await Promise.all([loadBaseOptions(), loadIntakePolicies()])
  }
  finally {
    bootstrappingAi.value = false
  }
}

function getPillarTagType(status: 'ready' | 'optional_off' | 'blocked'): 'success' | 'warning' | 'danger' {
  if (status === 'ready') {
    return 'success'
  }
  if (status === 'optional_off') {
    return 'warning'
  }
  return 'danger'
}

function getPillarStatusLabel(status: 'ready' | 'optional_off' | 'blocked'): string {
  if (status === 'ready') {
    return '已就绪'
  }
  if (status === 'optional_off') {
    return '可选未开'
  }
  return '缺失阻断'
}

function goToMailRouting(): void {
  void router.push('/mail/routing')
}

async function loadRoutingRules(): Promise<void> {
  routingLoading.value = true
  try {
    routingRules.value = await getRoutingRulesApi()
  }
  finally {
    routingLoading.value = false
  }
}

function addRoutingRule(): void {
  routingRules.value.push({
    id: `temp-${Date.now()}`,
    name: '',
    priority: (routingRules.value.length + 1) * 10,
    siteIds: [],
    locales: [],
    countries: [],
    routingMode: CRM_ROUTING_MODE.ROUND_ROBIN,
    targetUserIds: [],
    isEnabled: true,
  })
}

function removeRoutingRule(row: CrmRoutingRuleVO): void {
  routingRules.value = routingRules.value.filter(item => item.id !== row.id)
}

async function handleSaveRoutingRules(): Promise<void> {
  savingRouting.value = true
  try {
    routingRules.value = await saveRoutingRulesApi(
      routingRules.value.map(item => ({
        id: item.id.startsWith('temp-') ? undefined : item.id,
        name: item.name,
        priority: item.priority,
        siteIds: item.siteIds,
        locales: item.locales,
        countries: item.countries,
        routingMode: item.routingMode,
        targetUserIds: item.targetUserIds,
        isEnabled: item.isEnabled,
      })),
    )
    ElMessage.success('分单规则已保存')
  }
  finally {
    savingRouting.value = false
  }
}

async function loadSlaPolicies(): Promise<void> {
  slaLoading.value = true
  try {
    slaPolicies.value = await getSlaPoliciesApi()
    selectSlaSite(selectedSlaSiteId.value)
  }
  finally {
    slaLoading.value = false
  }
}

function selectSlaSite(siteId: string): void {
  const matched = slaPolicies.value.find(item => item.siteId === siteId)
  if (!matched) {
    slaForm.timezone = 'Asia/Shanghai'
    slaForm.workDays = [1, 2, 3, 4, 5]
    slaForm.workStart = '09:00'
    slaForm.workEnd = '18:00'
    slaForm.holidaysText = ''
    slaForm.acceptTimeoutMinutes = 30
    slaForm.firstReplyTimeoutMinutes = 240
    slaForm.autoReassignOnAcceptTimeout = true
    slaForm.escalateOnTimeout = true
    return
  }
  slaForm.timezone = matched.timezone
  slaForm.workDays = [...matched.workDays]
  slaForm.workStart = matched.workHours?.[0]?.start ?? '09:00'
  slaForm.workEnd = matched.workHours?.[0]?.end ?? '18:00'
  slaForm.holidaysText = (matched.holidays || []).join(',')
  slaForm.acceptTimeoutMinutes = matched.acceptTimeoutMinutes
  slaForm.firstReplyTimeoutMinutes = matched.firstReplyTimeoutMinutes
  slaForm.autoReassignOnAcceptTimeout = matched.autoReassignOnAcceptTimeout
  slaForm.escalateOnTimeout = matched.escalateOnTimeout
}

async function handleSaveSla(): Promise<void> {
  if (!selectedSlaSiteId.value) {
    return
  }
  savingSla.value = true
  try {
    const holidays = slaForm.holidaysText
      .split(',')
      .map(d => d.trim())
      .filter(Boolean)
    await saveSlaPolicyApi(selectedSlaSiteId.value, {
      timezone: slaForm.timezone.trim(),
      workDays: slaForm.workDays,
      workHours: [{ start: slaForm.workStart.trim(), end: slaForm.workEnd.trim() }],
      holidays,
      acceptTimeoutMinutes: slaForm.acceptTimeoutMinutes,
      firstReplyTimeoutMinutes: slaForm.firstReplyTimeoutMinutes,
      autoReassignOnAcceptTimeout: slaForm.autoReassignOnAcceptTimeout,
      escalateOnTimeout: slaForm.escalateOnTimeout,
    })
    ElMessage.success('站点工作日历与 SLA 配置已保存')
    await loadSlaPolicies()
  }
  finally {
    savingSla.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'soloAi') {
    loadIntakePolicies()
  }
  else if (name === 'routing') {
    loadRoutingRules()
  }
  else if (name === 'sla') {
    loadSlaPolicies()
  }
}

function getUserLabel(userId: string): string {
  const user = users.value.find(u => u.id === userId)
  return user ? `${user.nickname} (${user.username})` : userId
}

function goToHandoverStep2(): void {
  if (!isValidHandoverUsers(handoverForm.fromUserId, handoverForm.toUserId)) {
    ElMessage.error('请选择有效的离职员工与接手人，且两者不能为同一人')
    return
  }
  if (!handoverForm.handoverReason.trim()) {
    ElMessage.warning('请填写交接原因')
    return
  }
  handoverStep.value = 1
}

async function handleExecuteHandover(): Promise<void> {
  executingHandover.value = true
  try {
    handoverResult.value = await executeHandoverApi({
      fromUserId: handoverForm.fromUserId,
      toUserId: handoverForm.toUserId,
      includeMailAccess: handoverForm.includeMailAccess,
      handoverReason: handoverForm.handoverReason.trim(),
    })
    handoverStep.value = 2
    ElMessage.success('离职交接已执行完毕')
  }
  finally {
    executingHandover.value = false
  }
}

function resetHandoverWizard(): void {
  handoverStep.value = 0
  handoverResult.value = null
  handoverForm.fromUserId = ''
  handoverForm.toUserId = ''
  handoverForm.handoverReason = ''
}
</script>

<style scoped>
.sla-form {
  max-width: 680px;
}

.handover-steps {
  margin-bottom: 24px;
}

.wizard-panel {
  max-width: 720px;
  margin: 0 auto;
}

.wizard-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

.result-alert {
  margin-bottom: 14px;
}

.solo-ai-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.site-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.site-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.site-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.pillar-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}

.pillar-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}

.pillar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pillar-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.pillar-msg {
  font-size: 12px;
  line-height: 1.45;
  color: var(--n1-text-2);
}

.policy-edit-form {
  padding-top: 12px;
  border-top: 1px solid var(--n1-divider);
}
</style>
