<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）报价审批、Mail 正式发送、买家确认登记、旧版确认主管复核与幂等转单弹窗集合
-->
<template>
  <!-- 异常报价提交审批 / 主管审批 -->
  <el-dialog
    v-model="approvalVisible"
    :title="approvalMode === 'submit' ? '提交异常报价审批' : '主管审批异常报价'"
    width="480px"
    destroy-on-close
  >
    <el-form label-width="92px">
      <el-form-item label="目标报价">
        <span>{{ activeQuote?.quoteGroupNo }} v{{ activeQuote?.versionNo }}</span>
      </el-form-item>
      <el-form-item v-if="approvalMode === 'submit'" label="触发原因">
        <el-input
          v-model="approvalForm.triggerReason"
          type="textarea"
          :rows="3"
          placeholder="例如：低于参考毛利率 / 给予 60 天赊销账期"
        />
      </el-form-item>
      <template v-else>
        <el-form-item label="审批结论">
          <el-radio-group v-model="approvalForm.approved">
            <el-radio :value="true">
              审批通过（允许发送）
            </el-radio>
            <el-radio :value="false">
              驳回退回草稿
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="审批意见">
          <el-input
            v-model="approvalForm.comment"
            type="textarea"
            :rows="3"
            placeholder="填写审批意见"
          />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button @click="approvalVisible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="submitApproval">
        确认
      </el-button>
    </template>
  </el-dialog>

  <!-- 正式发送报价 -->
  <el-dialog
    v-model="sendVisible"
    title="正式发送报价（冻结当前版本）"
    width="560px"
    destroy-on-close
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      title="正式发送仅当邮件进入 SMTP_ACCEPTED 或线下补录发送凭证后置为已正式发出并冻结版本。"
    />
    <el-form label-width="104px">
      <el-form-item label="发送方式">
        <el-radio-group v-model="sendForm.channel">
          <el-radio value="MAIL">
            通过 Mail 模块正式发出
          </el-radio>
          <el-radio value="OFFLINE">
            线下补录发送凭证
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <template v-if="sendForm.channel === 'MAIL'">
        <el-form-item label="发信身份">
          <el-select
            v-model="sendForm.senderIdentityId"
            placeholder="选择站点品牌发信身份"
            style="width: 100%"
          >
            <el-option
              v-for="item in senderIdentities"
              :key="item.id"
              :label="`${item.displayName} <${item.fromEmail}>`"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="收件邮箱">
          <el-input v-model="sendForm.recipientEmail" placeholder="buyer@company.com" />
        </el-form-item>
        <el-form-item label="邮件主题">
          <el-input v-model="sendForm.subject" placeholder="Quotation / PI" />
        </el-form-item>
        <el-form-item label="邮件正文">
          <el-input
            v-model="sendForm.bodyHtml"
            type="textarea"
            :rows="4"
            placeholder="请输入邮件正文"
          />
        </el-form-item>
      </template>
      <el-form-item v-else label="线下发送凭证">
        <el-input
          v-model="sendForm.offlineProofNote"
          type="textarea"
          :rows="3"
          placeholder="填写线下发送渠道与时间说明（如 WhatsApp 已发送 PDF）"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="sendVisible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="submitSend">
        正式发送
      </el-button>
    </template>
  </el-dialog>

  <!-- 登记买家确认 / 旧版确认主管复核 -->
  <el-dialog
    v-model="confirmVisible"
    :title="confirmMode === 'register' ? '登记买家确认凭证' : '旧版 / 过期报价确认主管复核'"
    width="520px"
    destroy-on-close
  >
    <el-alert
      v-if="confirmMode === 'register' && willRequireReview"
      type="warning"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      title="当前报价版本已被替代或已过期，登记确认后将阻断直接转单并自动提交主管复核。"
    />
    <el-form label-width="108px">
      <template v-if="confirmMode === 'register'">
        <el-form-item label="确认方式">
          <el-select v-model="confirmForm.evidenceType" style="width: 100%" @change="confirmForm.file = null">
            <el-option
              v-for="item in ORDER_CONFIRMATION_EVIDENCE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="confirmForm.evidenceType === ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY" label="关联邮件 ID" required>
          <el-input
            v-model="confirmForm.mailMessageId"
            placeholder="邮件回复确认时必填"
          />
        </el-form-item>
        <el-form-item v-else label="确认凭证" required>
          <input :key="confirmForm.evidenceType" type="file" accept="application/pdf,image/jpeg,image/png" @change="chooseEvidence">
          <div>支持 PDF、JPEG、PNG，单个文件最多 5 MiB。</div>
        </el-form-item>
        <el-form-item label="说明备注">
          <el-input
            v-model="confirmForm.note"
            type="textarea"
            :rows="2"
            placeholder="买家确认细节说明"
          />
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item label="复核结论">
          <el-radio-group v-model="reviewForm.approved">
            <el-radio :value="true">
              复核放行（允许按此确认转单）
            </el-radio>
            <el-radio :value="false">
              驳回（退回销售重发新版报价）
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="复核说明">
          <el-input
            v-model="reviewForm.comment"
            type="textarea"
            :rows="3"
            placeholder="确认买家是否接受最新交期与条款"
          />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button @click="confirmVisible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="submitConfirmation">
        确认提交
      </el-button>
    </template>
  </el-dialog>

  <!-- 幂等转成销售订单 -->
  <el-dialog
    v-model="convertVisible"
    title="确认报价转为销售订单（幂等）"
    width="520px"
    destroy-on-close
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
      title="同一确认报价多次触发转单将幂等返回同一销售主订单，自动锁定下单汇率并推进商机至成交。"
    />
    <el-form label-width="108px">
      <el-form-item label="来源报价">
        <span>{{ activeQuote?.quoteGroupNo }} v{{ activeQuote?.versionNo }} ({{ activeQuote?.currency }} {{ activeQuote?.totalAmount }})</span>
      </el-form-item>
      <el-form-item label="本位币" required>
        <el-input v-model="convertForm.baseCurrency" maxlength="3" placeholder="如 USD" />
      </el-form-item>
      <template v-if="convertForm.baseCurrency.trim().toUpperCase() !== activeQuote?.currency">
        <el-form-item label="锁定汇率" required>
          <el-input-number v-model="convertForm.fxRate" :precision="6" :min="0.000001" :controls="false" />
          <span>每 1 {{ activeQuote?.currency }} 折合的 {{ convertForm.baseCurrency.toUpperCase() }} 金额</span>
        </el-form-item>
        <el-form-item label="汇率依据">
          <el-input v-model="convertForm.rateBasisNote" maxlength="200" placeholder="汇率日期及来源" />
        </el-form-item>
      </template>
      <el-form-item label="指派跟单">
        <el-select
          v-model="convertForm.merchandiserId"
          clearable
          filterable
          placeholder="选择跟单负责人"
          style="width: 100%"
        >
          <el-option
            v-for="u in users"
            :key="u.id"
            :label="u.nickname || u.username"
            :value="u.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="指派财务">
        <el-select
          v-model="convertForm.financeId"
          clearable
          filterable
          placeholder="选择财务负责人"
          style="width: 100%"
        >
          <el-option
            v-for="u in users"
            :key="u.id"
            :label="u.nickname || u.username"
            :value="u.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="放单门槛">
        <el-select v-model="convertForm.releaseGateMode" style="width: 100%">
          <el-option
            v-for="item in ORDER_RELEASE_GATE_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="转单备注">
        <el-input
          v-model="convertForm.remark"
          type="textarea"
          :rows="2"
          placeholder="补充交接说明"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="convertVisible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="submitConvert">
        确认转单
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { MailSenderIdentityVO } from '@/api/mail/mailbox'
import { getSenderIdentitiesApi } from '@/api/mail/mailbox'
import type { OrderConfirmationEvidenceType, OrderQuoteVO } from '@/api/order/quote'
import {
  ORDER_CONFIRMATION_EVIDENCE_OPTIONS,
  ORDER_CONFIRMATION_EVIDENCE_TYPE,
  approveQuoteApi,
  convertQuoteToOrderApi,
  registerBuyerConfirmationApi,
  requiresManagerReviewForQuote,
  reviewBuyerConfirmationApi,
  sendQuoteApi,
  submitQuoteApprovalApi,
} from '@/api/order/quote'
import { ORDER_RELEASE_GATE_MODE, ORDER_RELEASE_GATE_OPTIONS } from '@/api/order/sales-order'
import type { UserVO } from '@/api/system/user'

