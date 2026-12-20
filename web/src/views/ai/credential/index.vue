<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 凭据保管库页：按员工分页 + 录入/更新弹窗（明文只进不回，列表仅元数据）
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="归属员工">
          <el-select
            v-model="query.workerId"
            filterable
            clearable
            placeholder="全部"
            style="width: 200px"
            @change="handleQuery"
          >
            <el-option
              v-for="worker in workerOptions"
              :key="worker.id"
              :label="worker.name"
              :value="worker.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'ai:credential:manage'"
            type="primary"
            @click="openCreate()"
          >
            录入凭据
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        :columns="columns"
        :data="credentialList"
        :loading="loading"
        :row-config="{ keyField: 'id' }"
      >
        <template #createTime="{ row }">
          {{ dateTimeFormatter({ cellValue: row.createTime }) }}
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'ai:credential:manage'"
            link
            type="primary"
            @click="openUpdate(row)"
          >
            更新
          </el-button>
          <el-button
            v-hasPermi="'ai:credential:manage'"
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
        :page-sizes="[10, 20, 50]"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </el-card>

    <el-dialog
      v-model="editVisible"
      :title="editingId ? '更新凭据' : '录入凭据'"
      width="560px"
      destroy-on-close
    >
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="凭据加密落库后不可查看明文；更新为全量覆盖。请勿在平台外存储本页输入内容。"
      />
      <el-form label-width="96px" class="credential-form">
        <el-form-item v-if="!editingId" label="归属员工" required>
          <el-select v-model="editForm.workerId" filterable placeholder="选择 AI 员工" style="width: 100%">
            <el-option
              v-for="worker in workerOptions"
              :key="worker.id"
              :label="worker.name"
              :value="worker.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="!editingId" label="平台标识" required>
          <el-input v-model="editForm.platform" placeholder="如 alibaba_intl（小写下划线）" maxlength="40" />
        </el-form-item>
        <el-form-item label="登录名">
          <el-input v-model="editForm.username" autocomplete="off" />
        </el-form-item>
        <el-form-item label="口令">
          <el-input v-model="editForm.password" type="password" autocomplete="new-password" show-password />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">
          确定
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import type { AiCredentialVO } from '@/api/ai/credential'
import {
  createAiCredentialApi,
  deleteAiCredentialApi,
  getAiCredentialPageApi,
  updateAiCredentialApi,
} from '@/api/ai/credential'
import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'AiCredential' })

const columns: N1TableColumn[] = [
  { field: 'platform', title: '平台标识', minWidth: 160 },
  { field: 'keyVersion', title: '密钥版本', width: 90, align: 'center' },
  { field: 'createTime', title: '录入时间', width: 170, slot: 'createTime' },
  { field: 'action', title: '操作', width: 140, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const credentialList = ref<AiCredentialVO[]>([])
const total = ref(0)
const query = reactive<{ pageNo: number, pageSize: number, workerId?: string }>({
  pageNo: 1,
  pageSize: 20,
})

const workerOptions = ref<AiWorkerVO[]>([])
const editVisible = ref(false)
const submitting = ref(false)
const editingId = ref<string | null>(null)
const editingWorkerId = ref('')
const editForm = reactive({
  workerId: '',
  platform: '',
  username: '',
  password: '',
})

async function loadPage(): Promise<void> {
  loading.value = true
  try {
    const result = await getAiCredentialPageApi({ ...query })
    credentialList.value = result.list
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
  editingId.value = null
  editingWorkerId.value = ''
  editForm.workerId = query.workerId ?? ''
  editForm.platform = ''
  editForm.username = ''
  editForm.password = ''
  editVisible.value = true
}

function openUpdate(row: AiCredentialVO): void {
  editingId.value = row.id
  editingWorkerId.value = row.workerId
  editForm.username = ''
  editForm.password = ''
  editVisible.value = true
}

async function handleSubmit(): Promise<void> {
  if (editingId.value) {
    const payload: Record<string, unknown> = {}
    if (editForm.username)
      payload.username = editForm.username
    if (editForm.password)
      payload.password = editForm.password
    if (Object.keys(payload).length === 0) {
      ElMessage.warning('请至少填写一项要更新的内容')
      return
    }
    submitting.value = true
    try {
      await updateAiCredentialApi(editingId.value, payload)
      ElMessage.success('凭据已更新')
    }
    finally {
      submitting.value = false
    }
  }
  else {
    if (!editForm.workerId || !editForm.platform.trim()) {
      ElMessage.warning('请选择归属员工并填写平台标识')
      return
    }
    const payload: Record<string, unknown> = {}
    if (editForm.username)
      payload.username = editForm.username
    if (editForm.password)
      payload.password = editForm.password
    submitting.value = true
    try {
      await createAiCredentialApi({
        workerId: editForm.workerId,
        platform: editForm.platform.trim(),
        payload,
      })
      ElMessage.success('凭据已加密录入')
    }
    finally {
      submitting.value = false
    }
  }
  editVisible.value = false
  loadPage()
}

async function handleDelete(row: AiCredentialVO): Promise<void> {
  await ElMessageBox.confirm(`确认删除「${row.platform}」凭据？`, '删除确认', { type: 'warning' })
  await deleteAiCredentialApi(row.id)
  ElMessage.success('已删除')
  loadPage()
}

async function loadWorkerOptions(): Promise<void> {
  const result = await getAiWorkerPageApi({ pageNo: 1, pageSize: 100 })
  workerOptions.value = result.list
}

onMounted(() => {
  loadWorkerOptions()
  loadPage()
})
</script>

<style scoped>
.credential-form {
  margin-top: 16px;
}
</style>
