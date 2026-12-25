<!--
  作者: Void
  创建: 2026-12-11

  描述: 商品中心（PIM）产品与 SKU 管理页：SPU 分页 CRUD + SKU 现行/历史别名检索 + 改码与版本快照抽屉
-->
<template>
  <div class="page-container">
    <el-card>
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="产品主档 (SPU)" name="product">
          <el-form class="search-bar" inline :model="productQuery" @submit.prevent>
            <el-form-item label="关键词">
              <el-input
                v-model="productQuery.keyword"
                placeholder="SPU 编码 / 名称 / 型号 / 材质"
                clearable
                @keyup.enter="handleProductQuery"
              />
            </el-form-item>
            <el-form-item label="类目">
              <el-tree-select
                v-model="productQuery.categoryId"
                :data="categoryTreeOptions"
                :props="{ label: 'label', value: 'id', children: 'children' }"
                check-strictly
                clearable
                placeholder="全部类目"
                style="width: 180px"
                @change="handleProductQuery"
              />
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="productQuery.status"
                placeholder="全部"
                clearable
                style="width: 120px"
                @change="handleProductQuery"
              >
                <el-option
                  v-for="item in PIM_ITEM_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleProductQuery">
                查询
              </el-button>
              <el-button @click="handleProductReset">
                重置
              </el-button>
            </el-form-item>
            <el-form-item>
              <el-button
                v-if="canOpenWizard"
                type="primary"
                @click="openCreateWizard()"
              >
                + 向导式新增产品
              </el-button>
              <el-button
                v-hasPermi="'pim:product:create'"
                plain
                @click="openCreateProduct"
              >
                快速建档
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <el-tab-pane label="SKU 检索与版本历史" name="sku">
          <el-form class="search-bar" inline :model="skuQuery" @submit.prevent>
            <el-form-item label="SKU / 别名">
              <el-input
                v-model="skuQuery.keyword"
                placeholder="现行 SKU 编码或历史别名"
                clearable
                style="width: 240px"
                @keyup.enter="handleSkuQuery"
              />
            </el-form-item>
            <el-form-item label="状态">
              <el-select
                v-model="skuQuery.status"
                placeholder="全部"
                clearable
                style="width: 120px"
                @change="handleSkuQuery"
              >
                <el-option
                  v-for="item in PIM_ITEM_STATUS_OPTIONS"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleSkuQuery">
                检索
              </el-button>
              <el-button @click="handleSkuReset">
                重置
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <el-card v-if="activeTab === 'product'" class="table-card">
      <N1Table
        persist-key="PimProduct:spu"
        :columns="productColumns"
        :data="productList"
        :loading="productLoading"
      >
        <template #nameZh="{ row }">
          {{ row.nameI18n?.['zh-CN'] || '-' }}
        </template>
        <template #nameEn="{ row }">
          {{ row.nameI18n?.en || '-' }}
        </template>
        <template #specOverview="{ row }">
          <span>{{ [row.material, row.manufacturerModel || row.model].filter(Boolean).join(' · ') || '-' }}</span>
        </template>
        <template #paramCount="{ row }">
          <el-tag v-if="row.parameters?.length" size="small" type="info">
            {{ row.parameters.length }} 项
          </el-tag>
          <span v-else>-</span>
        </template>
        <template #status="{ row }">
          <el-tag :type="getPimItemStatusMeta(row.status).tagType" size="small">
            {{ getPimItemStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'pim:product:query'"
            link
            type="primary"
            @click="openProductDetail(row)"
          >
            SKU 与详情
          </el-button>
          <el-button
            v-hasPermi="'pim:media:manage'"
            link
            type="primary"
            @click="openProductMedia(row)"
          >
            图集与PDF
          </el-button>
          <el-button
            v-hasPermi="'pim:product:update'"
            link
            type="primary"
            @click="openEditProduct(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'pim:product:delete'"
            link
            type="danger"
            @click="handleDeleteProduct(row)"
          >
            删除
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="productTotal"
        :current-page="productQuery.pageNo"
        :page-size="productQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleProductPageChange"
        @size-change="handleProductSizeChange"
      />
    </el-card>

    <el-card v-else class="table-card">
      <N1Table
        persist-key="PimProduct:sku"
        :columns="skuColumns"
        :data="skuList"
        :loading="skuLoading"
      >
        <template #skuCode="{ row }">
          <div class="sku-code-cell">
            <span>{{ row.skuCode }}</span>
            <el-tag
              v-if="row.matchedByAlias"
              type="warning"
              size="small"
            >
              命中历史编码 {{ row.matchedAliasCode || '' }} -> {{ row.skuCode }}
            </el-tag>
          </div>
        </template>
        <template #name="{ row }">
          {{ formatI18nText(row.nameI18n) }}
        </template>
        <template #skuSpecs="{ row }">
          {{ formatSkuSpecsSummary(row.specs) }}
        </template>
        <template #price="{ row }">
          {{ formatReferencePrice(row.referencePrice, row.currency) }}
        </template>
        <template #version="{ row }">
          <el-tag size="small" type="primary">
            v{{ row.currentVersionNo }}
          </el-tag>
        </template>
        <template #status="{ row }">
          <el-tag :type="getPimItemStatusMeta(row.status).tagType" size="small">
            {{ getPimItemStatusMeta(row.status).label }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-button
            v-hasPermi="'pim:sku:update'"
            link
            type="primary"
            @click="openEditSku(row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:update'"
            link
            type="warning"
            @click="openRenameSku(row)"
          >
            改码
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:query'"
            link
            type="primary"
            @click="openSkuVersions(row)"
          >
            版本历史
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:update'"
            link
            :type="row.status === PIM_ITEM_STATUS.DISABLED ? 'success' : 'danger'"
            @click="handleToggleSkuStatus(row)"
          >
            {{ row.status === PIM_ITEM_STATUS.DISABLED ? '恢复在售' : '停用' }}
          </el-button>
        </template>
      </N1Table>

      <el-pagination
        class="pagination-bar"
        layout="total, sizes, prev, pager, next, jumper"
        :total="skuTotal"
        :current-page="skuQuery.pageNo"
        :page-size="skuQuery.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="handleSkuPageChange"
        @size-change="handleSkuSizeChange"
      />
    </el-card>

    <ProductCreateWizardDialog
      ref="productWizardRef"
      :categories="categories"
      @saved="loadProductTable"
    />
    <ProductSaveDialog
      ref="productSaveRef"
      :categories="categories"
      @saved="loadProductTable"
    />
    <ProductDetailDrawer
      ref="detailDrawerRef"
      @create-sku="openCreateSku"
      @edit-sku="openEditSku"
      @rename-sku="openRenameSku"
      @view-versions="openSkuVersions"
      @status-changed="refreshCurrent"
    />
    <SkuSaveDialog ref="skuSaveRef" @saved="refreshAfterSkuChange" />
    <SkuRenameDialog ref="skuRenameRef" @renamed="refreshAfterSkuChange" />
    <SkuVersionDrawer ref="skuVersionRef" />
    <ProductMediaDialog ref="productMediaRef" @saved="loadProductTable" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { PimCategoryVO } from '@/api/pim/category'
import { formatI18nText, getCategoryTreeApi } from '@/api/pim/category'
import type { PimItemStatus, PimProductVO, PimSkuVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  PIM_ITEM_STATUS_OPTIONS,
  deleteProductApi,
  formatReferencePrice,
  formatSkuSpecsSummary,
  getPimItemStatusMeta,
  getProductPageApi,
  getSkuPageApi,
  updateSkuStatusApi,
} from '@/api/pim/product'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter } from '@/utils/format'
import ProductCreateWizardDialog from '@/views/pim/product/components/ProductCreateWizardDialog.vue'
import ProductDetailDrawer from '@/views/pim/product/components/ProductDetailDrawer.vue'
import ProductMediaDialog from '@/views/pim/product/components/ProductMediaDialog.vue'
import ProductSaveDialog from '@/views/pim/product/components/ProductSaveDialog.vue'
import SkuRenameDialog from '@/views/pim/product/components/SkuRenameDialog.vue'
import SkuSaveDialog from '@/views/pim/product/components/SkuSaveDialog.vue'
import SkuVersionDrawer from '@/views/pim/product/components/SkuVersionDrawer.vue'

defineOptions({ name: 'PimProduct' })

const productColumns: N1TableColumn[] = [
  { field: 'spuCode', title: 'SPU 编码', minWidth: 135 },
  { field: 'nameZh', title: '中文名称', minWidth: 165, slot: 'nameZh' },
  { field: 'nameEn', title: '英文名称', minWidth: 175, slot: 'nameEn' },
  { field: 'specOverview', title: '主材质 / 型号', minWidth: 165, slot: 'specOverview' },
  { field: 'paramCount', title: '技术参数', width: 92, align: 'center', slot: 'paramCount' },
  { field: 'skuCount', title: 'SKU 数', width: 80, align: 'center' },
  { field: 'status', title: '状态', width: 85, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 160, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 270, fixed: 'right', slot: 'action' },
]

const skuColumns: N1TableColumn[] = [
  { field: 'skuCode', title: 'SKU 编码（含别名命中）', minWidth: 200, slot: 'skuCode' },
  { field: 'nameI18n', title: '规格名称', minWidth: 150, slot: 'name' },
  { field: 'specs', title: '变体属性', minWidth: 180, slot: 'skuSpecs' },
  { field: 'unit', title: '单位', width: 70 },
  { field: 'moq', title: 'MOQ', width: 70 },
  { field: 'referencePrice', title: '参考价', minWidth: 115, slot: 'price' },
  { field: 'currentVersionNo', title: '当前版本', width: 85, slot: 'version' },
  { field: 'status', title: '状态', width: 85, slot: 'status' },
  { field: 'createTime', title: '创建时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 220, fixed: 'right', slot: 'action' },
]

const activeTab = ref<'product' | 'sku'>('product')
const categories = ref<PimCategoryVO[]>([])

const productLoading = ref(false)
const productList = ref<PimProductVO[]>([])
const productTotal = ref(0)
const productQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: '',
  categoryId: undefined as string | undefined,
  status: undefined as PimItemStatus | undefined,
})

const skuLoading = ref(false)
const skuList = ref<PimSkuVO[]>([])
const skuTotal = ref(0)
const skuQuery = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: '',
  status: undefined as PimItemStatus | undefined,
})

