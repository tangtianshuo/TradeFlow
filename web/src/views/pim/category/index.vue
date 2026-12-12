<!--
  作者: Void
  创建: 2026-12-11

  描述: 商品中心（PIM）类目树管理页：树形列表过滤 + 新增根/子类目 + 编辑 + 删除
-->
<template>
  <div class="page-container">
    <el-card>
      <el-form class="search-bar" inline @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="queryKeyword"
            placeholder="类目编码 / 中英文名称"
            clearable
            style="width: 240px"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="queryStatus"
            placeholder="全部"
            clearable
            style="width: 120px"
          >
            <el-option label="启用" :value="1" />
            <el-option label="停用" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button @click="loadTree">
            刷新
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'pim:category:create'"
            type="primary"
            @click="openCreate()"
          >
            新增根类目
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="table-card">
      <N1Table
        :columns="columns"
        :data="filteredTree"
        :loading="loading"
        :tree-config="{ children: 'children', expandAll: true }"
        :row-config="{ keyField: 'id' }"
      >
        <template #nameZh="{ row }">
          {{ row.nameI18n?.['zh-CN'] || '-' }}
        </template>
        <template #nameEn="{ row }">
          {{ row.nameI18n?.en || '-' }}
        </template>
        <template #status="{ row }">
          <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
            {{ row.status === 1 ? '启用' : '停用' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'pim:category:create'"
            link
            type="primary"
            @click="openCreate(row.id)"
          >
            加子类
          </el-button>
          <el-button
            v-hasPermi="'pim:category:update'"
            link
            type="primary"
            @click="openUpdate(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'pim:category:delete'"
            link
            type="danger"
            @click="handleDelete(row)"
          >
            删除
          </el-button>
        </template>
      </N1Table>
    </el-card>

    <CategorySaveDialog
      ref="saveDialogRef"
      :categories="rawTree"
      @saved="loadTree"
    />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, ref } from 'vue'

import type { PimCategoryVO } from '@/api/pim/category'
import { deleteCategoryApi, formatI18nText, getCategoryTreeApi } from '@/api/pim/category'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'
import CategorySaveDialog from '@/views/pim/category/components/CategorySaveDialog.vue'

defineOptions({ name: 'PimCategory' })

const columns: N1TableColumn[] = [
  { field: 'code', title: '类目编码', minWidth: 180, treeNode: true },
  { field: 'nameZh', title: '中文名称', minWidth: 160, slot: 'nameZh' },
  { field: 'nameEn', title: '英文名称', minWidth: 180, slot: 'nameEn' },
  { field: 'sort', title: '排序', width: 80, align: 'center' },
  { field: 'status', title: '状态', width: 90, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 170, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 180, fixed: 'right', slot: 'action' },
]

const loading = ref(false)
const rawTree = ref<PimCategoryVO[]>([])
const queryKeyword = ref('')
const queryStatus = ref<number | undefined>(undefined)

const saveDialogRef = ref<InstanceType<typeof CategorySaveDialog>>()

/** 树过滤：命中节点保留祖先链 */
const filteredTree = computed<PimCategoryVO[]>(() => {
  const keyword = queryKeyword.value.trim().toLowerCase()
  const status = queryStatus.value
  if (!keyword && status === undefined) {
    return rawTree.value
  }
  const filterNodes = (nodes: PimCategoryVO[]): PimCategoryVO[] =>
    nodes
      .map(node => ({
        ...node,
        children: node.children ? filterNodes(node.children) : [],
      }))
      .filter((node) => {
        const matchKeyword =
          !keyword
          || node.code.toLowerCase().includes(keyword)
          || (node.nameI18n?.['zh-CN'] ?? '').toLowerCase().includes(keyword)
          || (node.nameI18n?.en ?? '').toLowerCase().includes(keyword)
        const matchStatus = status === undefined || node.status === status
        return (matchKeyword && matchStatus) || (node.children && node.children.length > 0)
      })
  return filterNodes(rawTree.value)
})

onMounted(() => {
  loadTree()
})

async function loadTree(): Promise<void> {
  loading.value = true
  try {
    rawTree.value = await getCategoryTreeApi()
  }
  finally {
    loading.value = false
  }
}

function openCreate(parentId?: string): void {
  saveDialogRef.value?.open(undefined, parentId ?? null)
}

function openUpdate(category: PimCategoryVO): void {
  saveDialogRef.value?.open(category)
}

async function handleDelete(category: PimCategoryVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定删除类目「${formatI18nText(category.nameI18n)}」吗？存在子类目或挂靠商品时无法删除。`,
    '删除确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteCategoryApi(category.id)
  ElMessage.success('删除成功')
  loadTree()
}
</script>
