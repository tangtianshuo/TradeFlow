<!--
  作者: Void
  创建: 2026-12-11

  描述: 邮件中心（Mail）业务邮件线程会话详情、品牌身份回复、附件下载与 UNKNOWN 核查抽屉
-->
<template>
  <el-drawer
    v-model="visible"
    :title="drawerTitle"
    size="760px"
    destroy-on-close
  >
    <div v-loading="loading" class="thread-drawer">
      <el-descriptions
        v-if="thread"
        :column="2"
        border
        size="small"
        class="meta-desc"
      >
        <el-descriptions-item label="归属站点">
          {{ thread.siteName || thread.siteId }}
        </el-descriptions-item>
        <el-descriptions-item label="客户 / 商机">
          {{ thread.companyName || '-' }} {{ thread.oppNo ? `(${thread.oppNo})` : '' }}
        </el-descriptions-item>
        <el-descriptions-item label="联系人">
          {{ thread.contactName || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="当前负责人">
          {{ thread.ownerName || '未分配' }}
        </el-descriptions-item>
      </el-descriptions>

      <div v-if="thread" class="message-list">
        <div
          v-for="msg in thread.messages"
          :key="msg.id"
          class="message-card"
        >
          <div class="message-header">
            <div class="message-badges">
              <el-tag :type="getMailDirectionMeta(msg.direction).tagType" size="small">
                {{ getMailDirectionMeta(msg.direction).label }}
              </el-tag>
              <el-tag :type="getMailKindMeta(msg.messageKind).tagType" size="small">
                {{ getMailKindMeta(msg.messageKind).label }}
              </el-tag>
              <el-tag :type="getDeliveryStatusMeta(msg.deliveryStatus).tagType" size="small">
                {{ getDeliveryStatusMeta(msg.deliveryStatus).label }}
              </el-tag>
            </div>
            <span class="message-time">{{ formatDateTime(msg.sentOrReceivedAt) }}</span>
          </div>

          <div class="message-addresses">
            <div><strong>From：</strong>{{ msg.fromAddress }}</div>
            <div><strong>To：</strong>{{ (msg.toAddresses || []).join(', ') }}</div>
            <div v-if="msg.ccAddresses?.length">
              <strong>Cc：</strong>{{ msg.ccAddresses.join(', ') }}
            </div>
            <div><strong>Subject：</strong>{{ msg.subject }}</div>
          </div>

          <div class="message-body">
            {{ msg.bodyText || '（无纯文本正文）' }}
          </div>

          <div v-if="msg.attachments?.length" class="attachment-list">
            <div v-for="att in msg.attachments" :key="att.id" class="attachment-item">
              <span>{{ att.fileName }}</span>
              <el-tag
                :type="att.scanStatus === 1 ? 'success' : att.scanStatus === 2 ? 'danger' : 'warning'"
                size="small"
              >
                {{ att.scanStatus === 1 ? '安全' : att.scanStatus === 2 ? '已隔离' : '待扫描' }}
              </el-tag>
              <el-button
                v-if="att.scanStatus === 1"
                link
                type="primary"
                size="small"
                @click="handleDownloadAttachment(att)"
              >
                下载附件
              </el-button>
            </div>
          </div>

          <div class="message-actions">
            <el-button
              v-if="canCancelMailMessage(msg.deliveryStatus)"
              v-hasPermi="'mail:message:send'"
              link
              type="warning"
              size="small"
              @click="handleCancelMessage(msg)"
            >
              撤销发送
            </el-button>
            <el-button
              v-if="canResolveUnknownMail(msg.deliveryStatus)"
              v-hasPermi="'mail:message:resolve-unknown'"
              link
              type="danger"
              size="small"
              @click="openUnknownDialog(msg)"
            >
              核查 UNKNOWN
            </el-button>
          </div>
        </div>
      </div>

      <div class="reply-box">
        <h4 class="reply-title">
          {{ thread ? 'CRM 品牌身份回复' : '撰写新品牌邮件' }}
        </h4>
        <el-form ref="replyFormRef" :model="replyForm" :rules="replyRules" label-width="110px">
          <el-form-item label="归属站点" prop="siteId">
            <el-select
              v-model="replyForm.siteId"
              placeholder="请选择站点"
              style="width: 100%"
              :disabled="Boolean(thread)"
              @change="loadSenderIdentities"
            >
              <el-option
                v-for="site in sites"
                :key="site.id"
                :label="site.name"
                :value="site.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="品牌发信身份" prop="senderIdentityId">
            <el-select
              v-model="replyForm.senderIdentityId"
              placeholder="请选择站点品牌 From / Reply-To"
              style="width: 100%"
            >
              <el-option
                v-for="identity in senderIdentities"
                :key="identity.id"
                :label="`${identity.displayName} <${identity.fromEmail}> (Reply-To: ${identity.replyToEmail})`"
                :value="identity.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="收件人" prop="toText">
            <el-input
              v-model="replyForm.toText"
              placeholder="多个收件人请用逗号分隔"
            />
          </el-form-item>
          <el-form-item label="抄送">
            <el-input
              v-model="replyForm.ccText"
              placeholder="可选，多个抄送地址用逗号分隔"
            />
          </el-form-item>
          <el-form-item label="邮件主题" prop="subject">
            <el-input v-model="replyForm.subject" placeholder="请输入邮件主题" />
          </el-form-item>
          <el-form-item label="回复正文" prop="bodyHtml">
            <el-input
              v-model="replyForm.bodyHtml"
              type="textarea"
              :rows="5"
              placeholder="请输入回复正文内容（提交后入队 Outbox 并关联线程）"
            />
          </el-form-item>
          <el-form-item>
            <el-button
              v-hasPermi="'mail:message:send'"
              type="primary"
              :loading="sending"
              @click="handleSend"
            >
              发送品牌邮件
            </el-button>
          </el-form-item>
        </el-form>
      </div>
    </div>

    <MailUnknownResolveDialog ref="unknownDialogRef" @resolved="refreshDetail" />
  </el-drawer>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteVO } from '@/api/cms/site'
import type { MailSenderIdentityVO } from '@/api/mail/mailbox'
import { getSenderIdentitiesApi } from '@/api/mail/mailbox'
import type { MailAttachmentVO, MailMessageVO, MailThreadDetailVO } from '@/api/mail/thread'
import {
  buildMailAttachmentDownloadUrl,
  canCancelMailMessage,
  canResolveUnknownMail,
  cancelMailMessageApi,
  downloadMailAttachmentApi,
  getDeliveryStatusMeta,
  getMailDirectionMeta,
  getMailKindMeta,
  getMailThreadDetailApi,
  sendMailMessageApi,
} from '@/api/mail/thread'
import { formatDateTime } from '@/utils/format'
import MailUnknownResolveDialog from '@/views/mail/thread/components/MailUnknownResolveDialog.vue'

defineOptions({ name: 'MailThreadDrawer' })

const props = defineProps<{
  sites: CmsSiteVO[]
}>()

const emit = defineEmits<{ updated: [] }>()

const visible = ref(false)
const loading = ref(false)
const sending = ref(false)
const thread = ref<MailThreadDetailVO | null>(null)
const senderIdentities = ref<MailSenderIdentityVO[]>([])
const replyFormRef = ref<FormInstance>()
const unknownDialogRef = ref<InstanceType<typeof MailUnknownResolveDialog>>()

const replyForm = reactive({
  siteId: '',
  senderIdentityId: '',
  toText: '',
  ccText: '',
  subject: '',
  bodyHtml: '',
})

const replyRules: FormRules = {
  siteId: [{ required: true, message: '请选择归属站点', trigger: 'change' }],
  senderIdentityId: [{ required: true, message: '请选择品牌发信身份', trigger: 'change' }],
  toText: [{ required: true, message: '请填写收件人邮箱', trigger: 'blur' }],
  subject: [{ required: true, message: '请填写邮件主题', trigger: 'blur' }],
  bodyHtml: [{ required: true, message: '请填写邮件正文', trigger: 'blur' }],
}

const drawerTitle = computed(() =>
  thread.value ? `邮件会话：${thread.value.subject}` : '撰写品牌邮件',
)

async function openThread(threadId: string): Promise<void> {
  visible.value = true
  loading.value = true
  try {
    const detail = await getMailThreadDetailApi(threadId)
    thread.value = detail
    replyForm.siteId = detail.siteId
    replyForm.subject = detail.subject.startsWith('Re:') ? detail.subject : `Re: ${detail.subject}`
    const latestInbound = [...detail.messages].reverse().find(m => m.direction === 1)
    replyForm.toText = latestInbound?.fromAddress ?? ''
    replyForm.ccText = ''
    replyForm.bodyHtml = ''
    await loadSenderIdentities(detail.siteId)
  }
  finally {
    loading.value = false
  }
}

async function openCompose(defaultSiteId?: string): Promise<void> {
  thread.value = null
  replyForm.siteId = defaultSiteId || props.sites[0]?.id || ''
  replyForm.senderIdentityId = ''
  replyForm.toText = ''
  replyForm.ccText = ''
  replyForm.subject = ''
  replyForm.bodyHtml = ''
  visible.value = true
  if (replyForm.siteId) {
    await loadSenderIdentities(replyForm.siteId)
  }
}

async function loadSenderIdentities(siteId: string): Promise<void> {
  if (!siteId) {
    senderIdentities.value = []
    return
  }
  senderIdentities.value = await getSenderIdentitiesApi({ siteId })
  const preferred = senderIdentities.value.find(item => item.isDefault) ?? senderIdentities.value[0]
  replyForm.senderIdentityId = preferred?.id ?? ''
}

async function refreshDetail(): Promise<void> {
  if (thread.value) {
    await openThread(thread.value.id)
  }
  emit('updated')
}

async function handleSend(): Promise<void> {
  const valid = await replyFormRef.value?.validate().catch(() => false)
  if (!valid) {
    return
  }
  const toAddresses = replyForm.toText.split(',').map(v => v.trim()).filter(Boolean)
  const ccAddresses = replyForm.ccText.split(',').map(v => v.trim()).filter(Boolean)
  const lastMsg = thread.value?.messages[thread.value.messages.length - 1]
  sending.value = true
  try {
    await sendMailMessageApi({
      threadId: thread.value?.id,
      siteId: replyForm.siteId,
      senderIdentityId: replyForm.senderIdentityId,
      opportunityId: thread.value?.opportunityId ?? undefined,
      toAddresses,
      ccAddresses: ccAddresses.length > 0 ? ccAddresses : undefined,
      subject: replyForm.subject.trim(),
      bodyHtml: replyForm.bodyHtml,
      inReplyTo: lastMsg?.rfcMessageId ?? undefined,
    })
    ElMessage.success('品牌邮件已加入发信队列')
    replyForm.bodyHtml = ''
    if (thread.value) {
      await refreshDetail()
    }
    else {
      visible.value = false
      emit('updated')
    }
  }
  finally {
    sending.value = false
  }
}

async function handleCancelMessage(msg: MailMessageVO): Promise<void> {
  const confirmed = await ElMessageBox.confirm('确定在投递前撤销该封排队中的邮件吗？', '撤销确认', {
    type: 'warning',
  })
    .then(() => true)
    .catch(() => false)
  if (!confirmed) {
    return
  }
  await cancelMailMessageApi(msg.id)
  ElMessage.success('已撤销排队邮件')
  await refreshDetail()
}

function openUnknownDialog(msg: MailMessageVO): void {
  unknownDialogRef.value?.open(msg)
}

async function handleDownloadAttachment(att: MailAttachmentVO): Promise<void> {
  const downloadUrl = buildMailAttachmentDownloadUrl(att.storageKey, att.fileName)
  const blob = await downloadMailAttachmentApi(att.storageKey, att.fileName)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = att.fileName
  anchor.dataset.downloadEndpoint = downloadUrl
  anchor.click()
  URL.revokeObjectURL(url)
}

defineExpose({ openThread, openCompose })
</script>

<style scoped>
.thread-drawer {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.meta-desc {
  margin-bottom: 4px;
}

.message-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.message-card {
  padding: 12px 14px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
}

.message-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.message-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.message-time {
  font-size: 12px;
  color: var(--n1-text-3);
}

.message-addresses {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--n1-text-2);
  margin-bottom: 8px;
}

.message-body {
  padding: 10px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-table-header-bg);
  color: var(--n1-text-1);
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
}

.attachment-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.attachment-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--n1-text-2);
}

.message-actions {
  margin-top: 8px;
  display: flex;
  gap: 10px;
}

.reply-box {
  padding: 14px;
  background: var(--n1-card-bg);
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
}

.reply-title {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--n1-text-1);
}
</style>
