<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）询盘详情抽屉：基本档案、双触点归因快照、商品快照行与私有附件受控下载
-->
<template>
  <el-drawer
    v-model="visible"
    :title="detail ? `询盘详情：${detail.inquiryNo}` : '询盘详情'"
    size="720px"
    destroy-on-close
  >
    <div v-loading="loading" class="detail-wrap">
      <el-alert
        v-if="detail?.crossSiteConflictNotice"
        type="warning"
        :closable="false"
        show-icon
        title="跨站关联提示"
        :description="detail.crossSiteConflictNotice"
      />

      <el-descriptions v-if="detail" :column="2" border size="small">
        <el-descriptions-item label="询盘编号">
          {{ detail.inquiryNo }}
        </el-descriptions-item>
        <el-descriptions-item label="来源渠道">
          <el-tag :type="getInquirySourceMeta(detail.sourceType).tagType" size="small">
            {{ getInquirySourceMeta(detail.sourceType).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="归属站点">
          {{ detail.siteName || detail.siteId }}
        </el-descriptions-item>
        <el-descriptions-item label="买家语种">
          {{ detail.locale }}
        </el-descriptions-item>
        <el-descriptions-item label="分配状态">
          <el-tag :type="getAssignmentStatusMeta(detail.assignmentStatus).tagType" size="small">
            {{ getAssignmentStatusMeta(detail.assignmentStatus).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="有效性状态">
          <el-tag :type="getValidityStatusMeta(detail.validityStatus).tagType" size="small">
            {{ getValidityStatusMeta(detail.validityStatus).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="客户公司">
          {{ detail.accountName || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="联系人">
          {{ detail.contactName || '-' }} {{ detail.contactEmail ? `(${detail.contactEmail})` : '' }}
        </el-descriptions-item>
        <el-descriptions-item label="关联商机">
          {{ detail.oppNo || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="当前负责人">
          {{ detail.ownerName || '未分配' }}
        </el-descriptions-item>
        <el-descriptions-item label="接收时刻">
          {{ formatDateTime(detail.receivedAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="首复截止 SLA">
          {{ formatDateTime(detail.firstReplyDeadlineAt) }}
        </el-descriptions-item>
      </el-descriptions>

      <div v-if="detail" class="section-block">
        <h4 class="section-title">
          询盘正文
        </h4>
        <div class="message-box">
          {{ detail.messageBody || '（无文本正文）' }}
        </div>
      </div>

      <div v-if="detail" class="section-block">
        <h4 class="section-title">
          询价商品快照
        </h4>
        <N1Table
          persist-key="CrmInquiry:items"
          :columns="itemColumns"
          :data="detail.items || []"
        />
      </div>

      <div v-if="detail" class="section-block">
        <h4 class="section-title">
          私有附件（安全扫描隔离与受控下载）
        </h4>
        <div v-if="!detail.attachments?.length" class="empty-tip">
          无附件
        </div>
        <div v-else class="attachment-list">
          <div v-for="att in detail.attachments" :key="att.id" class="attachment-row">
            <div class="attachment-info">
              <span class="att-name">{{ att.fileName }}</span>
              <el-tag :type="getAttachmentScanStatusMeta(att.scanStatus).tagType" size="small">
                {{ getAttachmentScanStatusMeta(att.scanStatus).label }}
              </el-tag>
            </div>
            <div class="attachment-actions">
              <template v-if="canDownloadInquiryAttachment(att.scanStatus)">
                <a
                  class="download-link"
                  :href="buildPrivateStorageDownloadUrl(att.storageKey, att.fileName)"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  受控链接
                </a>
                <el-button link type="primary" size="small" @click="handleDownload(att)">
                  鉴权下载
                </el-button>
              </template>
              <span v-else class="blocked-tip">
                {{ att.scanStatus === 2 ? '安全扫描未通过已隔离，禁止下载' : '扫描中，完成后开放下载' }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div v-if="detail" class="section-block">
        <h4 class="section-title">
          来源与触点归因快照
        </h4>
        <pre class="snapshot-pre">{{ JSON.stringify(detail.sourceSnapshot || {}, null, 2) }}</pre>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import type { CrmInquiryAttachmentVO, CrmInquiryVO } from '@/api/crm/inquiry'
import {
  buildPrivateStorageDownloadUrl,
  canDownloadInquiryAttachment,
  downloadPrivateAttachmentApi,
  getAssignmentStatusMeta,
  getAttachmentScanStatusMeta,
  getInquiryDetailApi,
  getInquirySourceMeta,
  getValidityStatusMeta,
} from '@/api/crm/inquiry'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { formatDateTime } from '@/utils/format'

defineOptions({ name: 'InquiryDetailDrawer' })

const itemColumns: N1TableColumn[] = [
  { field: 'skuCodeSnapshot', title: 'SKU 编码', width: 130 },
  { field: 'productNameSnapshot', title: '商品名称快照', minWidth: 160 },
  { field: 'quantity', title: '数量', width: 90, align: 'right' },
  { field: 'unit', title: '单位', width: 80 },
  { field: 'customRequirement', title: '定制说明', minWidth: 160 },
]

const visible = ref(false)
const loading = ref(false)
const detail = ref<CrmInquiryVO | null>(null)

async function open(inquiryId: string): Promise<void> {
  visible.value = true
  loading.value = true
  try {
    detail.value = await getInquiryDetailApi(inquiryId)
  }
  finally {
    loading.value = false
  }
}

async function handleDownload(att: CrmInquiryAttachmentVO): Promise<void> {
  const blob = await downloadPrivateAttachmentApi(att.storageKey, att.fileName)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = att.fileName
  link.click()
  URL.revokeObjectURL(url)
}

defineExpose({ open })
</script>

<style scoped>
.detail-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.message-box {
  padding: 12px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-1);
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
}

.empty-tip {
  font-size: 13px;
  color: var(--n1-text-3);
}

.attachment-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.attachment-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.attachment-info,
.attachment-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.att-name {
  font-size: 13px;
  color: var(--n1-text-1);
}

.download-link {
  font-size: 12px;
  color: var(--n1-color-primary);
  text-decoration: none;
}

.blocked-tip {
  font-size: 12px;
  color: var(--el-color-danger);
}

.snapshot-pre {
  margin: 0;
  padding: 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  overflow-x: auto;
}
</style>
