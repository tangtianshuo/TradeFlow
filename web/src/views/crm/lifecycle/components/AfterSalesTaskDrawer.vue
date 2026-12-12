<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户经营（CRM Lifecycle）售后回访详情、反馈录入、售后问题闭环与关闭门禁抽屉
-->
<template>
  <el-drawer
    v-model="visible"
    :title="task ? `售后回访任务：${task.companyName || task.sourceOrderNo || task.id}` : '售后任务详情'"
    size="760px"
    destroy-on-close
  >
    <div v-loading="loading" class="drawer-wrap">
      <el-descriptions v-if="task" :column="2" border size="small">
        <el-descriptions-item label="客户公司">
          {{ task.companyName || task.accountId }}
        </el-descriptions-item>
        <el-descriptions-item label="联系人">
          {{ task.contactName || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="原订单号">
          {{ task.sourceOrderNo || task.sourceOrderId }}
        </el-descriptions-item>
        <el-descriptions-item label="任务类型">
          {{ getAfterSalesTaskTypeLabel(task.taskType) }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getAfterSalesTaskStatusMeta(task.status).tagType" size="small">
            {{ getAfterSalesTaskStatusMeta(task.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="责任人">
          {{ task.ownerName || task.ownerId }}
        </el-descriptions-item>
      </el-descriptions>

      <div v-if="task" class="section-block">
        <h4 class="section-title">
          交付 SKU 摘要快照
        </h4>
        <N1Table
          persist-key="CrmLifecycle:skuSummary"
          :columns="skuColumns"
          :data="task.skuSummary || []"
        />
      </div>

      <div v-if="task" class="section-block">
        <h4 class="section-title">
          买家收货反馈与闭环
        </h4>
        <el-form label-width="115px">
          <el-form-item label="使用反馈摘要">
            <el-input
              v-model="feedbackForm.feedbackSummary"
              type="textarea"
              :rows="3"
              placeholder="请记录客户收货确认情况、设备运行状态或下次推荐建议"
            />
          </el-form-item>
          <el-form-item>
            <el-button
              v-hasPermi="'crm:after-sales:update'"
              type="primary"
              :loading="savingFeedback"
              @click="handleSaveFeedback"
            >
              保存回访反馈
            </el-button>
            <el-button
              v-if="task.status !== 2"
              v-hasPermi="'crm:after-sales:update'"
              type="success"
              :disabled="!canCloseTask"
              :loading="closingTask"
              @click="handleCloseTask"
            >
              关闭售后任务
            </el-button>
          </el-form-item>
        </el-form>
        <el-alert
          v-if="!canCloseTask && task.status !== 2"
          type="error"
          :closable="false"
          show-icon
          title="关闭门禁拦截"
          description="当前任务名下存在未解决的售后问题工单，且已触发五重抑制第1重锁定该客户定向营销推荐。请先完成处理并提交凭证解决全部问题后再关闭。"
        />
      </div>

      <div v-if="task" class="section-block">
        <div class="section-header">
          <h4 class="section-title">
            售后问题工单（存在未决问题时锁定推荐）
          </h4>
          <el-button
            v-hasPermi="'crm:after-sales:update'"
            type="warning"
            size="small"
            @click="showIssueForm = !showIssueForm"
          >
            {{ showIssueForm ? '收起登记' : '登记售后问题' }}
          </el-button>
        </div>

        <el-form
          v-if="showIssueForm"
          ref="issueFormRef"
          :model="issueForm"
          :rules="issueRules"
          label-width="100px"
          class="issue-create-box"
        >
          <el-row :gutter="12">
            <el-col :span="12">
              <el-form-item label="问题类型" prop="issueType">
                <el-select v-model="issueForm.issueType" style="width: 100%">
                  <el-option
                    v-for="item in CRM_AFTER_SALES_ISSUE_TYPE_OPTIONS"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="指派处理人">
                <el-select
                  v-model="issueForm.assigneeId"
                  clearable
                  filterable
                  placeholder="可选"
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
          <el-form-item label="问题描述" prop="description">
            <el-input
              v-model="issueForm.description"
              type="textarea"
              :rows="2"
              placeholder="请详细描述质量瑕疵、短少或物流异常情况"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="creatingIssue" @click="handleCreateIssue">
              提交售后问题
            </el-button>
          </el-form-item>
        </el-form>

        <N1Table
          persist-key="CrmLifecycle:issues"
          :columns="issueColumns"
          :data="task.issues || []"
        >
          <template #issueType="{ row }">
            {{ getAfterSalesIssueTypeLabel(row.issueType) }}
          </template>
          <template #status="{ row }">
            <el-tag :type="getAfterSalesIssueStatusMeta(row.status).tagType" size="small">
              {{ getAfterSalesIssueStatusMeta(row.status).label }}
            </el-tag>
          </template>
          <template #action="{ row }">
            <el-button
              v-if="row.status === 0 || row.status === 1"
              v-hasPermi="'crm:after-sales:update'"
              link
              type="success"
              @click="handleResolveIssue(row)"
            >
              提交凭证并解决
            </el-button>
          </template>
        </N1Table>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type {
  CrmAfterSalesIssueType,
  CrmAfterSalesIssueVO,
  CrmAfterSalesTaskVO,
} from '@/api/crm/lifecycle'
import {
  CRM_AFTER_SALES_ISSUE_TYPE,
  CRM_AFTER_SALES_ISSUE_TYPE_OPTIONS,
  canCloseAfterSalesTask,
  closeAfterSalesTaskApi,
  createAfterSalesIssueApi,
  getAfterSalesIssueStatusMeta,
  getAfterSalesIssueTypeLabel,
  getAfterSalesTaskDetailApi,
  getAfterSalesTaskStatusMeta,
  getAfterSalesTaskTypeLabel,
  resolveAfterSalesIssueApi,
  updateAfterSalesTaskApi,
} from '@/api/crm/lifecycle'
import type { UserVO } from '@/api/system/user'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'AfterSalesTaskDrawer' })

defineProps<{
  users: UserVO[]
}>()

const emit = defineEmits<{ updated: [] }>()

const skuColumns: N1TableColumn[] = [
  { field: 'skuCode', title: 'SKU 编码', width: 140 },
  { field: 'productName', title: '商品名称', minWidth: 180 },
  { field: 'quantity', title: '交付数量', width: 100, align: 'right' },
  { field: 'unit', title: '单位', width: 80 },
]

const issueColumns: N1TableColumn[] = [
  { field: 'issueType', title: '问题类型', width: 120, slot: 'issueType' },
  { field: 'description', title: '问题描述', minWidth: 180 },
  { field: 'assigneeName', title: '处理人', width: 100 },
  { field: 'status', title: '状态', width: 95, slot: 'status' },
  { field: 'resolutionNote', title: '处理方案', minWidth: 150 },
  { field: 'createTime', title: '登记时间', minWidth: 160, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 135, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const savingFeedback = ref(false)
const closingTask = ref(false)
const creatingIssue = ref(false)
const showIssueForm = ref(false)
const task = ref<CrmAfterSalesTaskVO | null>(null)
const issueFormRef = ref<FormInstance>()

const feedbackForm = reactive({
  feedbackSummary: '',
})

const issueForm = reactive<{
  issueType: CrmAfterSalesIssueType
  severity: number
  assigneeId: string
  description: string
}>({
  issueType: CRM_AFTER_SALES_ISSUE_TYPE.QUALITY,
  severity: 2,
  assigneeId: '',
  description: '',
})

const issueRules: FormRules = {
  issueType: [{ required: true, message: '请选择问题类型', trigger: 'change' }],
  description: [{ required: true, message: '请填写问题描述', trigger: 'blur' }],
}

const canCloseTask = computed(() => canCloseAfterSalesTask(task.value?.issues))

async function open(taskId: string): Promise<void> {
  visible.value = true
  showIssueForm.value = false
  await loadDetail(taskId)
}

async function loadDetail(taskId: string): Promise<void> {
  loading.value = true
  try {
    const detail = await getAfterSalesTaskDetailApi(taskId)
    task.value = detail
    feedbackForm.feedbackSummary = detail.feedbackSummary ?? ''
  }
  finally {
    loading.value = false
  }
}

async function handleSaveFeedback(): Promise<void> {
  if (!task.value) {
    return
  }
  savingFeedback.value = true
  try {
    await updateAfterSalesTaskApi(task.value.id, {
      feedbackSummary: feedbackForm.feedbackSummary.trim() || undefined,
    })
    ElMessage.success('已保存售后反馈')
    await loadDetail(task.value.id)
    emit('updated')
  }
  finally {
    savingFeedback.value = false
  }
}

async function handleCloseTask(): Promise<void> {
  if (!task.value) {
    return
  }
  if (!canCloseTask.value) {
    ElMessage.error('尚有未解决的售后问题，门禁禁止关闭任务')
    return
  }
  closingTask.value = true
  try {
    await closeAfterSalesTaskApi(task.value.id)
    ElMessage.success('售后回访任务已关闭')
    await loadDetail(task.value.id)
    emit('updated')
  }
  finally {
    closingTask.value = false
  }
}

async function handleCreateIssue(): Promise<void> {
  const valid = await issueFormRef.value?.validate().catch(() => false)
  if (!valid || !task.value) {
    return
  }
  creatingIssue.value = true
  try {
    await createAfterSalesIssueApi({
      taskId: task.value.id,
      accountId: task.value.accountId,
      orderId: task.value.sourceOrderId,
      issueType: issueForm.issueType,
      severity: issueForm.severity,
      assigneeId: issueForm.assigneeId || undefined,
      description: issueForm.description.trim(),
    })
    ElMessage.success('已登记售后问题并锁定该客户定向推荐')
    issueForm.description = ''
    showIssueForm.value = false
    await loadDetail(task.value.id)
    emit('updated')
  }
  finally {
    creatingIssue.value = false
  }
}

async function handleResolveIssue(issue: CrmAfterSalesIssueVO): Promise<void> {
  const result = await ElMessageBox.prompt(
    '请填写处理方案与解决凭证说明（提交后将解除对应售后抑制锁定）',
    '解决售后问题',
    { inputPlaceholder: '例如：已补发备件运单 SF123456，客户确认签收正常' },
  ).catch(() => null)
  if (!result || !result.value?.trim() || !task.value) {
    return
  }
  await resolveAfterSalesIssueApi(issue.id, {
    resolutionNote: result.value.trim(),
  })
  ElMessage.success('售后问题已标记解决')
  await loadDetail(task.value.id)
  emit('updated')
}

defineExpose({ open })
</script>

<style scoped>
.drawer-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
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

.issue-create-box {
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}
</style>
