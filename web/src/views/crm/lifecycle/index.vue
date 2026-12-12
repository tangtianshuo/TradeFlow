<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户经营（CRM Lifecycle）售后回访与问题闭环、五重抑制定向推荐、发送撤销及复购商机归因页
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="售后回访与问题闭环" name="afterSales">
          <el-form class="search-bar" inline :model="taskQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="taskQuery.keyword"
                placeholder="客户公司 / 订单号"
                clearable
                @keyup.enter="handleTaskQuery"
              />
            </el-form-item>
            <el-form-item label="站点">
              <el-select
                v-model="taskQuery.siteId"
                placeholder="全部站点"
                clearable
                style="width: 160px"
                @change="handleTaskQuery"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="taskQuery.status"
                placeholder="全部状态"
                clearable
                style="width: 130px"
                @change="handleTaskQuery"
              >
                <el-option
                  v-for="item in CRM_AFTER_SALES_TASK_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleTaskQuery">
                查询
              </el-button>
              <el-button @click="handleTaskReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="一对一定向推荐与五重抑制" name="recommendation">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item label="客户公司">
              <el-select
                v-model="recAccountId"
                filterable
                placeholder="请选择客户加载推荐候选"
                style="width: 240px"
                @change="loadRecommendationCandidates"
              >
                <el-option
                  v-for="acc in accounts"
                  :key="acc.id"
                  :label="`${acc.companyName} (${acc.accountNo})`"
                  :value="acc.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="品牌站点">
              <el-select
                v-model="recSiteId"
                placeholder="全部/默认站点"
                clearable
                style="width: 180px"
                @change="loadRecommendationCandidates"
              >
                <el-option v-for="site in sites" :key="site.id" :label="site.name" :value="site.id" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :disabled="!recAccountId" @click="loadRecommendationCandidates">
                刷新五重抑制与候选
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="推荐规则配置" name="rule">
          <el-form class="search-bar" inline @submit.prevent>
            <el-form-item>
              <el-button type="primary" @click="loadRules">
                刷新规则
              </el-button>
              <el-button
                v-hasPermi="'crm:recommendation:rule-manage'"
                type="success"
                @click="addRuleRow"
              >
                新增推荐规则
              </el-button>
              <el-button
                v-hasPermi="'crm:recommendation:rule-manage'"
                type="primary"
                :loading="savingRules"
                @click="handleSaveRules"
              >
                保存全部规则
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'afterSales'" class="table-card">
      <N1Table
        persist-key="CrmLifecycle:tasks"
        :columns="taskColumns"
        :data="taskList"
        :loading="taskLoading"
      >
        <template #taskType="{ row }">
          {{ getAfterSalesTaskTypeLabel(row.taskType) }}
        </template>
        <template #status="{ row }">
          <el-tag :type="getAfterSalesTaskStatusMeta(row.status).tagType" size="small">
            {{ getAfterSalesTaskStatusMeta(row.status).label }}
          </el-tag>
          <el-tag v-if="row.openIssueCount > 0" type="danger" size="small" style="margin-left: 4px">
            未决问题 {{ row.openIssueCount }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="openTaskDrawer(row)">
            回访与问题处理
          </el-button>
          <el-button
            v-hasPermi="'crm:opportunity:create'"
            link
            type="success"
            @click="openRepurchaseFromTask(row)"
          >
            发起复购商机
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="taskTotal"
        :current-page="taskQuery.pageNo"
        :page-size="taskQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleTaskPageChange"
        @size-change="handleTaskSizeChange"
      />
    </el-card>

    <template v-else-if="activeTab === 'recommendation'">
      <el-card v-loading="recLoading" class="table-card">
        <template v-if="recData">
          <div class="suppression-section">
            <h4 class="sub-title">
              五重抑制实时预检（人工确认发送前 & Worker 投递前双重强制校验证）
            </h4>
            <div class="suppression-grid">
              <div
                v-for="chk in recData.suppressionChecks"
                :key="chk.layer"
                class="suppression-card"
                :class="{ 'is-blocked': chk.blocked }"
              >
                <div class="suppression-head">
                  <span>第 {{ chk.layer }} 重：{{ chk.layerName }}</span>
                  <el-tag :type="chk.blocked ? 'danger' : 'success'" size="small">
                    {{ chk.blocked ? '已拦截' : '通过' }}
                  </el-tag>
                </div>
                <div class="suppression-reason">
                  {{ chk.reason || '未命中抑制规则' }}
                </div>
              </div>
            </div>
          </div>

          <div class="candidate-layout">
            <div class="candidate-panel">
              <h4 class="sub-title">
                候选推荐 SKU（人工勾选后审校发送）
              </h4>
              <N1Table
                persist-key="CrmLifecycle:candidates"
                :columns="candidateColumns"
                :data="recData.candidates"
              >
                <template #siteAvailable="{ row }">
                  <el-tag :type="row.siteAvailable ? 'success' : 'danger'" size="small">
                    {{ row.siteAvailable ? '在售且适用' : '不可用/停用' }}
                  </el-tag>
                </template>
                <template #action="{ row }">
                  <el-button
                    link
                    type="primary"
                    :disabled="!row.siteAvailable"
                    @click="toggleCandidateSku(row)"
                  >
                    {{ isSkuSelected(row.skuId) ? '取消选中' : '选入推荐' }}
                  </el-button>
                </template>
              </N1Table>
            </div>

            <div class="compose-panel">
              <h4 class="sub-title">
                人工审校与一对一推荐发送
              </h4>
              <el-form label-width="110px">
                <el-form-item label="已选推荐 SKU">
                  <el-tag
                    v-for="sku in selectedSkus"
                    :key="sku.skuId"
                    closable
                    style="margin-right: 6px"
                    @close="toggleCandidateSku(sku)"
                  >
                    {{ sku.skuCode }} - {{ sku.productName }}
                  </el-tag>
                  <span v-if="selectedSkus.length === 0" class="muted-text">请从左侧勾选候选商品</span>
                </el-form-item>
                <el-form-item label="品牌发信身份">
                  <el-select v-model="recSendForm.senderIdentityId" placeholder="请选择发信身份" style="width: 100%">
                    <el-option
                      v-for="idn in senderIdentities"
                      :key="idn.id"
                      :label="`${idn.displayName} <${idn.fromEmail}>`"
                      :value="idn.id"
                    />
                  </el-select>
                </el-form-item>
                <el-form-item label="推荐理由">
                  <el-input v-model="recSendForm.reasonText" placeholder="例如：原设备已运行90天，建议补充易损刀片" />
                </el-form-item>
                <el-form-item label="邮件主题">
                  <el-input v-model="recSendForm.emailSubject" placeholder="请输入一对一推荐邮件主题" />
                </el-form-item>
                <el-form-item label="邮件正文">
                  <el-input
                    v-model="recSendForm.emailBodyHtml"
                    type="textarea"
                    :rows="4"
                    placeholder="人工审校确认的个性化推荐正文"
                  />
                </el-form-item>
                <el-form-item>
                  <el-button
                    v-hasPermi="'crm:recommendation:send'"
                    type="primary"
                    :disabled="!canDispatchRec || selectedSkus.length === 0"
                    :loading="sendingRec"
                    @click="handleSendRecommendation"
                  >
                    确认人工审校并排期发送
                  </el-button>
                </el-form-item>
              </el-form>
            </div>
          </div>

          <div class="recent-tasks">
            <h4 class="sub-title">
              推荐发送队列、撤销与复购转化
            </h4>
            <N1Table
              persist-key="CrmLifecycle:recTasks"
              :columns="recTaskColumns"
              :data="recData.recentTasks"
            >
              <template #status="{ row }">
                <el-tag :type="getRecommendationStatusMeta(row.status).tagType" size="small">
                  {{ getRecommendationStatusMeta(row.status).label }}
                </el-tag>
              </template>
              <template #action="{ row }">
                <el-button
                  v-if="canCancelRecommendation(row.status)"
                  v-hasPermi="'crm:recommendation:send'"
                  link
                  type="danger"
                  @click="handleCancelRecommendation(row)"
                >
                  撤销发送
                </el-button>
                <el-button
                  v-if="row.status === 2 || row.status === 3"
                  v-hasPermi="'crm:recommendation:update'"
                  link
                  type="warning"
                  @click="handleMarkOutcome(row, 'DEFER')"
                >
                  暂缓
                </el-button>
                <el-button
                  v-if="row.status === 2 || row.status === 3"
                  v-hasPermi="'crm:recommendation:update'"
                  link
                  type="info"
                  @click="handleMarkOutcome(row, 'REJECT')"
                >
                  拒绝抑制
                </el-button>
                <el-button
                  v-if="row.status === 2 || row.status === 3"
                  v-hasPermi="'crm:opportunity:create'"
                  link
                  type="success"
                  @click="openRepurchaseFromRec(row)"
                >
                  转复购商机
                </el-button>
              </template>
            </N1Table>
          </div>
        </template>
        <el-empty v-else description="请选择客户公司查看推荐候选与五重抑制预检" />
      </el-card>
    </template>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="CrmLifecycle:rules"
        :columns="ruleColumns"
        :data="ruleList"
        :loading="rulesLoading"
      >
        <template #name="{ row }">
          <el-input v-model="row.name" size="small" placeholder="规则名称" />
        </template>
        <template #triggerType="{ row }">
          <el-select v-model="row.triggerType" size="small" style="width: 150px">
            <el-option
              v-for="item in CRM_RECOMMENDATION_TRIGGER_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </template>
        <template #cycleDays="{ row }">
          <el-input-number v-model="row.cycleDays" size="small" :min="1" :max="3650" />
        </template>
        <template #reasonTemplate="{ row }">
          <el-input v-model="row.reasonTemplate" size="small" placeholder="推荐理由模板" />
        </template>
        <template #isEnabled="{ row }">
          <el-switch v-model="row.isEnabled" />
        </template>
        <template #action="{ row }">
          <el-button link type="danger" @click="removeRuleRow(row)">
            删除
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <AfterSalesTaskDrawer ref="taskDrawerRef" :users="users" @updated="loadAfterSalesTasks" />
    <RepurchaseOpportunityDialog
      ref="repurchaseDialogRef"
      :sites="sites"
      @created="loadRecommendationCandidates"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import type { CrmAccountVO } from '@/api/crm/account'
import { getAccountPageApi } from '@/api/crm/account'
import type {
  CrmAfterSalesTaskStatus,
  CrmAfterSalesTaskVO,
  CrmRecommendationCandidateSku,
  CrmRecommendationCandidatesResponseVO,
  CrmRecommendationRuleVO,
  CrmRecommendationTaskVO,
} from '@/api/crm/lifecycle'
import {
  CRM_AFTER_SALES_TASK_STATUS_OPTIONS,
  CRM_RECOMMENDATION_TRIGGER_OPTIONS,
  CRM_RECOMMENDATION_TRIGGER_TYPE,
  canCancelRecommendation,
  canDispatchRecommendation,
  cancelRecommendationApi,
  getAfterSalesTaskPageApi,
  getAfterSalesTaskStatusMeta,
  getAfterSalesTaskTypeLabel,
  getRecommendationCandidatesApi,
  getRecommendationRulesApi,
  getRecommendationStatusMeta,
  markRecommendationOutcomeApi,
  saveRecommendationRulesApi,
  sendRecommendationApi,
} from '@/api/crm/lifecycle'
import type { MailSenderIdentityVO } from '@/api/mail/mailbox'
import { getSenderIdentitiesApi } from '@/api/mail/mailbox'
import type { UserVO } from '@/api/system/user'
import { getUserPage } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import AfterSalesTaskDrawer from '@/views/crm/lifecycle/components/AfterSalesTaskDrawer.vue'
import RepurchaseOpportunityDialog from '@/views/crm/lifecycle/components/RepurchaseOpportunityDialog.vue'

defineOptions({ name: 'CrmLifecycle' })

const activeTab = ref<'afterSales' | 'recommendation' | 'rule'>('afterSales')

const sites = ref<CmsSiteVO[]>([])
const users = ref<UserVO[]>([])
const accounts = ref<CrmAccountVO[]>([])
const senderIdentities = ref<MailSenderIdentityVO[]>([])

const taskColumns: N1TableColumn[] = [
  { field: 'companyName', title: '客户公司', minWidth: 170 },
  { field: 'sourceOrderNo', title: '原订单号', minWidth: 145 },
  { field: 'siteName', title: '来源站点', minWidth: 120 },
  { field: 'taskType', title: '回访类型', width: 130, slot: 'taskType' },
  { field: 'ownerName', title: '负责人', width: 105 },
  { field: 'status', title: '状态', width: 165, slot: 'status' },
  { field: 'nextContactAt', title: '下次联系建议', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 210, fixed: 'right', slot: 'action' },
]

const candidateColumns: N1TableColumn[] = [
  { field: 'skuCode', title: 'SKU 编码', width: 130 },
  { field: 'productName', title: '商品名称', minWidth: 160 },
  { field: 'siteAvailable', title: '站点可售校验', width: 120, slot: 'siteAvailable' },
  { field: 'reason', title: '推荐依据', minWidth: 180 },
  { field: 'action', title: '操作', width: 100, fixed: 'right', slot: 'action' },
]

const recTaskColumns: N1TableColumn[] = [
  { field: 'emailSubject', title: '邮件主题', minWidth: 200 },
  { field: 'reasonText', title: '推荐理由', minWidth: 180 },
  { field: 'status', title: '状态', width: 120, slot: 'status' },
  { field: 'suppressionReason', title: '抑制原因', minWidth: 160 },
  { field: 'scheduledAt', title: '计划发送', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'repliedAt', title: '客户回复时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 220, fixed: 'right', slot: 'action' },
]

const ruleColumns: N1TableColumn[] = [
  { field: 'name', title: '规则名称', minWidth: 180, slot: 'name' },
  { field: 'triggerType', title: '触发类型', width: 170, slot: 'triggerType' },
  { field: 'cycleDays', title: '补货周期(天)', width: 140, slot: 'cycleDays' },
  { field: 'reasonTemplate', title: '推荐理由模板', minWidth: 240, slot: 'reasonTemplate' },
  { field: 'isEnabled', title: '启用', width: 90, slot: 'isEnabled' },
  { field: 'action', title: '操作', width: 90, fixed: 'right', slot: 'action' },
]

const taskLoading = ref(false)
const taskList = ref<CrmAfterSalesTaskVO[]>([])
const taskTotal = ref(0)
const taskQuery = reactive({
  pageNo: 1,
  pageSize: 20,
  keyword: '',
  siteId: undefined as string | undefined,
  status: undefined as CrmAfterSalesTaskStatus | undefined,
})

const recLoading = ref(false)
const sendingRec = ref(false)
const recAccountId = ref('')
const recSiteId = ref<string | undefined>(undefined)
const recData = ref<CrmRecommendationCandidatesResponseVO | null>(null)
const selectedSkus = ref<CrmRecommendationCandidateSku[]>([])
const recSendForm = reactive({
  senderIdentityId: '',
  reasonText: '',
  emailSubject: '',
  emailBodyHtml: '',
})

const canDispatchRec = computed(() => canDispatchRecommendation(recData.value?.suppressionChecks))

const rulesLoading = ref(false)
const savingRules = ref(false)
const ruleList = ref<CrmRecommendationRuleVO[]>([])

const taskDrawerRef = ref<InstanceType<typeof AfterSalesTaskDrawer>>()
const repurchaseDialogRef = ref<InstanceType<typeof RepurchaseOpportunityDialog>>()

onMounted(() => {
  loadBaseOptions()
  loadAfterSalesTasks()
})

async function loadBaseOptions(): Promise<void> {
  const [siteRes, userRes, accRes] = await Promise.all([
    getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 })),
    getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [], total: 0 })),
    getAccountPageApi({ pageNo: 1, pageSize: 100, status: 1 }).catch(() => ({ list: [], total: 0 })),
  ])
  sites.value = siteRes.list
  users.value = userRes.list
  accounts.value = accRes.list
}

