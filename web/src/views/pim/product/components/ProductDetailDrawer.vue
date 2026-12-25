<!--
  作者: Void
  创建: 2026-12-11

  描述: 产品主档（SPU）详情、动态技术参数概览与下属 SKU 管理抽屉
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`产品详情与规格 — ${product?.spuCode ?? ''}`"
    size="880px"
  >
    <div v-loading="loading" class="detail-drawer-body">
      <el-descriptions
        v-if="product"
        :column="2"
        border
        size="small"
      >
        <el-descriptions-item label="SPU 编码">
          {{ product.spuCode }}
        </el-descriptions-item>
        <el-descriptions-item label="品牌 / 系列">
          {{ product.brandName || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="产品型号 / 厂商编码">
          {{ [product.model, product.manufacturerModel].filter(Boolean).join(' / ') || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="主材质（筛选联动）">
          {{ product.material || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="中文名称">
          {{ product.nameI18n?.['zh-CN'] || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="英文名称">
          {{ product.nameI18n?.en || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="应用场景">
          <template v-if="product.applications?.length">
            <el-tag
              v-for="app in product.applications"
              :key="app"
              size="small"
              type="info"
              class="app-tag"
            >
              {{ app }}
            </el-tag>
          </template>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="getPimItemStatusMeta(product.status).tagType" size="small">
            {{ getPimItemStatusMeta(product.status).label }}
          </el-tag>
        </el-descriptions-item>
      </el-descriptions>

      <el-collapse v-if="product && (product.parameters?.length || product.featuresI18n?.length)">
        <el-collapse-item
          v-if="product.parameters?.length"
          :title="`产品级技术参数表（共 ${product.parameters.length} 项，前 2 项展示在商品卡片）`"
          name="params"
        >
          <el-table :data="product.parameters" border size="small">
            <el-table-column label="#" width="78">
              <template #default="{ $index }">
                <span>#{{ $index + 1 }}</span>
                <el-tag v-if="$index < 2" size="small" type="success" style="margin-left: 4px">
                  卡
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="参数名 (中 / 英)" min-width="180">
              <template #default="{ row }">
                {{ row.name?.['zh-CN'] || '-' }} / {{ row.name?.en || '-' }}
              </template>
            </el-table-column>
            <el-table-column label="参数值 (中 / 英)" min-width="200">
              <template #default="{ row }">
                {{ row.value?.['zh-CN'] || row.value?.en || '-' }}
                <span v-if="row.value?.en && row.value?.['zh-CN'] && row.value.en !== row.value['zh-CN']">
                  ({{ row.value.en }})
                </span>
              </template>
            </el-table-column>
            <el-table-column prop="unit" label="单位" width="80" />
          </el-table>
        </el-collapse-item>

        <el-collapse-item
          v-if="product.featuresI18n?.length"
          :title="`首屏核心卖点清单（共 ${product.featuresI18n.length} 条）`"
          name="features"
        >
          <ul class="feature-preview-list">
            <li v-for="(feat, idx) in product.featuresI18n" :key="idx">
              <div>{{ feat['zh-CN'] || '-' }}</div>
              <div class="feature-en-sub">
                {{ feat.en || '-' }}
              </div>
            </li>
          </ul>
        </el-collapse-item>
      </el-collapse>

      <div class="sku-toolbar">
        <span class="sku-section-title">下属 SKU 列表（{{ product?.skus?.length ?? 0 }}）</span>
        <el-button
          v-if="product"
          v-hasPermi="'pim:sku:create'"
          type="primary"
          size="small"
          @click="emit('createSku', product.id)"
        >
          新增 SKU
        </el-button>
      </div>

      <N1Table
        persist-key="PimProduct:detailSkus"
        :columns="columns"
        :data="product?.skus ?? []"
        :loading="loading"
      >
        <template #name="{ row }">
          {{ formatI18nText(row.nameI18n) }}
        </template>
        <template #specsSummary="{ row }">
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
            @click="emit('editSku', row)"
          >
            编辑
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:update'"
            link
            type="warning"
            @click="emit('renameSku', row)"
          >
            改码
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:query'"
            link
            type="primary"
            @click="emit('viewVersions', row)"
          >
            版本历史
          </el-button>
          <el-button
            v-hasPermi="'pim:sku:update'"
            link
            :type="row.status === PIM_ITEM_STATUS.DISABLED ? 'success' : 'danger'"
            @click="toggleSkuStatus(row)"
          >
            {{ row.status === PIM_ITEM_STATUS.DISABLED ? '恢复在售' : '停用' }}
          </el-button>
        </template>
      </N1Table>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { ref } from 'vue'

import { formatI18nText } from '@/api/pim/category'
import type { PimProductVO, PimSkuVO } from '@/api/pim/product'
import {
  PIM_ITEM_STATUS,
  formatReferencePrice,
  formatSkuSpecsSummary,
  getPimItemStatusMeta,
  getProductDetailApi,
  updateSkuStatusApi,
} from '@/api/pim/product'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'

const emit = defineEmits<{
  createSku: [productId: string]
  editSku: [sku: PimSkuVO]
  renameSku: [sku: PimSkuVO]
  viewVersions: [sku: PimSkuVO]
  statusChanged: []
}>()

const columns: N1TableColumn[] = [
  { field: 'skuCode', title: 'SKU 编码', minWidth: 135 },
  { field: 'nameI18n', title: '规格名称', minWidth: 135, slot: 'name' },
  { field: 'specs', title: '变体属性', minWidth: 170, slot: 'specsSummary' },
  { field: 'unit', title: '单位', width: 65 },
  { field: 'moq', title: 'MOQ', width: 65 },
  { field: 'referencePrice', title: '参考价', minWidth: 105, slot: 'price' },
  { field: 'currentVersionNo', title: '版本', width: 65, slot: 'version' },
  { field: 'status', title: '状态', width: 78, slot: 'status' },
  { field: 'action', title: '操作', width: 215, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const product = ref<PimProductVO | null>(null)

async function open(productId: string): Promise<void> {
  visible.value = true
  await reload(productId)
}

async function reload(productId?: string): Promise<void> {
  const id = productId ?? product.value?.id
  if (!id) {
    return
  }
  loading.value = true
  try {
    product.value = await getProductDetailApi(id)
  }
  finally {
    loading.value = false
  }
}

async function toggleSkuStatus(sku: PimSkuVO): Promise<void> {
  const targetStatus =
    sku.status === PIM_ITEM_STATUS.DISABLED ? PIM_ITEM_STATUS.ACTIVE : PIM_ITEM_STATUS.DISABLED
  await updateSkuStatusApi(sku.id, targetStatus)
  ElMessage.success(targetStatus === PIM_ITEM_STATUS.DISABLED ? 'SKU 已停用' : 'SKU 已恢复在售')
  await reload()
  emit('statusChanged')
}

defineExpose({ open, reload })
</script>

<style scoped>
.detail-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.app-tag {
  margin-right: 6px;
  margin-bottom: 4px;
}

.feature-preview-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.feature-en-sub {
  font-size: 12px;
  color: var(--n1-text-2);
}

.sku-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sku-section-title {
  font-weight: 600;
  color: var(--n1-text-1);
}
</style>
