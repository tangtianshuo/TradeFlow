<!--
  作者: Void
  创建: 2026-12-11

  描述: SKU 不可变版本历史与快照还原抽屉：展示各版本号、内容摘要哈希与完整规格快照
-->
<template>
  <el-drawer
    v-model="visible"
    :title="`SKU 版本历史 — ${skuCode}`"
    size="720px"
  >
    <div v-loading="loading" class="version-drawer-body">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        class="immutable-alert"
        title="不可变快照（Append-Only）"
        description="历史报价、询盘与订单引用特定 versionId；版本记录只增不改，可随时点击任意版本还原当时的完整规格。"
      />

      <N1Table
        persist-key="PimProduct:skuVersions"
        :columns="columns"
        :data="versions"
        :loading="loading"
      >
        <template #versionNo="{ row }">
          <el-tag size="small" type="primary">
            v{{ row.versionNo }}
          </el-tag>
        </template>
        <template #price="{ row }">
          {{ formatReferencePrice(row.referencePriceSnapshot, row.currencySnapshot) }}
        </template>
        <template #action="{ row }">
          <el-button link type="primary" @click="inspectSnapshot(row)">
            查看快照
          </el-button>
        </template>
      </N1Table>

      <div v-if="activeSnapshot" class="snapshot-panel">
        <div class="snapshot-header">
          <span>版本快照详情：v{{ activeSnapshot.versionNo }}（{{ activeSnapshot.skuCodeSnapshot }}）</span>
          <el-tag size="small" type="info">
            SHA-256: {{ activeSnapshot.contentHash.slice(0, 12) }}...
          </el-tag>
        </div>
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="中文规格名">
            {{ activeSnapshot.nameI18nSnapshot?.['zh-CN'] || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="英文规格名">
            {{ activeSnapshot.nameI18nSnapshot?.en || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="计量单位 / MOQ">
            {{ activeSnapshot.unitSnapshot }} / {{ activeSnapshot.moqSnapshot }}
          </el-descriptions-item>
          <el-descriptions-item label="参考单价">
            {{ formatReferencePrice(activeSnapshot.referencePriceSnapshot, activeSnapshot.currencySnapshot) }}
          </el-descriptions-item>
          <el-descriptions-item label="HS Code">
            {{ activeSnapshot.hsCodeSnapshot || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="变更备注">
            {{ activeSnapshot.changeNote || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="变体规格可读摘要" :span="2">
            {{ formatSkuSpecsSummary(activeSnapshot.specSnapshot) }}
          </el-descriptions-item>
          <el-descriptions-item label="规格快照 JSON" :span="2">
            <pre class="json-block">{{ JSON.stringify(activeSnapshot.specSnapshot, null, 2) }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="图集快照" :span="2">
            <pre class="json-block">{{ JSON.stringify(activeSnapshot.imagesSnapshot, null, 2) }}</pre>
          </el-descriptions-item>
        </el-descriptions>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import type { PimSkuVO, PimSkuVersionVO } from '@/api/pim/product'
import {
  formatReferencePrice,
  formatSkuSpecsSummary,
  getSkuVersionDetailApi,
  getSkuVersionsApi,
} from '@/api/pim/product'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter } from '@/utils/format'

const columns: N1TableColumn[] = [
  { field: 'versionNo', title: '版本', width: 80, slot: 'versionNo' },
  { field: 'skuCodeSnapshot', title: '当时 SKU 编码', minWidth: 140 },
  { field: 'unitSnapshot', title: '单位', width: 70 },
  { field: 'moqSnapshot', title: 'MOQ', width: 70 },
  { field: 'referencePriceSnapshot', title: '参考价', minWidth: 110, slot: 'price' },
  { field: 'changeNote', title: '变更备注', minWidth: 140 },
  { field: 'createTime', title: '快照时间', minWidth: 165, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 100, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const skuCode = ref('')
const versions = ref<PimSkuVersionVO[]>([])
const activeSnapshot = ref<PimSkuVersionVO | null>(null)

async function open(sku: PimSkuVO): Promise<void> {
  skuCode.value = sku.skuCode
  activeSnapshot.value = null
  versions.value = []
  visible.value = true
  loading.value = true
  try {
    versions.value = await getSkuVersionsApi(sku.id)
    if (versions.value.length > 0) {
      activeSnapshot.value = versions.value[0]
    }
  }
  finally {
    loading.value = false
  }
}

async function inspectSnapshot(version: PimSkuVersionVO): Promise<void> {
  loading.value = true
  try {
    activeSnapshot.value = await getSkuVersionDetailApi(version.id)
  }
  finally {
    loading.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.version-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.snapshot-panel {
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  padding: 12px;
  background: var(--n1-card-bg);
}

.snapshot-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
  color: var(--n1-text-1);
  margin-bottom: 10px;
}

.json-block {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--n1-text-2);
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