defineProps<{
  users: UserVO[]
}>()

const emit = defineEmits<{
  done: []
  converted: [orderNo: string]
}>()

const submitting = ref(false)
const activeQuote = ref<OrderQuoteVO | null>(null)
const senderIdentities = ref<MailSenderIdentityVO[]>([])

const approvalVisible = ref(false)
const approvalMode = ref<'submit' | 'approve'>('submit')
const approvalForm = reactive({
  triggerReason: '',
  approved: true,
  comment: '',
})

const sendVisible = ref(false)
const sendForm = reactive({
  channel: 'MAIL' as 'MAIL' | 'OFFLINE',
  senderIdentityId: '',
  recipientEmail: '',
  subject: '',
  bodyHtml: '',
  offlineProofNote: '',
})

const confirmVisible = ref(false)
const confirmMode = ref<'register' | 'review'>('register')
const confirmForm = reactive({
  evidenceType: ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI as OrderConfirmationEvidenceType,
  mailMessageId: '',
  file: null as File | null,
  note: '',
})
const reviewForm = reactive({
  approved: true,
  comment: '',
})

const convertVisible = ref(false)
const convertForm = reactive({
  baseCurrency: 'USD',
  fxRate: undefined as number | undefined,
  rateBasisNote: '',
  merchandiserId: undefined as string | undefined,
  financeId: undefined as string | undefined,
  releaseGateMode: ORDER_RELEASE_GATE_MODE.FULL_PAYMENT as number,
  remark: '',
})

