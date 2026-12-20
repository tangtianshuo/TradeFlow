<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 任务中心页：任务分页列表 + 派单弹窗 + 撤单 + 待审批入口 + 详情跳转
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="query.keyword"
            placeholder="任务标题 / 目标"
            clearable
            style="width: 220px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            placeholder="全部"
            clearable
            style="width: 130px"
            @change="handleQuery"
          >
            <el-option
              v-for="item in AI_TASK_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
          <el-button @click="handleReset">
            重置
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'ai:task:create'"
            type="primary"
            @click="dispatchVisible = true"
          >
            派单
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        :columns="columns"
        :data="taskList"
        :loading="loading"
        :row-config="{ keyField: 'id' }"
      >
        <template #status="{ row }">
          <el-tag :type="getAiTaskStatusMeta(row.status).tagType" size="small">
            {{ getAiTaskStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #triggerType="{ row }">
          {{ AI_TASK_TRIGGER_LABELS[row.triggerType] ?? row.triggerType }}
        </template>
        <template #createTime="{ row }">
          {{ dateTimeFormatter({ cellValue: row.createTime }) }}
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'ai:task:query'"
            link
            type="primary"
            @click="openDetail(row.id)"
          >
            详情
          </el-button>
          <el-button
            v-if="row.status === AI_TASK_STATUS.DRAFT || row.status === AI_TASK_STATUS.AWAITING_APPROVAL"
            v-hasPermi="'ai:task:cancel'"
            link
            type="danger"
            @click="handleCancel(row)"
          >
            撤单
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="total"
        :current-page="query.pageNo"
        :page-size="query.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </el-card>

    <el-dialog v-model="dispatchVisible" title="派单" width="620px" destroy-on-close>
      <el-form label-width="96px">
        <el-form-item label="承接员工" required>
          <el-select v-model="dispatchForm.workerId" filterable placeholder="选择 AI 员工" style="width: 100%">
            <el-option
              v-for="worker in workerOptions"
              :key="worker.id"
              :label="worker.name"
              :value="worker.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="任务标题" required>
          <el-input v-model="dispatchForm.title" placeholder="如：起草询盘回复" maxlength="200" />
        </el-form-item>
        <el-form-item label="任务目标" required>
          <el-input
            v-model="dispatchForm.goal"
            type="textarea"
            :rows="4"
            placeholder="AI 执行的主指令（越具体越好）"
            maxlength="5000"
          />
        </el-form-item>
        <el-form-item label="需审批">
          <el-switch v-model="dispatchForm.requireApproval" />
          <span class="form-tip">开启后 AI 产出需主人审批采纳</span>
        </el-form-item>
        <el-form-item label="来源标识">
          <el-input v-model="dispatchForm.bizRef" placeholder="如 inquiry:INQ-2026xxxx（可空）" maxlength="160" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dispatchVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="dispatching" @click="handleDispatch">
          派单
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { AiTaskVO } from '@/api/ai/task'
import {
  AI_TASK_STATUS,
  AI_TASK_STATUS_OPTIONS,
  AI_TASK_TRIGGER_LABELS,
  cancelAiTaskApi,
  createAiTaskApi,
  getAiTaskPageApi,
  getAiTaskStatusMeta,
} from '@/api/ai/task'
import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'AiTask' })

const route = useRoute()
const router = useRouter()

const columns: N1TableColumn[] = [
  { field: 'title', title: '任务标题', minWidth: 180 },
  { field: 'workerName', title: '承接员工', width: 120 },
  { field: 'status', title: '状态', width: 90, align: 'center', slot: 'status' },
  { field: 'triggerType', title: '触发', width: 70, align: 'center', slot: 'triggerType' },
  { field: 'stepCount', title: '步数', width: 70, align: 'center' },
  { field: 'requireApproval', title: '需审批', width: 80, align: 'center', formatter: ({ cellValue }) => (cellValue ? '是' : '否') },
  { field: 'createTime', title: '创建时间', width: 170, slot: 'createTime' },
  { field: 'action', title: '操作', width: 140, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const taskList = ref<AiTaskVO[]>([])
const total = ref(0)
const query = reactive<{ pageNo: number, pageSize: number, keyword?: string, status?: number, workerId?: string }>({
  pageNo: 1,
  pageSize: 20,
})

const dispatchVisible = ref(false)
const dispatching = ref(false)
const workerOptions = ref<AiWorkerVO[]>([])
const dispatchForm = reactive({
  workerId: '',
  title: '',
  goal: '',
  requireApproval: false,
  bizRef: '',
})

async function loadPage(): Promise<void> {
  loading.value = true
  try {
    const result = await getAiTaskPageApi({ ...query })
    taskList.value = result.list
    total.value = result.total
  }
  finally {
    loading.value = false
  }
}

function handleQuery(): void {
  query.pageNo = 1
  loadPage()
}

function handleReset(): void {
  query.keyword = undefined
  query.status = undefined
  handleQuery()
}

function handlePageChange(page: number): void {
  query.pageNo = page
  loadPage()
}

function handleSizeChange(size: number): void {
  query.pageSize = size
  query.pageNo = 1
  loadPage()
}

function openDetail(id: string): void {
  router.push(`/ai/task/${id}`)
}

async function handleCancel(row: AiTaskVO): Promise<void> {
  await ElMessageBox.confirm(`确认撤单「${row.title}」？`, '撤单确认', { type: 'warning' })
  await cancelAiTaskApi(row.id)
  ElMessage.success('已撤单')
  loadPage()
}

async function loadWorkerOptions(): Promise<void> {
  const result = await getAiWorkerPageApi({ pageNo: 1, pageSize: 100, status: true })
  workerOptions.value = result.list
}

async function handleDispatch(): Promise<void> {
  if (!dispatchForm.workerId || !dispatchForm.title.trim() || !dispatchForm.goal.trim()) {
    ElMessage.warning('请补全承接员工、任务标题与任务目标')
    return
  }
  dispatching.value = true
  try {
    await createAiTaskApi({
      workerId: dispatchForm.workerId,
      title: dispatchForm.title.trim(),
      goal: dispatchForm.goal.trim(),
      requireApproval: dispatchForm.requireApproval,
      bizRef: dispatchForm.bizRef || null,
    })
    ElMessage.success('已派单')
    dispatchVisible.value = false
    dispatchForm.workerId = ''
    dispatchForm.title = ''
    dispatchForm.goal = ''
    dispatchForm.requireApproval = false
    dispatchForm.bizRef = ''
    loadPage()
  }
  finally {
    dispatching.value = false
  }
}

onMounted(() => {
  // 支持员工卡页「派单」按钮带 workerId 直达
  const workerId = route.query.workerId
  if (typeof workerId === 'string' && workerId) {
    dispatchForm.workerId = workerId
    dispatchVisible.value = true
  }
  loadWorkerOptions()
  loadPage()
})
</script>

<style scoped>
.form-tip {
  margin-left: 8px;
  font-size: 12px;
  color: var(--n1-text-secondary);
}
</style>
