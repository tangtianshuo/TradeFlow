<!--
  作者: Void
  创建: 2026-12-16

  描述: AI 技能管理页：技能列表 + 新建/编辑 + 生成器起草（人工确认后安装）+ 员工装载分配
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="query.keyword"
            placeholder="技能标题 / 标识"
            clearable
            style="width: 220px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleQuery">
            查询
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button v-hasPermi="'ai:skill:manage'" @click="generatorVisible = true">
            技能生成器
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'ai:skill:manage'"
            type="primary"
            @click="openCreate"
          >
            新建技能
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        :columns="columns"
        :data="skillList"
        :loading="loading"
        :row-config="{ keyField: 'id' }"
      >
        <template #source="{ row }">
          <el-tag size="small" :type="row.source === 'builtin' ? 'warning' : row.source === 'generated' ? 'primary' : 'info'">
            {{ row.source === 'builtin' ? '内置' : row.source === 'generated' ? '生成' : '导入' }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="row.status ? 'success' : 'info'" size="small">
            {{ row.status ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #createTime="{ row }">
          {{ dateTimeFormatter({ cellValue: row.createTime }) }}
        </template>
        <template #action="{ row }">
          <el-button v-hasPermi="'ai:skill:manage'" link type="primary" @click="openEdit(row)">
            编辑
          </el-button>
          <el-button v-hasPermi="'ai:skill:manage'" link type="primary" @click="openAssign(row)">
            分配
          </el-button>
          <el-button v-hasPermi="'ai:skill:manage'" link type="danger" @click="handleDelete(row)">
            删除
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next"
        :total="total"
        :current-page="query.pageNo"
        :page-size="query.pageSize"
        @current-change="handlePageChange"
      />
    </el-card>

    <!-- 新建/编辑弹窗 -->
    <el-dialog v-model="editVisible" :title="editingId ? '编辑技能' : '新建技能'" width="720px" destroy-on-close>
      <el-form label-width="86px">
        <el-form-item v-if="!editingId" label="技能名" required>
          <el-input v-model="editForm.name" placeholder="小写下划线，如 inquiry_reply" maxlength="60" />
        </el-form-item>
        <el-form-item label="标题" required>
          <el-input v-model="editForm.title" maxlength="80" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="editForm.description" maxlength="300" />
        </el-form-item>
        <el-form-item label="说明书" required>
          <el-input
            v-model="editForm.instructions"
            type="textarea"
            :rows="10"
            placeholder="Markdown 技能说明书（注入员工 system prompt；要求先查证事实、禁止编造）"
          />
        </el-form-item>
        <el-form-item label="随挂工具">
          <el-select
            v-model="editForm.tools"
            multiple
            clearable
            filterable
            placeholder="选择该技能预计使用的站内工具（可留空）"
            style="width: 100%"
          >
            <el-option
              v-for="tool in toolCatalog"
              :key="tool.name"
              :value="tool.name"
              :label="tool.name"
            >
              <div class="tool-option">
                <span class="tool-name">{{ tool.name }}</span>
                <span class="tool-desc">{{ tool.description }}</span>
              </div>
            </el-option>
          </el-select>
          <div class="tool-tip">
            仅作能力声明不提权：员工具备对应权限点时工具才实际生效，技能装载后提示注入执行上下文。
          </div>
        </el-form-item>
        <el-form-item v-if="editingId" label="启用">
          <el-switch v-model="editForm.status" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">
          保存
        </el-button>
      </template>
    </el-dialog>

    <!-- 生成器弹窗（起草 → 预览确认 → 安装） -->
    <el-dialog v-model="generatorVisible" title="技能生成器" width="720px" destroy-on-close>
      <el-form label-width="86px">
        <el-form-item label="需求描述" required>
          <el-input
            v-model="generatorForm.requirement"
            type="textarea"
            :rows="4"
            placeholder="描述你希望 AI 员工具备的能力，如：根据询盘内容自动起草带商品引用的英文报价回复"
          />
        </el-form-item>
        <el-form-item v-if="draft" label="草稿预览">
          <div class="draft-preview">
            <div class="draft-meta">
              {{ draft.name }} · {{ draft.title }} · {{ draft.description }}
            </div>
            <pre class="draft-instructions">{{ draft.instructions }}</pre>
            <div class="draft-tip">
              请确认草稿内容后安装（技能将注入员工 system prompt，可再编辑）。
            </div>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="generatorVisible = false">
          取消
        </el-button>
        <el-button v-if="!draft" type="primary" :loading="generating" @click="handleGenerate">
          生成草稿
        </el-button>
        <el-button v-else type="success" :loading="submitting" @click="handleInstall">
          确认安装
        </el-button>
      </template>
    </el-dialog>

    <!-- 分配弹窗 -->
    <el-dialog v-model="assignVisible" title="分配给员工" width="480px" destroy-on-close>
      <el-checkbox-group v-model="assignForm.workerIds">
        <div v-for="worker in workerOptions" :key="worker.id" class="assign-row">
          <el-checkbox :value="worker.id" :label="worker.name" />
          <span class="assign-desc">{{ worker.roleDesc || 'AI 员工' }}</span>
        </div>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="assignVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleAssign">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'

import {
  assignAiSkillApi,
  createAiSkillApi,
  deleteAiSkillApi,
  generateAiSkillApi,
  getAiSkillPageApi,
  getAiSkillToolCatalogApi,
  updateAiSkillApi,
} from '@/api/ai/skill'
import type { AiSkillVO, AiToolCatalogEntry  } from '@/api/ai/skill'
import type { AiWorkerVO } from '@/api/ai/worker'
import { getAiWorkerPageApi } from '@/api/ai/worker'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

defineOptions({ name: 'AiSkill' })

const columns: N1TableColumn[] = [
  { field: 'title', title: '标题', minWidth: 140 },
  { field: 'name', title: '标识', minWidth: 140 },
  { field: 'description', title: '描述', minWidth: 220, showOverflow: true },
  { field: 'version', title: '版本', width: 70, align: 'center' },
  { field: 'source', title: '来源', width: 80, align: 'center', slot: 'source' },
  { field: 'status', title: '状态', width: 80, align: 'center', slot: 'status' },
  { field: 'createTime', title: '创建时间', width: 170, formatter: dateTimeFormatter, slot: 'createTime' },
  { field: 'action', title: '操作', width: 180, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const skillList = ref<AiSkillVO[]>([])
const total = ref(0)
const query = reactive({ pageNo: 1, pageSize: 20, keyword: '' })

const editVisible = ref(false)
const submitting = ref(false)
const editingId = ref('')
const editForm = reactive({ name: '', title: '', description: '', instructions: '', tools: [] as string[], status: true })
/** 随挂工具目录（弹窗首次打开时加载，server 单一事实源） */
const toolCatalog = ref<AiToolCatalogEntry[]>([])

const generatorVisible = ref(false)
const generating = ref(false)
const draft = ref<{ name: string, title: string, description: string, instructions: string } | null>(null)
const generatorForm = reactive({ requirement: '' })

const assignVisible = ref(false)
const assignForm = reactive({ workerId: '', workerIds: [] as string[] })
const workerOptions = ref<AiWorkerVO[]>([])

async function loadPage(): Promise<void> {
  loading.value = true
  try {
    const result = await getAiSkillPageApi({ ...query })
    skillList.value = result.list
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

function openCreate(): void {
  editingId.value = ''
  editForm.name = ''
  editForm.title = ''
  editForm.description = ''
  editForm.instructions = ''
  editForm.tools = []
  editForm.status = true
  void loadToolCatalog()
  editVisible.value = true
}

function openEdit(row: AiSkillVO): void {
  editingId.value = row.id
  editForm.name = row.name
  editForm.title = row.title
  editForm.description = row.description
  editForm.instructions = row.instructions
  editForm.tools = [...(row.tools ?? [])]
  editForm.status = row.status
  void loadToolCatalog()
  editVisible.value = true
}

/** 随挂工具目录：仅拉一次，失败不打断编辑（保存侧仍有白名单校验兜底） */
async function loadToolCatalog(): Promise<void> {
  if (toolCatalog.value.length > 0)
    return
  try {
    toolCatalog.value = await getAiSkillToolCatalogApi()
  }
  catch {
    console.error('随挂工具目录加载失败')
  }
}

async function handleSubmit(): Promise<void> {
  if (!editForm.name.trim() || !editForm.title.trim() || editForm.instructions.length < 20) {
    ElMessage.warning('请补全技能名、标题，说明书至少 20 字')
    return
  }
  submitting.value = true
  try {
    if (editingId.value) {
      await updateAiSkillApi(editingId.value, {
        title: editForm.title,
        description: editForm.description,
        instructions: editForm.instructions,
        tools: editForm.tools,
        status: editForm.status,
      })
      ElMessage.success('已保存（已分配员工即时生效新版本）')
    }
    else {
      await createAiSkillApi({ ...editForm, source: 'generated' })
      ElMessage.success('已创建')
    }
    editVisible.value = false
    loadPage()
  }
  finally {
    submitting.value = false
  }
}

async function handleGenerate(): Promise<void> {
  if (generatorForm.requirement.trim().length < 5) {
    ElMessage.warning('请描述能力需求（至少 5 个字符）')
    return
  }
  generating.value = true
  try {
    draft.value = await generateAiSkillApi(generatorForm.requirement.trim())
  }
  finally {
    generating.value = false
  }
}

async function handleInstall(): Promise<void> {
  if (!draft.value)
    return
  submitting.value = true
  try {
    await createAiSkillApi({ ...draft.value, source: 'generated' })
    ElMessage.success('技能已安装')
    generatorVisible.value = false
    draft.value = null
    generatorForm.requirement = ''
    loadPage()
  }
  finally {
    submitting.value = false
  }
}

async function openAssign(row: AiSkillVO): Promise<void> {
  const result = await getAiWorkerPageApi({ pageNo: 1, pageSize: 100 })
  workerOptions.value = result.list
  assignForm.workerId = ''
  assignForm.workerIds = []
  assignVisible.value = true
  // 记录当前分配的技能所属行（分配弹窗按员工维度全量重设该技能的装载员工）
  assignTargetSkillId.value = row.id
  // 回显：查哪些员工已装载该技能——M3 简化：由后端详情接口返回 workerCount，此处默认空选
  void row
}

const assignTargetSkillId = ref('')

async function handleAssign(): Promise<void> {
  if (!assignTargetSkillId.value)
    return
  // 逐员工把该技能加入其装载清单（M3 简化：仅添加，不清除既有）
  submitting.value = true
  try {
    for (const workerId of assignForm.workerIds) {
      await assignAiSkillApi(workerId, [assignTargetSkillId.value])
    }
    ElMessage.success('分配完成')
    assignVisible.value = false
  }
  finally {
    submitting.value = false
  }
}

async function handleDelete(row: AiSkillVO): Promise<void> {
  await ElMessageBox.confirm(`确认删除技能「${row.title}」？（员工装载关系将一并移除）`, '删除确认', { type: 'warning' })
  await deleteAiSkillApi(row.id)
  ElMessage.success('已删除')
  loadPage()
}

onMounted(loadPage)
</script>

<style scoped>
.draft-preview {
  width: 100%;
  padding: 12px;
  border-radius: 8px;
  background: var(--n1-fill-color-light, rgba(0, 0, 0, 0.04));
}

.draft-meta {
  margin-bottom: 8px;
  font-weight: 600;
  font-size: 13px;
}

.draft-instructions {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 260px;
  overflow-y: auto;
}

.draft-tip {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-color-warning);
}

.assign-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
}

.assign-desc {
  font-size: 12px;
  color: var(--n1-text-secondary, #9ca3af);
}

.tool-option {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.tool-name {
  flex-shrink: 0;
  font-family: monospace;
}

.tool-desc {
  overflow: hidden;
  font-size: 12px;
  color: var(--n1-text-secondary, #9ca3af);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-tip {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--n1-text-secondary, #9ca3af);
}
</style>