const willRequireReview = computed(() =>
  activeQuote.value
    ? requiresManagerReviewForQuote(activeQuote.value.status, activeQuote.value.validUntil)
    : false,
)

function openSubmitApproval(quote: OrderQuoteVO): void {
  activeQuote.value = quote
  approvalMode.value = 'submit'
  approvalForm.triggerReason = ''
  approvalVisible.value = true
}

function openApprove(quote: OrderQuoteVO): void {
  activeQuote.value = quote
  approvalMode.value = 'approve'
  approvalForm.approved = true
  approvalForm.comment = ''
  approvalVisible.value = true
}

async function submitApproval(): Promise<void> {
  if (!activeQuote.value) {
    return
  }
  submitting.value = true
  try {
    if (approvalMode.value === 'submit') {
      if (!approvalForm.triggerReason.trim()) {
        ElMessage.warning('请填写异常审批原因')
        return
      }
      await submitQuoteApprovalApi(activeQuote.value.id, {
        triggerReason: approvalForm.triggerReason.trim(),
      })
      ElMessage.success('已提交异常报价审批')
    }
    else {
      await approveQuoteApi(activeQuote.value.id, {
        approved: approvalForm.approved,
        comment: approvalForm.comment.trim() || undefined,
      })
      ElMessage.success(approvalForm.approved ? '已审批通过' : '已驳回报价')
    }
    approvalVisible.value = false
    emit('done')
  }
  finally {
    submitting.value = false
  }
}

async function openSend(quote: OrderQuoteVO): Promise<void> {
  activeQuote.value = quote
  sendForm.channel = 'MAIL'
  sendForm.senderIdentityId = ''
  sendForm.recipientEmail = ''
  sendForm.subject = `Quotation ${quote.quoteGroupNo} v${quote.versionNo}`
  sendForm.bodyHtml = `<p>Dear Customer,</p><p>Please find attached our quotation ${quote.quoteGroupNo} (v${quote.versionNo}).</p>`
  sendForm.offlineProofNote = ''
  sendVisible.value = true
  try {
    senderIdentities.value = await getSenderIdentitiesApi({ siteId: quote.siteId })
    const defaultSender = senderIdentities.value.find(item => item.isDefault) || senderIdentities.value[0]
    if (defaultSender) {
      sendForm.senderIdentityId = defaultSender.id
    }
  }
  catch {
    senderIdentities.value = []
  }
}

async function submitSend(): Promise<void> {
  if (!activeQuote.value) {
    return
  }
  submitting.value = true
  try {
    if (sendForm.channel === 'MAIL') {
      if (!sendForm.senderIdentityId || !sendForm.recipientEmail.trim()) {
        ElMessage.warning('请选择发信身份并填写收件邮箱')
        return
      }
      await sendQuoteApi(activeQuote.value.id, {
        channel: 'MAIL',
        senderIdentityId: sendForm.senderIdentityId,
        recipientEmail: sendForm.recipientEmail.trim(),
        subject: sendForm.subject.trim() || undefined,
        bodyHtml: sendForm.bodyHtml || undefined,
      })
    }
    else {
      if (!sendForm.offlineProofNote.trim()) {
        ElMessage.warning('请填写线下发送凭证说明')
        return
      }
      await sendQuoteApi(activeQuote.value.id, {
        channel: 'OFFLINE',
        offlineProofNote: sendForm.offlineProofNote.trim(),
      })
    }
    ElMessage.success('报价正式发送指令已提交')
    sendVisible.value = false
    emit('done')
  }
  finally {
    submitting.value = false
  }
}