const productWizardRef = ref<InstanceType<typeof ProductCreateWizardDialog>>()
const productSaveRef = ref<InstanceType<typeof ProductSaveDialog>>()
const detailDrawerRef = ref<InstanceType<typeof ProductDetailDrawer>>()
const skuSaveRef = ref<InstanceType<typeof SkuSaveDialog>>()
const skuRenameRef = ref<InstanceType<typeof SkuRenameDialog>>()
const skuVersionRef = ref<InstanceType<typeof SkuVersionDrawer>>()
const productMediaRef = ref<InstanceType<typeof ProductMediaDialog>>()

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const canOpenWizard = computed(
  () => authStore.hasPermission('pim:product:create') && authStore.hasPermission('pim:sku:create'),
)

function openCreateWizard(siteId?: string): void {
  productWizardRef.value?.open(siteId ? { siteId } : undefined)
}

function consumeWizardQueryIfPresent(): void {
  if (route.path !== '/pim/product' || route.query.action !== 'wizard') {
    return
  }
  const targetSiteId = typeof route.query.siteId === 'string' ? route.query.siteId : undefined
  const nextQuery = { ...route.query }
  delete nextQuery.action
  delete nextQuery.siteId
  void router.replace({ path: route.path, query: nextQuery })
  void nextTick(() => {
    activeTab.value = 'product'
    openCreateWizard(targetSiteId)
  })
}