async function loadAfterSalesTasks(): Promise<void> {
  taskLoading.value = true
  try {
    const page = await getAfterSalesTaskPageApi({
      pageNo: taskQuery.pageNo,
      pageSize: taskQuery.pageSize,
      keyword: taskQuery.keyword.trim() || undefined,
      siteId: taskQuery.siteId || undefined,
      status: taskQuery.status,
    })
    taskList.value = page.list
    taskTotal.value = page.total
  }
  finally {
    taskLoading.value = false
  }
}

async function loadRecommendationCandidates(): Promise<void> {
  if (!recAccountId.value) {
    recData.value = null
    return
  }
  recLoading.value = true
  try {
    const data = await getRecommendationCandidatesApi(recAccountId.value, {
      siteId: recSiteId.value || undefined,
    })
    recData.value = data
    selectedSkus.value = []
    if (data.siteId) {
      senderIdentities.value = await getSenderIdentitiesApi({ siteId: data.siteId }).catch(() => [])
      const preferred = senderIdentities.value.find(i => i.isDefault) ?? senderIdentities.value[0]
      recSendForm.senderIdentityId = preferred?.id ?? ''
    }
  }
  finally {
    recLoading.value = false
  }
}

async function loadRules(): Promise<void> {
  rulesLoading.value = true
  try {
    ruleList.value = await getRecommendationRulesApi()
  }
  finally {
    rulesLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'rule') {
    loadRules()
  }
}