function openRegisterConfirmation(quote: OrderQuoteVO, replyId?:string): void {
  activeQuote.value = quote
  confirmMode.value = 'register'
  confirmForm.evidenceType = replyId?ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY:ORDER_CONFIRMATION_EVIDENCE_TYPE.SIGNED_PI
  confirmForm.mailMessageId = replyId??''
  confirmForm.file = null
  confirmForm.note = ''
  confirmVisible.value = true
}

function openReviewConfirmation(quote: OrderQuoteVO): void {
  activeQuote.value = quote
  confirmMode.value = 'review'
  reviewForm.approved = true
  reviewForm.comment = ''
  confirmVisible.value = true
}

function chooseEvidence(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  confirmForm.file = null
  if (!file)
    return
  if (!file.size || file.size > 5 * 1024 * 1024) {
    input.value = ''
    ElMessage.warning('请选择非空且不超过 5 MiB 的凭证')
    return
  }
  confirmForm.file = file
}

function readEvidence(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.onerror = () => reject(new Error('无法读取确认凭证'))
    reader.readAsDataURL(file)
  })
}

async function submitConfirmation(): Promise<void> {
  if (!activeQuote.value) {
    return
  }
  submitting.value = true
  try {
    if (confirmMode.value === 'register') {
      const byMail = confirmForm.evidenceType === ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY
      if (byMail ? !confirmForm.mailMessageId.trim() : !confirmForm.file) {
        ElMessage.warning(byMail ? '请填写买家回复邮件 ID' : '请上传买家确认凭证')
        return
      }
      await registerBuyerConfirmationApi(activeQuote.value.id, {
        evidenceType: confirmForm.evidenceType,
        mailMessageId: byMail ? confirmForm.mailMessageId.trim() : undefined,
        evidenceBase64: byMail ? undefined : await readEvidence(confirmForm.file!),
        confirmedAt: Date.now(),
        note: confirmForm.note.trim() || undefined,
      })
      ElMessage.success('已登记买家确认记录')
    }
    else {
      const confirmationId = activeQuote.value.latestConfirmation?.id
      if (!confirmationId) {
        ElMessage.error('未找到待复核的确认记录')
        return
      }
      await reviewBuyerConfirmationApi(confirmationId, {
        approved: reviewForm.approved,
        comment: reviewForm.comment.trim() || undefined,
      })
      ElMessage.success(reviewForm.approved ? '主管复核已放行' : '已驳回旧版确认')
    }
    confirmVisible.value = false
    emit('done')
  }
  finally {
    submitting.value = false
  }
}

function openConvert(quote: OrderQuoteVO): void {
  activeQuote.value = quote
  convertForm.baseCurrency = 'USD'
  convertForm.fxRate = undefined
  convertForm.rateBasisNote = ''
  convertForm.merchandiserId = undefined
  convertForm.financeId = undefined
  convertForm.releaseGateMode = ORDER_RELEASE_GATE_MODE.FULL_PAYMENT
  convertForm.remark = ''
  convertVisible.value = true
}

async function submitConvert(): Promise<void> {
  if (!activeQuote.value) {
    return
  }
  submitting.value = true
  try {
    const baseCurrency = convertForm.baseCurrency.trim().toUpperCase()
    const crossCurrency = baseCurrency !== activeQuote.value.currency
    if (!/^[A-Z]{3}$/.test(baseCurrency) || (crossCurrency && !(Number(convertForm.fxRate) > 0))) {
      ElMessage.warning('请输入三位本位币代码，跨币种转单须填写正汇率')
      return
    }
    const result = await convertQuoteToOrderApi({
      baseCurrency,
      fxRate: crossCurrency ? convertForm.fxRate : undefined,
      rateBasisNote: crossCurrency ? convertForm.rateBasisNote.trim() || undefined : undefined,
      sourceQuoteId: activeQuote.value.id,
      merchandiserId: convertForm.merchandiserId,
      financeId: convertForm.financeId,
      releaseGateMode: convertForm.releaseGateMode,
      remark: convertForm.remark.trim() || undefined,
    })
    ElMessage.success(
      result.idempotentReused
        ? `报价已存在关联订单（幂等返回：${result.orderNo}）`
        : `转单成功，已生成销售订单 ${result.orderNo}`,
    )
    convertVisible.value = false
    emit('converted', result.orderNo)
    emit('done')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({
  openSubmitApproval,
  openApprove,
  openSend,
  openRegisterConfirmation,
  openReviewConfirmation,
  openConvert,
})
</script>