watch(
  () => route.query.action,
  () => {
    consumeWizardQueryIfPresent()
  },
)

function openProductMedia(row: PimProductVO): void {
  productMediaRef.value?.open(row)
}

interface TreeOption {
  id: string
  label: string
  children: TreeOption[]
}

const categoryTreeOptions = computed<TreeOption[]>(() => {
  const mapNodes = (nodes: PimCategoryVO[]): TreeOption[] =>
    nodes.map(node => ({
      id: node.id,
      label: formatI18nText(node.nameI18n),
      children: node.children ? mapNodes(node.children) : [],
    }))
  return mapNodes(categories.value)
})

onMounted(() => {
  loadCategories()
  loadProductTable()
  consumeWizardQueryIfPresent()
})

async function loadCategories(): Promise<void> {
  try {
    categories.value = await getCategoryTreeApi()
  }
  catch {
    categories.value = []
  }
}

async function loadProductTable(): Promise<void> {
  productLoading.value = true
  try {
    const page = await getProductPageApi({
      pageNo: productQuery.pageNo,
      pageSize: productQuery.pageSize,
      keyword: productQuery.keyword.trim() || undefined,
      categoryId: productQuery.categoryId || undefined,
      status: productQuery.status,
    })
    productList.value = page.list
    productTotal.value = page.total
  }
  finally {
    productLoading.value = false
  }
}