function handleTaskQuery(): void {
  taskQuery.pageNo = 1
  loadAfterSalesTasks()
}

function handleTaskReset(): void {
  taskQuery.keyword = ''
  taskQuery.siteId = undefined
  taskQuery.status = undefined
  handleTaskQuery()
}

function handleTaskPageChange(page: number): void {
  taskQuery.pageNo = page
  loadAfterSalesTasks()
}

function handleTaskSizeChange(size: number): void {
  taskQuery.pageSize = size
  taskQuery.pageNo = 1
  loadAfterSalesTasks()
}

function openTaskDrawer(row: CrmAfterSalesTaskVO): void {
  taskDrawerRef.value?.open(row.id)
}

function isSkuSelected(skuId: string): boolean {
  return selectedSkus.value.some(item => item.skuId === skuId)
}

function toggleCandidateSku(sku: CrmRecommendationCandidateSku): void {
  if (isSkuSelected(sku.skuId)) {
    selectedSkus.value = selectedSkus.value.filter(item => item.skuId !== sku.skuId)
  }
  else {
    selectedSkus.value.push(sku)
    if (!recSendForm.reasonText && sku.reason) {
      recSendForm.reasonText = sku.reason
    }
  }
}

async function handleSendRecommendation(): Promise<void> {
  if (!recData.value || !recData.value.contactId) {
    ElMessage.warning('客户缺少有效收件联系人')
    return
  }
  if (!recSendForm.senderIdentityId || !recSendForm.emailSubject.trim() || !recSendForm.emailBodyHtml.trim()) {
    ElMessage.warning('请完整填写发信身份、邮件主题与正文')
    return
  }
  sendingRec.value = true
  try {
    await sendRecommendationApi({
      accountId: recData.value.accountId,
      contactId: recData.value.contactId,
      siteId: recData.value.siteId,
      recommendedSkus: selectedSkus.value,
      reasonText: recSendForm.reasonText.trim() || '老客户专属配件补货推荐',
      senderIdentityId: recSendForm.senderIdentityId,
      emailSubject: recSendForm.emailSubject.trim(),
      emailBodyHtml: recSendForm.emailBodyHtml,
    })
    ElMessage.success('已提交推荐发送队列')
    recSendForm.emailSubject = ''
    recSendForm.emailBodyHtml = ''
    await loadRecommendationCandidates()
  }
  finally {
    sendingRec.value = false
  }
}

