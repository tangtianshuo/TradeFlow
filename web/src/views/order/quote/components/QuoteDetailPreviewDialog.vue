<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）报价详情、同组多版本条款对比与双语 PDF / PI 鉴权预览抽屉
-->
<template>
  <el-drawer
    v-model="visible"
    :title="detail ? `报价详情：${detail.quoteGroupNo} v${detail.versionNo}` : '报价详情'"
    size="880px"
    destroy-on-close
    @close="cleanupPdfUrl"
  >
    <div v-loading="loading" class="detail-wrap">
      <template v-if="detail">
        <el-descriptions :column="3" border size="small">
          <el-descriptions-item label="报价组编号">
            {{ detail.quoteGroupNo }}
          </el-descriptions-item>
          <el-descriptions-item label="版本号">
            v{{ detail.versionNo }}
          </el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="getQuoteStatusMeta(detail.status).tagType" size="small">
              {{ getQuoteStatusMeta(detail.status).label }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="客户公司">
            {{ detail.companyName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="商机编号">
            {{ detail.oppNo || detail.opportunityId }}
          </el-descriptions-item>
          <el-descriptions-item label="站点">
            {{ detail.siteName || detail.siteId }}
          </el-descriptions-item>
          <el-descriptions-item label="贸易术语">
            {{ detail.incoterm }} · {{ detail.namedPlace }}
          </el-descriptions-item>
          <el-descriptions-item label="付款条款">
            {{ detail.paymentTerms }}
          </el-descriptions-item>
          <el-descriptions-item label="交期 / 有效期">
            {{ detail.leadTimeDays }} 天 / {{ formatDateTime(detail.validUntil) }}
          </el-descriptions-item>
          <el-descriptions-item label="币种与总额">
            <strong>{{ detail.currency }} {{ Number(detail.totalAmount).toFixed(2) }}</strong>
            （运费 {{ Number(detail.freightAmount).toFixed(2) }} / 打样 {{ Number(detail.sampleFee).toFixed(2) }}）
          </el-descriptions-item>
          <el-descriptions-item label="正式发出时间">
            {{ formatDateTime(detail.sentAt) }}
          </el-descriptions-item>
          <el-descriptions-item label="关联转单">
            {{ detail.convertedOrderNo || '尚未转单' }}
          </el-descriptions-item>
        </el-descriptions>

        <el-tabs v-model="activeTab" style="margin-top: 12px">
          <el-tab-pane label="报价明细行" name="items">
            <N1Table
              persist-key="OrderQuote:items"
              :columns="itemColumns"
              :data="detail.items || []"
            >
              <template #isCustom="{ row }">
                <el-tag :type="row.isCustom ? 'warning' : 'success'" size="small">
                  {{ row.isCustom ? 'OEM非标' : '标准SKU' }}
                </el-tag>
              </template>
            </N1Table>
          </el-tab-pane>

          <el-tab-pane label="同组多版本对比" name="versions">
            <N1Table
              persist-key="OrderQuote:siblings"
              :columns="versionColumns"
              :data="versionRows"
            >
              <template #versionNo="{ row }">
                <span>v{{ row.versionNo }}</span>
                <el-tag
                  v-if="row.id === detail.id"
                  type="primary"
                  size="small"
                  style="margin-left: 6px"
                >
                  当前查看
                </el-tag>
              </template>
              <template #status="{ row }">
                <el-tag :type="getQuoteStatusMeta(row.status).tagType" size="small">
                  {{ getQuoteStatusMeta(row.status).label }}
                </el-tag>
              </template>
              <template #diffSummary="{ row }">
                <span>{{ computeVersionDiffNote(row) }}</span>
              </template>
              <template #action="{ row }">
                <el-button
                  v-if="row.id !== detail.id"
                  link
                  type="primary"
                  @click="open(row.id)"
                >
                  切换查看
                </el-button>
              </template>
            </N1Table>
          </el-tab-pane>

          <el-tab-pane label="双语 PDF / PI 预览" name="pdf">
            <div class="pdf-toolbar">
              <span v-if="detail.pdfStorageKey" class="pdf-key-text">
                存储键：{{ detail.pdfStorageKey }}
              </span>
              <span v-else class="empty-tip">尚未生成双语报价/PI PDF</span>
              <div class="pdf-actions">
                <el-button
                  v-if="detail.pdfStorageKey"
                  size="small"
                  :loading="pdfLoading"
                  @click="loadPdfPreview"
                >
                  加载预览
                </el-button>
                <el-button
                  v-if="detail.pdfStorageKey"
                  type="primary"
                  size="small"
                  @click="downloadPdf"
                >
                  下载 PDF
                </el-button>
              </div>
            </div>
            <iframe
              v-if="pdfObjectUrl"
              :src="pdfObjectUrl"
              class="pdf-frame"
              title="双语报价 PDF 预览"
            />
          </el-tab-pane>

          <el-tab-pane label="审批与买家确认凭证" name="audit">
            <h4 class="sub-title">
              异常审批记录
            </h4>
            <N1Table
              persist-key="OrderQuote:approvals"
              :columns="approvalColumns"
              :data="detail.approvals || []"
            >
              <template #status="{ row }">
                <el-tag :type="getQuoteApprovalStatusMeta(row.status).tagType" size="small">
                  {{ getQuoteApprovalStatusMeta(row.status).label }}
                </el-tag>
              </template>
            </N1Table>

            <h4 class="sub-title" style="margin-top: 14px">
              买家确认与旧版复核记录
            </h4>
            <N1Table
              persist-key="OrderQuote:confirmations"
              :columns="confirmationColumns"
              :data="detail.confirmations || []"
            >
              <template #evidenceType="{ row }">
                {{ getConfirmationEvidenceLabel(row.evidenceType) }}
              </template>
              <template #evidenceStorageKey="{ row }">
                <el-button v-if="row.evidenceStorageKey" link type="primary" @click="downloadFile(row.evidenceStorageKey)">
                  下载凭证
                </el-button>
                <span v-else>{{ row.mailMessageId || '—' }}</span>
              </template>
              <template #reviewStatus="{ row }">
                <el-tag :type="getConfirmationReviewStatusMeta(row.reviewStatus).tagType" size="small">
                  {{ getConfirmationReviewStatusMeta(row.reviewStatus).label }}
                </el-tag>
              </template>
            </N1Table>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'

import type { OrderQuoteVO } from '@/api/order/quote'
import {
  downloadOrderPrivateFileApi,
  getConfirmationEvidenceLabel,
  getConfirmationReviewStatusMeta,
  getQuoteApprovalStatusMeta,
  getQuoteDetailApi,
  getQuoteStatusMeta,
} from '@/api/order/quote'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter, formatDateTime } from '@/utils/format'

const visible = ref(false)
const loading = ref(false)
const activeTab = ref('items')
const detail = ref<OrderQuoteVO | null>(null)
const pdfLoading = ref(false)
const pdfObjectUrl = ref<string | null>(null)

const itemColumns: N1TableColumn[] = [
  { field: 'lineNo', title: '#', width: 52, align: 'center' },
  { field: 'isCustom', title: '行类型', width: 92, slot: 'isCustom' },
  { field: 'skuCodeSnapshot', title: '编码 / OEM 型号', minWidth: 130 },
  { field: 'itemName', title: '品名', minWidth: 170 },
  { field: 'unit', title: '单位', width: 68 },
  { field: 'moq', title: 'MOQ', width: 70, align: 'right' },
  { field: 'quantity', title: '数量', width: 85, align: 'right' },
  { field: 'unitPrice', title: '单价', width: 95, align: 'right' },
  { field: 'lineAmount', title: '行金额', width: 105, align: 'right' },
  { field: 'packingNote', title: '包装/打样要求', minWidth: 150 },
]

const versionColumns: N1TableColumn[] = [
  { field: 'versionNo', title: '版本', width: 120, slot: 'versionNo' },
  { field: 'incoterm', title: '术语', width: 80 },
  { field: 'currency', title: '币种', width: 70 },
  { field: 'totalAmount', title: '总金额', width: 110, align: 'right' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'diffSummary', title: '相对当前版本差异', minWidth: 180, slot: 'diffSummary' },
  { field: 'sentAt', title: '发出时间', minWidth: 155, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 90, fixed: 'right', slot: 'action' },
]

const approvalColumns: N1TableColumn[] = [
  { field: 'triggerReason', title: '触发原因', minWidth: 200 },
  { field: 'approverName', title: '审批人', width: 110 },
  { field: 'status', title: '审批结论', width: 105, slot: 'status' },
  { field: 'comment', title: '审批意见', minWidth: 180 },
  { field: 'decidedAt', title: '决策时间', minWidth: 155, formatter: dateTimeFormatter },
]

const confirmationColumns: N1TableColumn[] = [
  { field: 'evidenceType', title: '确认方式', width: 125, slot: 'evidenceType' },
  { field: 'evidenceStorageKey', title: '附件或邮件 ID', minWidth: 180, slot: 'evidenceStorageKey' },
  { field: 'reviewStatus', title: '旧版复核状态', width: 125, slot: 'reviewStatus' },
  { field: 'reviewedByName', title: '复核人', width: 110 },
  { field: 'confirmedAt', title: '确认时间', minWidth: 155, formatter: dateTimeFormatter },
]

const versionRows = computed(() => {
  if (!detail.value) {
    return []
  }
  const siblings = detail.value.siblings || []
  if (siblings.length > 0) {
    return [...siblings].sort((a, b) => b.versionNo - a.versionNo)
  }
  return [detail.value]
})

function computeVersionDiffNote(row: OrderQuoteVO): string {
  if (!detail.value || row.id === detail.value.id) {
    return '基准版本'
  }
  const diffs: string[] = []
  const delta = Number(row.totalAmount) - Number(detail.value.totalAmount)
  if (Math.abs(delta) > 0.001) {
    diffs.push(`总额差 ${delta > 0 ? '+' : ''}${delta.toFixed(2)} ${row.currency}`)
  }
  if (row.incoterm !== detail.value.incoterm) {
    diffs.push(`术语 ${row.incoterm}`)
  }
  if (row.leadTimeDays !== detail.value.leadTimeDays) {
    diffs.push(`交期 ${row.leadTimeDays} 天`)
  }
  if (row.paymentTerms !== detail.value.paymentTerms) {
    diffs.push('付款条款已变更')
  }
  return diffs.length > 0 ? diffs.join('；') : '条款总额一致'
}

function cleanupPdfUrl(): void {
  if (pdfObjectUrl.value) {
    URL.revokeObjectURL(pdfObjectUrl.value)
    pdfObjectUrl.value = null
  }
}

async function open(quoteId: string, initialTab = 'items'): Promise<void> {
  cleanupPdfUrl()
  activeTab.value = initialTab
  visible.value = true
  loading.value = true
  try {
    detail.value = await getQuoteDetailApi(quoteId)
    if (initialTab === 'pdf' && detail.value.pdfStorageKey) {
      await loadPdfPreview()
    }
  }
  finally {
    loading.value = false
  }
}

async function loadPdfPreview(): Promise<void> {
  if (!detail.value?.pdfStorageKey) {
    return
  }
  pdfLoading.value = true
  try {
    cleanupPdfUrl()
    const blob = await downloadOrderPrivateFileApi(
      detail.value.pdfStorageKey,
      `${detail.value.quoteGroupNo}_v${detail.value.versionNo}.pdf`,
    )
    pdfObjectUrl.value = URL.createObjectURL(blob)
  }
  finally {
    pdfLoading.value = false
  }
}

async function downloadPdf(): Promise<void> {
  if (!detail.value?.pdfStorageKey) {
    return
  }
  const filename = `${detail.value.quoteGroupNo}_v${detail.value.versionNo}.pdf`
  await downloadFile(detail.value.pdfStorageKey, filename)
}

async function downloadFile(key: string, filename = key.split('/').pop() || 'evidence'): Promise<void> {
  const blob = await downloadOrderPrivateFileApi(key, filename)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
  ElMessage.success('已开始下载文件')
}

defineExpose({ open })
</script>

<style scoped>
.detail-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sub-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.pdf-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-fill-hover);
}

.pdf-key-text {
  font-size: 12px;
  color: var(--n1-text-2);
  word-break: break-all;
}

.empty-tip {
  font-size: 12px;
  color: var(--n1-text-3);
}

.pdf-actions {
  display: flex;
  gap: 8px;
}

.pdf-frame {
  width: 100%;
  height: 520px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
}
</style>
