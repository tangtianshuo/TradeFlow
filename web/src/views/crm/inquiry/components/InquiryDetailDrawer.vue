<!--
  作者: Void
  创建: 2026-12-11

  描述: 客户与销售（CRM）960px 单屏跟单指挥抽屉：可读化流量归因与定制条、AI 预审与品牌邮箱快回、快速报价 PI/PDF、客户档案联系人与跟进时间线
-->
<template>
  <el-drawer
    v-model="visible"
    :title="detail ? `跟单指挥抽屉：${detail.inquiryNo}` : '询盘跟单指挥'"
    size="960px"
    destroy-on-close
  >
    <div v-loading="loading" class="command-drawer">
      <el-alert
        v-if="crossSiteAlert"
        type="warning"
        :closable="false"
        show-icon
        title="跨站关联提示"
        :description="crossSiteAlert"
      />

      <template v-if="detail">
        <!-- 顶部：核心摘要 + 可读化归因与 OEM 定制条 -->
        <div class="header-card">
          <div class="header-top">
            <div class="header-meta">
              <span class="buyer-title">
                {{ detail.accountSummary?.companyName || detail.accountName || detail.contactName || '未建档买家' }}
              </span>
              <el-tag :type="getInquirySourceMeta(detail.sourceType).tagType" size="small">
                {{ getInquirySourceMeta(detail.sourceType).label }}
              </el-tag>
              <el-tag :type="getAssignmentStatusMeta(detail.assignmentStatus).tagType" size="small">
                {{ getAssignmentStatusMeta(detail.assignmentStatus).label }}
              </el-tag>
              <el-tag :type="getValidityStatusMeta(detail.validityStatus).tagType" size="small">
                {{ getValidityStatusMeta(detail.validityStatus).label }}
              </el-tag>
              <el-tag
                v-if="detail.accountSummary"
                :type="getCustomerTierMeta(detail.accountSummary.customerTier).tagType"
                size="small"
              >
                {{ getCustomerTierMeta(detail.accountSummary.customerTier).label }}
              </el-tag>
            </div>
            <div class="header-sub">
              <span>站点：{{ resolvedSiteName }}</span>
              <span>联系人：{{ resolvedContactDisplay }}</span>
              <span>国家/语种：{{ detail.countryCode || '-' }} / {{ detail.locale || 'en' }}</span>
              <span>接收：{{ formatDateTime(detail.receivedAt) }}</span>
              <span v-if="detail.firstReplyDeadlineAt">
                首复截止：{{ formatDateTime(detail.firstReplyDeadlineAt) }}
              </span>
            </div>
          </div>

          <div class="attribution-bar">
            <div class="attribution-badges">
              <el-tag :type="attribution.channelTagType" size="small" effect="dark">
                {{ attribution.channelLabel }}
              </el-tag>
              <el-tag v-if="attribution.utmCampaign" size="small" type="info">
                活动: {{ attribution.utmCampaign }}
              </el-tag>
              <el-tag v-if="attribution.utmTerm" size="small" type="info">
                关键词: {{ attribution.utmTerm }}
              </el-tag>
              <el-tag v-if="attribution.landingPath" size="small" type="info" effect="plain">
                落地页: {{ attribution.landingPath }}
              </el-tag>
              <el-tag v-if="attribution.submitPath" size="small" type="info" effect="plain">
                提交页: {{ attribution.submitPath }}
              </el-tag>
              <el-tag v-if="attribution.oemBadge" size="small" type="primary" effect="dark">
                {{ attribution.oemBadge }}
              </el-tag>
              <el-tag v-if="attribution.estimatedQuantityText" size="small" type="warning">
                {{ attribution.estimatedQuantityText }}
              </el-tag>
              <el-tag v-if="attribution.targetMarket" size="small" type="success" effect="plain">
                目标市场: {{ attribution.targetMarket }}
              </el-tag>
            </div>
            <el-button link type="primary" size="small" @click="showRawAttribution = !showRawAttribution">
              {{ showRawAttribution ? '收起原始归因 JSON' : '查看原始归因 JSON' }}
            </el-button>
          </div>

          <div v-if="attribution.customNotes" class="custom-notes-bar">
            定制补充：{{ attribution.customNotes }}
          </div>

          <pre v-if="showRawAttribution" class="snapshot-pre">{{ JSON.stringify(detail.sourceSnapshot || {}, null, 2) }}</pre>
        </div>

        <!-- 三大主工作页签 -->
        <el-tabs v-model="activeTab" class="command-tabs">
          <!-- 页签一：AI 预审与品牌邮件会话 -->
          <el-tab-pane label="AI 预审与品牌邮件会话" name="aiMail">
            <div class="tab-stack">
              <!-- AI 预审卡片 -->
              <div class="panel-card">
                <div class="panel-header">
                  <div class="panel-title-group">
                    <h4 class="section-title">
                      AI 预审分诊与买家背调
                    </h4>
                    <el-tag :type="aiStatusMeta.tagType" size="small">
                      {{ aiStatusMeta.label }}
                    </el-tag>
                    <template v-if="detail.aiTriageSnapshot">
                      <el-tag :type="spamRiskMeta.tagType" size="small">
                        垃圾风险：{{ spamRiskMeta.label }}
                      </el-tag>
                      <el-tag type="primary" size="small" effect="plain">
                        意向分 {{ detail.aiTriageSnapshot.intentScore }} / 100
                      </el-tag>
                    </template>
                  </div>
                  <div class="panel-actions">
                    <el-button size="small" @click="reloadDetail">
                      刷新状态
                    </el-button>
                    <el-button
                      v-hasPermi="'crm:inquiry:update'"
                      type="primary"
                      size="small"
                      :loading="triggeringAi"
                      @click="handleTriggerAiTriage"
                    >
                      {{ detail.aiTriageSnapshot ? '重跑 AI 预审' : '触发 AI 预审' }}
                    </el-button>
                  </div>
                </div>

                <template v-if="detail.aiTriageSnapshot">
                  <div class="ai-summary-grid">
                    <div class="ai-summary-text">
                      {{ detail.aiTriageSnapshot.buyerProfileSummary || '暂无背调摘要' }}
                    </div>
                    <div class="ai-suggest-row">
                      <span>建议分级：</span>
                      <el-tag :type="getCustomerTierMeta(detail.aiTriageSnapshot.suggestedTier).tagType" size="small">
                        {{ getCustomerTierMeta(detail.aiTriageSnapshot.suggestedTier).label }}
                      </el-tag>
                      <span v-if="detail.aiTriageSnapshot.suggestedIndustry" class="meta-sep">
                        行业：{{ detail.aiTriageSnapshot.suggestedIndustry }}
                      </span>
                      <el-tag
                        v-for="tag in detail.aiTriageSnapshot.suggestedTags || []"
                        :key="tag"
                        size="small"
                        type="info"
                      >
                        {{ tag }}
                      </el-tag>
                    </div>
                    <div v-if="detail.aiTriageSnapshot.validityReason" class="ai-reason">
                      有效性建议：{{ detail.aiTriageSnapshot.validityReason }}
                    </div>
                    <div v-if="detail.aiTriageSnapshot.keyQuestions?.length" class="ai-questions">
                      <span class="sub-label">关键待确认问题：</span>
                      <ul class="question-list">
                        <li v-for="(q, idx) in detail.aiTriageSnapshot.keyQuestions" :key="idx">
                          {{ q }}
                        </li>
                      </ul>
                    </div>
                    <div class="ai-adopt-actions">
                      <el-button
                        v-hasPermi="'crm:inquiry:update'"
                        type="success"
                        size="small"
                        :loading="adoptingAi"
                        @click="handleAdoptProfile"
                      >
                        一键采纳画像与标签
                      </el-button>
                      <el-button
                        v-hasPermi="'crm:inquiry:update'"
                        type="danger"
                        plain
                        size="small"
                        :loading="adoptingAi"
                        @click="handleAdoptInvalidSpam"
                      >
                        采纳标记为无效垃圾询盘
                      </el-button>
                      <el-button
                        v-if="detail.aiTriageSnapshot.draftReplySubject || detail.aiTriageSnapshot.draftReplyBodyHtml"
                        size="small"
                        @click="fillReplyFromAiDraft"
                      >
                        重新填入 AI 回复草稿
                      </el-button>
                    </div>
                  </div>
                </template>
                <div v-else class="empty-tip">
                  {{ detail.aiTriageStatus === 1 ? 'AI 外贸跟单专员正在后台分析中，请稍候点击「刷新状态」查看结果。' : '尚未生成 AI 预审结果，可点击右上角「触发 AI 预审」自动生成背调摘要与回复草稿。' }}
                </div>
              </div>

              <!-- 原始询盘正文、商品与私有附件 -->
              <div class="panel-card">
                <div class="panel-header">
                  <h4 class="section-title">
                    买家原始询盘正文与附件
                  </h4>
                  <el-button link type="primary" size="small" @click="showInquiryItems = !showInquiryItems">
                    {{ showInquiryItems ? '收起商品明细' : `展开商品明细 (${detail.items?.length || 0})` }}
                  </el-button>
                </div>
                <div class="message-box">
                  {{ detail.messageBody || '（无文本正文）' }}
                </div>
                <div v-if="showInquiryItems && detail.items?.length" class="sub-table-wrap">
                  <N1Table
                    persist-key="CrmInquiry:items"
                    :columns="itemColumns"
                    :data="detail.items"
                  />
                </div>
                <div v-if="detail.attachments?.length" class="attachment-list">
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

              <!-- 往来品牌邮件会话时间线 -->
              <div class="panel-card">
                <h4 class="section-title">
                  往来邮件会话（{{ flattenedMailMessages.length }} 封）
                </h4>
                <div v-if="!flattenedMailMessages.length" class="empty-tip">
                  暂无往来邮件记录，发出第一封品牌回复后将自动建立并归档邮件会话。
                </div>
                <div v-else class="mail-timeline">
                  <div
                    v-for="msg in flattenedMailMessages"
                    :key="msg.id"
                    class="mail-item"
                  >
                    <div class="mail-item-head">
                      <div class="mail-item-tags">
                        <el-tag :type="getMailDirectionMeta(msg.direction).tagType" size="small">
                          {{ getMailDirectionMeta(msg.direction).label }}
                        </el-tag>
                        <el-tag :type="getDeliveryStatusMeta(msg.deliveryStatus).tagType" size="small">
                          {{ getDeliveryStatusMeta(msg.deliveryStatus).label }}
                        </el-tag>
                        <span class="mail-subject">{{ msg.subject }}</span>
                      </div>
                      <span class="mail-time">{{ formatMailTime(msg.sentOrReceivedAt) }}</span>
                    </div>
                    <div class="mail-addr">
                      发件人：{{ msg.fromAddress }} → 收件人：{{ (msg.toAddresses || []).join(', ') }}
                    </div>
                    <div class="mail-body">
                      {{ msg.bodyText || stripHtmlPreview(msg.bodyHtmlSanitized) || '（无文本预览）' }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- 品牌邮箱快回编辑器 -->
              <div class="panel-card">
                <h4 class="section-title">
                  品牌邮箱快捷回复
                </h4>
                <el-form :model="replyForm" label-width="102px" size="small">
                  <el-row :gutter="12">
                    <el-col :span="12">
                      <el-form-item label="品牌发信身份">
                        <el-select
                          v-model="replyForm.senderIdentityId"
                          clearable
                          placeholder="默认使用该站主品牌发信身份"
                          style="width: 100%"
                        >
                          <el-option
                            v-for="idn in senderIdentities"
                            :key="idn.id"
                            :label="`${idn.displayName} <${idn.fromEmail}>${idn.isDefault ? ' (默认)' : ''}`"
                            :value="idn.id"
                          />
                        </el-select>
                      </el-form-item>
                    </el-col>
                    <el-col :span="12">
                      <el-form-item label="附带报价 PDF">
                        <el-select
                          v-model="replyForm.attachQuoteId"
                          clearable
                          placeholder="不附带报价单"
                          style="width: 100%"
                        >
                          <el-option
                            v-for="q in quoteList"
                            :key="q.id"
                            :label="`${q.quoteGroupNo} v${q.versionNo} (${getQuoteStatusMeta(q.status).label} · ${q.currency} ${Number(q.totalAmount).toFixed(2)})`"
                            :value="q.id"
                          />
                        </el-select>
                      </el-form-item>
                    </el-col>
                  </el-row>

                  <el-alert
                    v-if="selectedAttachQuoteIsUnfrozen"
                    type="warning"
                    :closable="false"
                    show-icon
                    class="inline-alert"
                    title="所选报价单尚未正式发出：发送此邮件时将合并正式发出并冻结该报价版本（单人模式持有审批权时自动合并自审），同步推进商机至「已报价」。"
                  />

                  <el-form-item label="邮件主题">
                    <el-input
                      v-model="replyForm.subject"
                      placeholder="请输入回复邮件主题"
                      maxlength="200"
                    />
                  </el-form-item>
                  <el-form-item label="回复正文">
                    <el-input
                      v-model="replyForm.body"
                      type="textarea"
                      :rows="6"
                      placeholder="支持直接输入纯文本（发送时自动按段落转为标准 HTML）或粘贴 HTML 正文..."
                    />
                  </el-form-item>
                  <el-form-item>
                    <el-button
                      v-hasPermi="'crm:inquiry:update'"
                      type="primary"
                      :loading="sendingReply"
                      @click="handleSendBrandReply"
                    >
                      使用品牌邮箱发送
                    </el-button>
                  </el-form-item>
                </el-form>
              </div>
            </div>
          </el-tab-pane>

          <!-- 页签二：快速报价单（PI / 双语 PDF） -->
          <el-tab-pane label="快速报价单（PI / 双语 PDF）" name="quotes">
            <div class="tab-stack">
              <div class="panel-header">
                <div class="panel-title-group">
                  <h4 class="section-title">
                    当前商机报价单列表
                  </h4>
                  <span class="empty-tip">共 {{ quoteList.length }} 个版本</span>
                </div>
                <div class="panel-actions">
                  <el-button
                    v-hasPermi="'crm:inquiry:update'"
                    type="primary"
                    size="small"
                    :loading="creatingQuoteDraft"
                    @click="handleCreateQuoteDraft"
                  >
                    从询盘商品一键生成报价草稿
                  </el-button>
                </div>
              </div>

              <N1Table
                persist-key="CrmInquiry:quotes"
                :columns="quoteColumns"
                :data="quoteList"
              >
                <template #versionNo="{ row }">
                  v{{ row.versionNo }}
                </template>
                <template #status="{ row }">
                  <el-tag :type="getQuoteStatusMeta(row.status).tagType" size="small">
                    {{ getQuoteStatusMeta(row.status).label }}
                  </el-tag>
                </template>
                <template #totalAmount="{ row }">
                  {{ row.currency }} {{ Number(row.totalAmount || 0).toFixed(2) }}
                </template>
                <template #pdf="{ row }">
                  <el-tag :type="row.pdfStorageKey ? 'success' : 'info'" size="small">
                    {{ row.pdfStorageKey ? '已生成' : '未生成' }}
                  </el-tag>
                </template>
                <template #action="{ row }">
                  <el-button
                    v-hasPermi="'order:quote:update'"
                    link
                    type="primary"
                    size="small"
                    @click="openEditQuote(row)"
                  >
                    编辑
                  </el-button>
                  <el-button
                    v-hasPermi="'order:quote:update'"
                    link
                    type="warning"
                    size="small"
                    :loading="generatingPdfId === row.id"
                    @click="handleGenerateQuotePdf(row)"
                  >
                    生成PDF
                  </el-button>
                  <el-button
                    link
                    type="info"
                    size="small"
                    @click="openPreviewQuote(row)"
                  >
                    预览PI
                  </el-button>
                  <el-button
                    v-if="canSendQuote(row.status)"
                    v-hasPermi="'order:quote:send'"
                    link
                    type="success"
                    size="small"
                    @click="openQuickSendQuote(row)"
                  >
                    一键核准并发送
                  </el-button>
                </template>
              </N1Table>
            </div>
          </el-tab-pane>

          <!-- 页签三：客户档案、联系人与跟进时间线 -->
          <el-tab-pane label="客户档案、联系人与跟进时间线" name="accountFollowUp">
            <div class="tab-stack">
              <el-alert
                v-if="!detail.accountId"
                type="info"
                :closable="false"
                show-icon
                title="当前询盘尚未绑定正式客户档案（常见于 Gmail 个人邮箱或旧站历史导入）"
              >
                <template #default>
                  <div class="ensure-banner-row">
                    <span>您可以直接下方登记跟进（系统会自动懒补建客户与商机），或立即一键补建客户档案以维护联系人与分层标签。</span>
                    <el-button
                      v-hasPermi="'crm:account:update'"
                      type="primary"
                      size="small"
                      :loading="ensuringAccount"
                      @click="handleEnsureAccount"
                    >
                      立即补建客户档案
                    </el-button>
                  </div>
                </template>
              </el-alert>

              <!-- 客户分层与标签快捷维护 -->
              <div v-if="detail.accountId" class="panel-card">
                <div class="panel-header">
                  <h4 class="section-title">
                    客户分层与标签快捷编辑
                  </h4>
                  <el-button
                    v-hasPermi="'crm:account:update'"
                    type="primary"
                    size="small"
                    :loading="savingAccountProfile"
                    @click="handleSaveAccountProfile"
                  >
                    保存客户画像
                  </el-button>
                </div>
                <el-form :model="accountProfileForm" label-width="88px" size="small">
                  <el-row :gutter="12">
                    <el-col :span="8">
                      <el-form-item label="客户分层">
                        <el-select v-model="accountProfileForm.customerTier" style="width: 100%">
                          <el-option
                            v-for="item in CRM_CUSTOMER_TIER_OPTIONS"
                            :key="item.value"
                            :label="item.label"
                            :value="item.value"
                          />
                        </el-select>
                      </el-form-item>
                    </el-col>
                    <el-col :span="8">
                      <el-form-item label="所属行业">
                        <el-input v-model="accountProfileForm.industry" placeholder="例如：家纺品牌商" maxlength="120" />
                      </el-form-item>
                    </el-col>
                    <el-col :span="8">
                      <el-form-item label="客户标签">
                        <el-select
                          v-model="accountProfileForm.tags"
                          multiple
                          filterable
                          allow-create
                          default-first-option
                          placeholder="输入标签回车"
                          style="width: 100%"
                        />
                      </el-form-item>
                    </el-col>
                  </el-row>
                </el-form>
              </div>

              <!-- 人工跟进小记 -->
              <CrmFollowUpForm
                :inquiry-id="detail.id"
                :opportunity-id="detail.opportunityId"
                :account-id="detail.accountId"
                @saved="handleAccountDataChanged"
              />

              <!-- 联系人管理 -->
              <CrmContactManager
                :account-id="detail.accountId"
                :contacts="accountDetail?.contacts || []"
                @changed="handleAccountDataChanged"
              />

              <!-- 客户活动时间线 -->
              <div v-if="detail.accountId" class="panel-card">
                <h4 class="section-title">
                  客户跟进活动时间线
                </h4>
                <div v-if="!accountDetail?.activities?.length" class="empty-tip">
                  暂无活动记录
                </div>
                <el-timeline v-else>
                  <el-timeline-item
                    v-for="act in accountDetail.activities"
                    :key="act.id"
                    :timestamp="formatDateTime(act.occurredAt)"
                    placement="top"
                  >
                    <div class="timeline-card">
                      <div class="timeline-head">
                        <el-tag size="small" type="info">
                          {{ act.activityType }}
                        </el-tag>
                        <span class="timeline-actor">{{ act.actorName || (act.actorId ? '销售人员' : '系统') }}</span>
                      </div>
                      <div class="timeline-summary">
                        {{ act.summary }}
                      </div>
                    </div>
                  </el-timeline-item>
                </el-timeline>
              </div>
            </div>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>

    <!-- 复用报价编辑弹窗与双语 PDF 预览抽屉 -->
    <QuoteSaveDialog
      ref="quoteSaveDialogRef"
      :sites="effectiveSites"
      :opportunities="opportunityOptions"
      @saved="reloadDetail"
    />
    <QuoteDetailPreviewDialog ref="quotePreviewDialogRef" />

    <!-- 一键核准并邮件发送报价弹窗 -->
    <el-dialog
      v-model="quickSendVisible"
      title="一键核准并邮件发送报价单"
      width="560px"
      append-to-body
      destroy-on-close
    >
      <el-alert
        type="info"
        :closable="false"
        show-icon
        class="inline-alert"
        title="单人模式下持有审批权限时将自动合并核准并经品牌邮箱发送双语 PDF 报价单，SMTP 投递成功后自动冻结版本并推进商机至「已报价」。"
      />
      <el-form :model="quickSendForm" label-width="100px" size="small">
        <el-form-item label="买家邮箱">
          <el-input v-model="quickSendForm.recipientEmail" placeholder="buyer@company.com" />
        </el-form-item>
        <el-form-item label="品牌发信身份">
          <el-select
            v-model="quickSendForm.senderIdentityId"
            clearable
            placeholder="默认使用站点主发信身份"
            style="width: 100%"
          >
            <el-option
              v-for="idn in senderIdentities"
              :key="idn.id"
              :label="`${idn.displayName} <${idn.fromEmail}>`"
              :value="idn.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="邮件主题">
          <el-input v-model="quickSendForm.subject" maxlength="200" />
        </el-form-item>
        <el-form-item label="邮件正文">
          <el-input
            v-model="quickSendForm.body"
            type="textarea"
            :rows="5"
            placeholder="默认带入 AI 回复草稿，可自由编辑..."
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="quickSendVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="sendingQuote" @click="handleConfirmQuickSendQuote">
          确认核准并发送
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { CrmAccountDetailVO, CrmOpportunityVO } from '@/api/crm/account'
import {
  CRM_CUSTOMER_TIER,
  CRM_CUSTOMER_TIER_OPTIONS,
  getAccountDetailApi,
  getCustomerTierMeta,
  updateAccountApi,
} from '@/api/crm/account'
import type {
  CrmInquiryAttachmentVO,
  CrmInquiryVO,
  CrmOpportunityMailMessageVO,
} from '@/api/crm/inquiry'
import {
  CRM_INQUIRY_VALIDITY_STATUS,
  adoptInquiryAiTriageApi,
  buildPrivateStorageDownloadUrl,
  canDownloadInquiryAttachment,
  createQuoteDraftFromInquiryApi,
  downloadPrivateAttachmentApi,
  ensureInquiryAccountApi,
  getAssignmentStatusMeta,
  getAttachmentScanStatusMeta,
  getInquiryDetailApi,
  getInquirySourceMeta,
  getValidityStatusMeta,
  replyInquiryMailApi,
  triggerInquiryAiTriageApi,
} from '@/api/crm/inquiry'
import type { MailSenderIdentityVO } from '@/api/mail/mailbox'
import { getSenderIdentitiesApi } from '@/api/mail/mailbox'
import { getDeliveryStatusMeta, getMailDirectionMeta } from '@/api/mail/thread'
import type { OrderQuoteVO } from '@/api/order/quote'
import {
  ORDER_QUOTE_STATUS,
  canSendQuote,
  generateQuotePdfApi,
  getQuoteStatusMeta,
  sendQuoteApi,
} from '@/api/order/quote'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { dateTimeFormatter, formatDateTime } from '@/utils/format'
import CrmContactManager from '@/views/crm/components/CrmContactManager.vue'
import CrmFollowUpForm from '@/views/crm/components/CrmFollowUpForm.vue'
import {
  getAiTriageStatusMeta,
  getSpamRiskMeta,
  normalizeReplyBodyHtml,
  parseReadableAttribution,
} from '@/views/crm/inquiry/attribution-view'
import QuoteDetailPreviewDialog from '@/views/order/quote/components/QuoteDetailPreviewDialog.vue'
import QuoteSaveDialog from '@/views/order/quote/components/QuoteSaveDialog.vue'

defineOptions({ name: 'InquiryDetailDrawer' })

const props = defineProps<{
  sites?: CmsSiteVO[]
}>()

const emit = defineEmits<{
  updated: []
}>()

const itemColumns: N1TableColumn[] = [
  { field: 'skuCodeSnapshot', title: 'SKU 编码', width: 130 },
  { field: 'productNameSnapshot', title: '商品名称快照', minWidth: 160 },
  { field: 'quantity', title: '数量', width: 90, align: 'right' },
  { field: 'unit', title: '单位', width: 80 },
  { field: 'customRequirement', title: '定制说明', minWidth: 160 },
]

const quoteColumns: N1TableColumn[] = [
  { field: 'quoteGroupNo', title: '报价组号', minWidth: 145 },
  { field: 'versionNo', title: '版本', width: 70, slot: 'versionNo' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
  { field: 'incoterm', title: '术语', width: 80 },
  { field: 'totalAmount', title: '总额', width: 130, align: 'right', slot: 'totalAmount' },
  { field: 'pdf', title: '双语PDF', width: 90, slot: 'pdf' },
  { field: 'sentAt', title: '发出时间', minWidth: 155, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 255, fixed: 'right', slot: 'action' },
]

const visible = ref(false)
const loading = ref(false)
const activeTab = ref<'aiMail' | 'quotes' | 'accountFollowUp'>('aiMail')
const showRawAttribution = ref(false)
const showInquiryItems = ref(false)

const detail = ref<CrmInquiryVO | null>(null)
const accountDetail = ref<CrmAccountDetailVO | null>(null)
const senderIdentities = ref<MailSenderIdentityVO[]>([])

const triggeringAi = ref(false)
const adoptingAi = ref(false)
const sendingReply = ref(false)
const creatingQuoteDraft = ref(false)
const generatingPdfId = ref<string | null>(null)
const ensuringAccount = ref(false)
const savingAccountProfile = ref(false)

const quoteSaveDialogRef = ref<InstanceType<typeof QuoteSaveDialog>>()
const quotePreviewDialogRef = ref<InstanceType<typeof QuoteDetailPreviewDialog>>()

const replyForm = reactive({
  senderIdentityId: '' as string,
  attachQuoteId: '' as string,
  subject: '',
  body: '',
})

const accountProfileForm = reactive({
  customerTier: CRM_CUSTOMER_TIER.UNRATED as number,
  industry: '',
  tags: [] as string[],
})

const quickSendVisible = ref(false)
const sendingQuote = ref(false)
const quickSendQuoteTarget = ref<OrderQuoteVO | null>(null)
const quickSendForm = reactive({
  recipientEmail: '',
  senderIdentityId: '',
  subject: '',
  body: '',
})

const effectiveSites = computed<CmsSiteVO[]>(() => props.sites ?? [])

const crossSiteAlert = computed(
  () => detail.value?.crossSiteNotice || detail.value?.crossSiteConflictNotice || null,
)

const resolvedSiteName = computed(() => {
  if (!detail.value) {
    return '-'
  }
  if (detail.value.siteName) {
    return detail.value.siteName
  }
  const matched = effectiveSites.value.find(s => s.id === detail.value?.siteId)
  return matched?.name || detail.value.siteId
})

const resolvedBuyerEmail = computed(() => {
  if (detail.value?.contactEmail) {
    return detail.value.contactEmail
  }
  const primaryContact = accountDetail.value?.contacts?.find(c => c.isPrimary)
    || accountDetail.value?.contacts?.[0]
  if (primaryContact?.primaryEmail) {
    return primaryContact.primaryEmail
  }
  const snap = detail.value?.sourceSnapshot as Record<string, unknown> | undefined
  if (typeof snap?.email === 'string' && snap.email.trim()) {
    return snap.email.trim()
  }
  return ''
})

const resolvedContactDisplay = computed(() => {
  const name = detail.value?.contactName
    || accountDetail.value?.contacts?.find(c => c.isPrimary)?.fullName
    || '-'
  return resolvedBuyerEmail.value ? `${name} (${resolvedBuyerEmail.value})` : name
})

const attribution = computed(() =>
  parseReadableAttribution(detail.value?.sourceSnapshot, detail.value?.customizationMeta),
)

const aiStatusMeta = computed(() => getAiTriageStatusMeta(detail.value?.aiTriageStatus))

const spamRiskMeta = computed(() => getSpamRiskMeta(detail.value?.aiTriageSnapshot?.spamRisk))

const quoteList = computed<OrderQuoteVO[]>(() =>
  Array.isArray(detail.value?.quotes) ? (detail.value.quotes as unknown as OrderQuoteVO[]) : [],
)

const selectedAttachQuoteIsUnfrozen = computed(() => {
  if (!replyForm.attachQuoteId) {
    return false
  }
  const matched = quoteList.value.find(q => q.id === replyForm.attachQuoteId)
  return Boolean(
    matched
    && (matched.status === ORDER_QUOTE_STATUS.DRAFT
      || matched.status === ORDER_QUOTE_STATUS.READY_TO_SEND),
  )
})

const flattenedMailMessages = computed<CrmOpportunityMailMessageVO[]>(() => {
  const threads = detail.value?.mailThreads ?? []
  const all = threads.flatMap(t => t.messages || [])
  return [...all].sort(
    (a, b) => new Date(a.sentOrReceivedAt).getTime() - new Date(b.sentOrReceivedAt).getTime(),
  )
})

const opportunityOptions = computed<CrmOpportunityVO[]>(() => {
  if (accountDetail.value?.opportunities?.length) {
    return accountDetail.value.opportunities
  }
  if (!detail.value?.opportunityId) {
    return []
  }
  return [{
    id: detail.value.opportunityId,
    oppNo: detail.value.oppNo || detail.value.inquiryNo,
    title: detail.value.inquiryNo,
    accountId: detail.value.accountId,
    originSiteId: detail.value.siteId,
    primaryContactId: detail.value.contactId,
    ownerId: detail.value.ownerId,
    stage: 0,
    estimatedAmount: null,
    currency: 'USD',
    nextStep: null,
    nextFollowAt: null,
    firstResponseAt: null,
    firstResponseDurationSec: null,
    lostReason: null,
    originOrderId: null,
    originRecommendationId: null,
    createTime: detail.value.createTime,
  }]
})

function syncAccountProfileForm(): void {
  const src = accountDetail.value ?? detail.value?.accountSummary
  accountProfileForm.customerTier = src?.customerTier ?? CRM_CUSTOMER_TIER.UNRATED
  accountProfileForm.industry = src?.industry ?? ''
  accountProfileForm.tags = [...(src?.tags ?? [])]
}

function fillReplyFromAiDraft(): void {
  const snap = detail.value?.aiTriageSnapshot
  if (!snap) {
    return
  }
  if (snap.draftReplySubject) {
    replyForm.subject = snap.draftReplySubject
  }
  if (snap.draftReplyBodyHtml) {
    replyForm.body = snap.draftReplyBodyHtml
  }
}

function formatMailTime(val: number | string | null | undefined): string {
  if (val == null) {
    return '-'
  }
  const ts = typeof val === 'number' ? val : new Date(val).getTime()
  return Number.isFinite(ts) ? formatDateTime(ts) : String(val)
}

function stripHtmlPreview(html: string | null): string {
  if (!html) {
    return ''
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
}

async function loadSupplementalData(inq: CrmInquiryVO): Promise<void> {
  const [acct, identities] = await Promise.all([
    inq.accountId ? getAccountDetailApi(inq.accountId).catch(() => null) : Promise.resolve(null),
    getSenderIdentitiesApi({ siteId: inq.siteId }).catch(() => []),
  ])
  accountDetail.value = acct
  senderIdentities.value = identities
  syncAccountProfileForm()
}

async function open(inquiryId: string): Promise<void> {
  visible.value = true
  activeTab.value = 'aiMail'
  showRawAttribution.value = false
  showInquiryItems.value = false
  replyForm.senderIdentityId = ''
  replyForm.attachQuoteId = ''
  replyForm.subject = ''
  replyForm.body = ''
  loading.value = true
  try {
    const res = await getInquiryDetailApi(inquiryId)
    detail.value = res
    await loadSupplementalData(res)
    if (res.aiTriageSnapshot) {
      fillReplyFromAiDraft()
    }
    else {
      replyForm.subject = `Re: Inquiry ${res.inquiryNo}`
    }
  }
  finally {
    loading.value = false
  }
}

async function reloadDetail(options?: { preserveEmptyBody?: boolean }): Promise<void> {
  if (!detail.value) {
    return
  }
  loading.value = true
  try {
    const res = await getInquiryDetailApi(detail.value.id)
    detail.value = res
    await loadSupplementalData(res)
    if (!options?.preserveEmptyBody && !replyForm.body && res.aiTriageSnapshot) {
      fillReplyFromAiDraft()
    }
  }
  finally {
    loading.value = false
  }
}

async function handleTriggerAiTriage(): Promise<void> {
  if (!detail.value) {
    return
  }
  triggeringAi.value = true
  try {
    await triggerInquiryAiTriageApi(detail.value.id)
    ElMessage.success('已派发 AI 预审任务，请稍候点击「刷新状态」查看结果')
    await reloadDetail()
  }
  finally {
    triggeringAi.value = false
  }
}

async function handleAdoptProfile(): Promise<void> {
  if (!detail.value?.aiTriageSnapshot) {
    return
  }
  const snap = detail.value.aiTriageSnapshot
  adoptingAi.value = true
  try {
    await adoptInquiryAiTriageApi(detail.value.id, {
      adoptProfile: true,
      adoptValidity: snap.suggestedValidity === CRM_INQUIRY_VALIDITY_STATUS.VALID,
    })
    ElMessage.success('已采纳 AI 客户画像、分层与标签')
    await reloadDetail()
    emit('updated')
  }
  finally {
    adoptingAi.value = false
  }
}

async function handleAdoptInvalidSpam(): Promise<void> {
  if (!detail.value) {
    return
  }
  adoptingAi.value = true
  try {
    await adoptInquiryAiTriageApi(detail.value.id, {
      adoptProfile: false,
      adoptValidity: true,
      validityStatus: CRM_INQUIRY_VALIDITY_STATUS.INVALID,
      invalidReason: detail.value.aiTriageSnapshot?.validityReason || 'AI 预审判定为无效垃圾询盘',
    })
    ElMessage.success('已标记为无效垃圾询盘（未创建垃圾客户档案）')
    await reloadDetail()
    emit('updated')
  }
  finally {
    adoptingAi.value = false
  }
}

async function handleSendBrandReply(): Promise<void> {
  if (!detail.value) {
    return
  }
  const subject = replyForm.subject.trim()
  const bodyHtml = normalizeReplyBodyHtml(replyForm.body)
  if (!subject || !bodyHtml) {
    ElMessage.warning('请填写邮件主题与回复正文')
    return
  }
  sendingReply.value = true
  try {
    const res = await replyInquiryMailApi(detail.value.id, {
      subject,
      bodyHtml,
      senderIdentityId: replyForm.senderIdentityId || undefined,
      attachQuoteId: replyForm.attachQuoteId || undefined,
    })
    ElMessage.success(res.quoteSent ? '已合并正式发出报价单并入队发送' : '品牌回复邮件已入队发送')
    replyForm.body = ''
    replyForm.attachQuoteId = ''
    await reloadDetail({ preserveEmptyBody: true })
    emit('updated')
  }
  finally {
    sendingReply.value = false
  }
}

async function handleCreateQuoteDraft(): Promise<void> {
  if (!detail.value) {
    return
  }
  creatingQuoteDraft.value = true
  try {
    await createQuoteDraftFromInquiryApi(detail.value.id)
    ElMessage.success('已基于询盘商品生成/复用商机报价草稿')
    await reloadDetail()
    emit('updated')
  }
  finally {
    creatingQuoteDraft.value = false
  }
}

function openEditQuote(quote: OrderQuoteVO): void {
  quoteSaveDialogRef.value?.openEdit(quote)
}

async function handleGenerateQuotePdf(quote: OrderQuoteVO): Promise<void> {
  generatingPdfId.value = quote.id
  try {
    await generateQuotePdfApi(quote.id, { docKind: 'QUOTE', templateLang: 'bilingual' })
    ElMessage.success('双语报价 PDF 已生成')
    await reloadDetail()
  }
  finally {
    generatingPdfId.value = null
  }
}

function openPreviewQuote(quote: OrderQuoteVO): void {
  quotePreviewDialogRef.value?.open(quote.id, 'pdf')
}

function openQuickSendQuote(quote: OrderQuoteVO): void {
  quickSendQuoteTarget.value = quote
  quickSendForm.recipientEmail = resolvedBuyerEmail.value
  quickSendForm.senderIdentityId = replyForm.senderIdentityId || ''
  quickSendForm.subject = detail.value?.aiTriageSnapshot?.draftReplySubject
    || `Quotation ${quote.quoteGroupNo} v${quote.versionNo}`
  quickSendForm.body = detail.value?.aiTriageSnapshot?.draftReplyBodyHtml
    || `Dear Buyer,\n\nPlease find attached our formal quotation ${quote.quoteGroupNo} (v${quote.versionNo}).\n\nBest regards`
  quickSendVisible.value = true
}

async function handleConfirmQuickSendQuote(): Promise<void> {
  if (!quickSendQuoteTarget.value) {
    return
  }
  if (!quickSendForm.recipientEmail.trim()) {
    ElMessage.warning('请填写买家收件邮箱')
    return
  }
  sendingQuote.value = true
  try {
    await sendQuoteApi(quickSendQuoteTarget.value.id, {
      channel: 'MAIL',
      recipientEmail: quickSendForm.recipientEmail.trim(),
      senderIdentityId: quickSendForm.senderIdentityId || undefined,
      subject: quickSendForm.subject.trim() || undefined,
      bodyHtml: normalizeReplyBodyHtml(quickSendForm.body) || undefined,
      autoApproveIfPermitted: true,
    })
    ElMessage.success('报价单已核准并经品牌邮箱入队发送')
    quickSendVisible.value = false
    await reloadDetail()
    emit('updated')
  }
  finally {
    sendingQuote.value = false
  }
}

async function handleEnsureAccount(): Promise<void> {
  if (!detail.value) {
    return
  }
  ensuringAccount.value = true
  try {
    await ensureInquiryAccountApi(detail.value.id)
    ElMessage.success('已补建关联客户档案、联系人与商机')
    await reloadDetail()
    emit('updated')
  }
  finally {
    ensuringAccount.value = false
  }
}

async function handleSaveAccountProfile(): Promise<void> {
  if (!detail.value?.accountId) {
    return
  }
  savingAccountProfile.value = true
  try {
    await updateAccountApi(detail.value.accountId, {
      customerTier: accountProfileForm.customerTier,
      industry: accountProfileForm.industry.trim() || null,
      tags: accountProfileForm.tags.map(t => t.trim()).filter(Boolean),
    })
    ElMessage.success('客户分层与标签已保存')
    await reloadDetail()
    emit('updated')
  }
  finally {
    savingAccountProfile.value = false
  }
}

async function handleAccountDataChanged(): Promise<void> {
  await reloadDetail()
  emit('updated')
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
.command-drawer {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.header-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}

.header-top {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.header-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.buyer-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.header-sub {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12px;
  color: var(--n1-text-2);
}

.attribution-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--n1-divider);
}

.attribution-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.custom-notes-bar {
  font-size: 12px;
  color: var(--n1-text-2);
  padding: 6px 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
}

.tab-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.panel-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.panel-title-group,
.panel-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.ai-summary-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ai-summary-text {
  font-size: 13px;
  line-height: 1.5;
  color: var(--n1-text-1);
  white-space: pre-wrap;
}

.ai-suggest-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--n1-text-2);
}

.meta-sep {
  margin-left: 8px;
}

.ai-reason {
  font-size: 12px;
  color: var(--n1-text-2);
}

.ai-questions {
  font-size: 12px;
  color: var(--n1-text-2);
}

.sub-label {
  font-weight: 600;
  color: var(--n1-text-1);
}

.question-list {
  margin: 4px 0 0;
  padding-left: 18px;
}

.ai-adopt-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 4px;
}

.message-box {
  padding: 10px 12px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-1);
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
}

.sub-table-wrap {
  margin-top: 4px;
}

.empty-tip {
  font-size: 13px;
  color: var(--n1-text-3);
}

.attachment-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.attachment-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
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

.mail-timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 260px;
  overflow-y: auto;
}

.mail-item {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}

.mail-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.mail-item-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.mail-subject {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.mail-time,
.mail-addr {
  font-size: 12px;
  color: var(--n1-text-3);
}

.mail-body {
  margin-top: 6px;
  font-size: 13px;
  color: var(--n1-text-1);
  white-space: pre-wrap;
  word-break: break-word;
}

.inline-alert {
  margin-bottom: 12px;
}

.ensure-banner-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 4px;
}

.timeline-card {
  padding: 8px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
}

.timeline-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.timeline-actor {
  font-size: 12px;
  color: var(--n1-text-2);
}

.timeline-summary {
  font-size: 13px;
  color: var(--n1-text-1);
}

.snapshot-pre {
  margin: 0;
  padding: 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  color: var(--n1-text-2);
  font-size: 12px;
  overflow-x: auto;
}
</style>