async function handleCancelRecommendation(row: CrmRecommendationTaskVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm('确定在投递前撤销该推荐发送吗？', '撤销确认', {
    type: 'warning',
  })
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await cancelRecommendationApi(row.id)
  ElMessage.success('已撤销排队中的推荐任务')
  await loadRecommendationCandidates()
}

async function handleMarkOutcome(
  row: CrmRecommendationTaskVO,
  outcome: 'DEFER' | 'REJECT',
): Promise<void> {
  const promptRes = await ElMessageBox.prompt(
    outcome === 'DEFER' ? '请填写暂缓备注' : '请填写客户拒绝/退订说明（将写入抑制规则）',
    outcome === 'DEFER' ? '暂缓跟进' : '拒绝推荐抑制',
  ).catch(() => null)
  if (!promptRes) {
    return
  }
  await markRecommendationOutcomeApi(row.id, {
    outcome,
    note: promptRes.value?.trim() || undefined,
  })
  ElMessage.success('已更新推荐回复结果')
  await loadRecommendationCandidates()
}

function openRepurchaseFromTask(row: CrmAfterSalesTaskVO): void {
  repurchaseDialogRef.value?.open({
    accountId: row.accountId,
    contactId: row.contactId ?? undefined,
    originOrderId: row.sourceOrderId,
    activeSiteId: row.siteId,
    defaultTitle: `${row.companyName || '客户'} 复购采购项目`,
  })
}