async function loadSkuTable(): Promise<void> {
  skuLoading.value = true
  try {
    const page = await getSkuPageApi({
      pageNo: skuQuery.pageNo,
      pageSize: skuQuery.pageSize,
      keyword: skuQuery.keyword.trim() || undefined,
      status: skuQuery.status,
    })
    skuList.value = page.list
    skuTotal.value = page.total
  }
  finally {
    skuLoading.value = false
  }
}

function handleTabChange(name: string | number): void {
  if (name === 'sku' && skuList.value.length === 0) {
    loadSkuTable()
  }
}

function handleProductQuery(): void {
  productQuery.pageNo = 1
  loadProductTable()
}

function handleProductReset(): void {
  productQuery.keyword = ''
  productQuery.categoryId = undefined
  productQuery.status = undefined
  handleProductQuery()
}

function handleProductPageChange(pageNo: number): void {
  productQuery.pageNo = pageNo
  loadProductTable()
}

function handleProductSizeChange(pageSize: number): void {
  productQuery.pageSize = pageSize
  productQuery.pageNo = 1
  loadProductTable()
}

function handleSkuQuery(): void {
  skuQuery.pageNo = 1
  loadSkuTable()
}

function handleSkuReset(): void {
  skuQuery.keyword = ''
  skuQuery.status = undefined
  handleSkuQuery()
}

function handleSkuPageChange(pageNo: number): void {
  skuQuery.pageNo = pageNo
  loadSkuTable()
}

function handleSkuSizeChange(pageSize: number): void {
  skuQuery.pageSize = pageSize
  skuQuery.pageNo = 1
  loadSkuTable()
}

function openCreateProduct(): void {
  productSaveRef.value?.open()
}

function openEditProduct(product: PimProductVO): void {
  productSaveRef.value?.open(product)
}

function openProductDetail(product: PimProductVO): void {
  detailDrawerRef.value?.open(product.id)
}

async function handleDeleteProduct(product: PimProductVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm(
    `确定删除产品「${formatI18nText(product.nameI18n)} (${product.spuCode})」吗？`,
    '删除确认',
    { type: 'warning' },
  )
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await deleteProductApi(product.id)
  ElMessage.success('删除成功')
  loadProductTable()
}

function openCreateSku(productId: string): void {
  skuSaveRef.value?.openCreate(productId)
}

function openEditSku(sku: PimSkuVO): void {
  skuSaveRef.value?.openEdit(sku)
}

function openRenameSku(sku: PimSkuVO): void {
  skuRenameRef.value?.open(sku)
}

function openSkuVersions(sku: PimSkuVO): void {
  skuVersionRef.value?.open(sku)
}

async function handleToggleSkuStatus(sku: PimSkuVO): Promise<void> {
  const target =
    sku.status === PIM_ITEM_STATUS.DISABLED ? PIM_ITEM_STATUS.ACTIVE : PIM_ITEM_STATUS.DISABLED
  await updateSkuStatusApi(sku.id, target)
  ElMessage.success(target === PIM_ITEM_STATUS.DISABLED ? 'SKU 已停用' : 'SKU 已恢复在售')
  await refreshCurrent()
}

async function refreshCurrent(): Promise<void> {
  if (activeTab.value === 'product') {
    await loadProductTable()
  }
  else {
    await loadSkuTable()
  }
}

async function refreshAfterSkuChange(): Promise<void> {
  await detailDrawerRef.value?.reload()
  await refreshCurrent()
}
</script>

<style scoped>
.sku-code-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
