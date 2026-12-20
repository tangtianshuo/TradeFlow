<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 员工卡管理页：员工列表分页 + 新建编辑（含授权清单）+ 删除
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="query.keyword"
            placeholder="员工名称 / 职责描述"
            clearable
            style="width: 240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            placeholder="全部"
            clearable
            style="width: 120px"
            @change="handleQuery"
          >
            <el-option label="启用" :value="true" />
            <el-option label="停用" :value="false" />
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
            v-hasPermi="'ai:worker:save'"
            type="primary"
            @click="openCreate()"
          >
            新增员工
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        :columns="columns"
        :data="workerList"
        :loading="loading"
        :row-config="{ keyField: 'id' }"
      >
        <template #status="{ row }">
          <el-tag :type="row.status ? 'success' : 'info'" size="small">
            {{ row.status ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #monthlyBudget="{ row }">
          {{ row.monthlyBudget == null || row.monthlyBudget === 0 ? '不限' : `¥${Number(row.monthlyBudget).toFixed(2)}` }}
        </template>
        <template #createTime="{ row }">
          {{ dateTimeFormatter({ cellValue: row.createTime }) }}
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'ai:worker:save'"
            link
            type="primary"
            @click="openEdit(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'ai:task:create'"
            link
            type="primary"
            @click="$router.push({ path: '/ai/task', query: { workerId: row.id } })"
          >
            派单
          </el-button>
          <el-button
            v-hasPermi="'ai:worker:delete'"
            link
            type="danger"
            @click="handleDelete(row)"
          >
            删除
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

    <WorkerSaveDialog ref="saveDialogRef" @saved="loadPage" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { AiWorkerVO } from '@/api/ai/worker'
import { deleteAiWorkerApi, getAiWorkerPageApi } from '@/api/ai/worker'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import WorkerSaveDialog from '@/views/ai/worker/components/WorkerSaveDialog.vue'

defineOptions({ name: 'AiWorker' })

const columns: N1TableColumn[] = [
  { field: 'name', title: '员工名称', minWidth: 140 },
  { field: 'roleDesc', title: '职责描述', minWidth: 220, showOverflow: true },
  { field: 'ownerName', title: '主人', width: 110 },
  { field: 'status', title: '状态', width: 80, align: 'center', slot: 'status' },
  { field: 'monthlyBudget', title: '月度预算', width: 110, align: 'center', slot: 'monthlyBudget' },
  { field: 'createTime', title: '创建时间', width: 170, formatter: dateTimeFormatter, slot: 'createTime' },
  { field: 'action', title: '操作', width: 180, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const workerList = ref<AiWorkerVO[]>([])
const total = ref(0)
const query = reactive<{ pageNo: number, pageSize: number, keyword?: string, status?: boolean }>({
  pageNo: 1,
  pageSize: 20,
})

const saveDialogRef = ref<InstanceType<typeof WorkerSaveDialog>>()

async function loadPage(): Promise<void> {
  loading.value = true
  try {
    const result = await getAiWorkerPageApi({ ...query })
    workerList.value = result.list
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

function openCreate(): void {
  saveDialogRef.value?.open()
}

function openEdit(row: AiWorkerVO): void {
  saveDialogRef.value?.open(row.id)
}

async function handleDelete(row: AiWorkerVO): Promise<void> {
  await ElMessageBox.confirm(`确认删除 AI 员工「${row.name}」？`, '删除确认', { type: 'warning' })
  await deleteAiWorkerApi(row.id)
  ElMessage.success('已删除')
  loadPage()
}

onMounted(loadPage)
</script>