function openRepurchaseFromRec(row: CrmRecommendationTaskVO): void {
  repurchaseDialogRef.value?.open({
    accountId: row.accountId,
    contactId: row.contactId,
    originOrderId: row.originOrderId ?? undefined,
    originRecommendationId: row.id,
    activeSiteId: row.siteId,
    defaultTitle: `${row.companyName || '客户'} 定向推荐复购`,
  })
}

function addRuleRow(): void {
  ruleList.value.push({
    id: `temp-${Date.now()}`,
    name: '',
    triggerType: CRM_RECOMMENDATION_TRIGGER_TYPE.CONSUMABLE_CYCLE,
    sourceSkuIds: [],
    targetSkuIds: [],
    cycleDays: 90,
    reasonTemplate: '',
    isEnabled: true,
  })
}

function removeRuleRow(row: CrmRecommendationRuleVO): void {
  ruleList.value = ruleList.value.filter(item => item.id !== row.id)
}

async function handleSaveRules(): Promise<void> {
  savingRules.value = true
  try {
    ruleList.value = await saveRecommendationRulesApi(
      ruleList.value.map(item => ({
        id: item.id.startsWith('temp-') ? undefined : item.id,
        name: item.name,
        triggerType: item.triggerType,
        sourceSkuIds: item.sourceSkuIds,
        targetSkuIds: item.targetSkuIds,
        cycleDays: item.cycleDays,
        reasonTemplate: item.reasonTemplate,
        isEnabled: item.isEnabled,
      })),
    )
    ElMessage.success('推荐规则已保存')
  }
  finally {
    savingRules.value = false
  }
}
</script>

<style scoped>
.sub-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.suppression-section {
  margin-bottom: 16px;
}

.suppression-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

.suppression-card {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.suppression-card.is-blocked {
  border-color: var(--el-color-danger);
}

.suppression-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-text-1);
  margin-bottom: 4px;
}

.suppression-reason {
  font-size: 12px;
  color: var(--n1-text-2);
}

.candidate-layout {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 16px;
  margin-bottom: 16px;
}

.candidate-panel,
.compose-panel {
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  background: var(--n1-card-bg);
}

.muted-text {
  font-size: 12px;
  color: var(--n1-text-3);
}

.recent-tasks {
  margin-top: 8px;
}
</style>
