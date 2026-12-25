<!--
  作者: Void
  创建: 2026-12-11

  描述: 批量选品分配至站点弹窗：从企业产品主档多选在售/草稿产品分配至目标站点
-->
<template>
  <el-dialog
    v-model="visible"
    title="批量选品分配至站点"
    width="680px"
    :close-on-click-modal="false"
    @closed="resetState"
  >
    <el-form label-width="95px" class="assign-form">
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="目标站点">
            <el-select
              v-model="targetSiteId"
              placeholder="选择站点"
              style="width: 100%"
            >
              <el-option
                v-for="site in sites"
                :key="site.id"
                :label="`${site.name} (${site.code})`"
                :value="site.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="直接上架">
            <el-switch v-model="publishImmediately" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="检索主档">
        <div class="search-row">
          <el-input
            v-model="keyword"
            placeholder="SPU 编码 / 产品名"
            clearable
            @keyup.enter="loadProducts"
          />
          <el-button @click="loadProducts">
            查询
          </el-button>
        </div>
      </el-form-item>
    </el-form>

    <N1Table
      persist-key="PimSiteProduct:assignCandidates"
      :columns="columns"
      :data="candidates"
      :loading="loading"
    >
      <template #select="{ row }">
        <el-checkbox
          :model-value="selectedSet.has(row.id)"
          :disabled="row.status === PIM_ITEM_STATUS.DISABLED"
          @change="toggleSelect(row.id, $event)"
        />
      </template>
      <template #name="{ row }">
        {{ formatI18nText(row.nameI18n) }}
      </template>
      <template #status="{ row }">
        <el-tag :type="getPimItemStatusMeta(row.status).tagType" size="small">
          {{ getPimItemStatusMeta(row.status).label }}
        </el-tag>
      </template>
    </N1Table>

    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="!targetSiteId || selectedIds.length === 0"
        @click="handleSubmit"
      >
        分配已选 ({{ selectedIds.length }})
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import { formatI18nText } from '@/api/pim/category'
import type { PimProductVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  getPimItemStatusMeta,
  getProductPageApi,
} from '@/api/pim/product'
import { batchAssignSiteProductsApi } from '@/api/pim/site-product'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ assigned: [] }>()

const columns: N1TableColumn[] = [
  { field: 'select', title: '选', width: 50, align: 'center', slot: 'select' },
  { field: 'spuCode', title: 'SPU 编码', minWidth: 140 },
  { field: 'nameI18n', title: '产品名称', minWidth: 180, slot: 'name' },
  { field: 'status', title: '主档状态', width: 95, slot: 'status' },
]

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const targetSiteId = ref('')
const publishImmediately = ref(false)
const keyword = ref('')
const candidates = ref<PimProductVO[]>([])
const selectedIds = ref<string[]>([])

const selectedSet = computed(() => new Set(selectedIds.value))

async function open(defaultSiteId?: string): Promise<void> {
  targetSiteId.value = defaultSiteId ?? ''
  selectedIds.value = []
  visible.value = true
  await loadProducts()
}

function resetState(): void {
  selectedIds.value = []
  keyword.value = ''
}

async function loadProducts(): Promise<void> {
  loading.value = true
  try {
    const page = await getProductPageApi({
      pageNo: 1,
      pageSize: 50,
      keyword: keyword.value.trim() || undefined,
    })
    candidates.value = page.list
  }
  finally {
    loading.value = false
  }
}

function toggleSelect(id: string, checked: unknown): void {
  if (checked) {
    if (!selectedSet.value.has(id)) {
      selectedIds.value = [...selectedIds.value, id]
    }
  }
  else {
    selectedIds.value = selectedIds.value.filter(item => item !== id)
  }
}

async function handleSubmit(): Promise<void> {
  if (!targetSiteId.value || selectedIds.value.length === 0) {
    return
  }
  submitting.value = true
  try {
    const res = await batchAssignSiteProductsApi({
      siteId: targetSiteId.value,
      productIds: selectedIds.value,
      isPublished: publishImmediately.value,
    })
    const skipSuffix = res.skippedCount > 0 ? `（跳过已存在 ${res.skippedCount} 个）` : ''
    ElMessage.success(`成功新增分配 ${res.assignedCount} 个产品${skipSuffix}`)
    visible.value = false
    emit('assigned')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.search-row {
  display: flex;
  gap: 8px;
  width: 100%;
}
</style>
