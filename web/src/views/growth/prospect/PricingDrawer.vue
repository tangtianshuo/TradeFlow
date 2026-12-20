<!--
  作者: Void
  创建: 2026-12-18

  描述: 从原始采购需求核价、预览 PDF、审核邮件并跟踪买家确认和订单
-->
<template>
  <el-drawer
    class="pricing-drawer"
    :model-value="true"
    size="min(820px,98vw)"
    :title="detail ? detail.company + ' · 智能报价' : '智能报价'"
    :before-close="close"
    @closed="emit('close')"
  >
    <div v-if="detail" v-loading="busy" class="content">
      <section class="rfq">
        <div class="line">
          <strong>{{ detail.contact }} · {{ detail.recipient }}</strong>
          <el-button
            v-if="detail.inquiry"
            link
            type="primary"
            @click="inquiry?.open(detail.inquiry.id)"
          >
            {{ detail.inquiry.no }} ↗
          </el-button>
          <el-button
            v-else-if="canIntake && !detail.reason"
            type="primary"
            plain
            @click="convert"
          >
            补建 CRM 询盘
          </el-button>
        </div>
        <div class="facts">
          <b v-if="detail.afterSend">原询盘</b>
          <span
            v-for="(value, k) in detail.needs"
            :key="k"
          >{{ fields[k] }} <b>{{ value }}</b></span>
        </div>
        <details :open="detail.afterSend">
          <summary>{{ detail.afterSend?'报价后有新回信 · 核实客户是否确认报价':'核对来信原文' }}</summary>
          <p>{{ detail.text }}</p>
        </details>
      </section>
      <el-alert v-if="detail.reason && !quote?.sentAt" :title="detail.reason" type="warning" :closable="false" />
      <p v-else-if="!detail.inquiry">
        自动归档尚未完成，历史询价或补齐权限后可手动补建。需要 CRM 询盘与商机创建权限。
      </p>
      <section v-if="quote" class="quote">
        <div class="line">
          <strong>{{ quote.no }} v{{ quote.version }} · {{ quote.currency }} {{ quote.amount.toFixed(2) }}</strong>
          <el-tag>{{ quote.queued ? '投递中' : getQuoteStatusMeta(quote.status).label }}</el-tag>
          <el-button link type="primary" @click="preview?.open(quote.id)">
            报价明细
          </el-button>
          <el-button
            v-if="quote.pdf"
            type="primary"
            link
            @click="preview?.open(quote.id, 'pdf')"
          >
            预览 PDF
          </el-button>
        </div>
        <div v-if="detail.snapshot" class="figures">
          预计成本 {{ detail.snapshot.totals.cost.toFixed(2) }} · 毛利
          {{ detail.snapshot.totals.profit.toFixed(2) }} · 毛利率
          {{ (detail.snapshot.totals.margin * 100).toFixed(2) }}% · 有效至
          {{ new Date(quote.validUntil).toISOString().slice(0, 10) }}
        </div>
        <p v-if="quote.queued">
          已提交邮件系统，等待投递回执。请勿重复发送。
        </p>
        <p v-else-if="quote.sentAt&&!workflow?.convertedOrderId">
          正式发出于
          {{ new Date(quote.sentAt).toLocaleString('zh-CN') }}。收到买家明确确认后可登记凭证，再转销售订单。
        </p>
        <p v-else-if="workflow?.convertedOrderId">
          买家确认已登记，销售订单已生成。
        </p>
        <p v-else-if="quote.status === 1">
          等待主管审批。通过后可生成报价邮件。
        </p>
        <p v-else-if="low">
          毛利率低于 {{ detail.threshold * 100 }}%，请调整报价或提交主管审批。
        </p>
        <p v-else-if="!detail.snapshot || quote.version > 1">
          请在交易履约的报价管理中核对版本、金额和后续处理。
        </p>
        <p v-else-if="detail.snapshot.input.replyId !== detail.replyId">
          收到新的询价，请核对数量及条款后重新核价。
        </p>
        <div v-if="workflow" class="line">
          <el-button
            v-if="quote.status === 1 && has('order:quote:approve')"
            @click="flow?.openApprove(workflow)"
          >
            主管审批
          </el-button>
          <el-button
            v-if="
              canRegisterBuyerConfirmation(quote.status) &&
                has('order:quote:update') &&
                !workflow.convertedOrderId
            "
            @click="flow?.openRegisterConfirmation(workflow, detail.afterSend ? detail.replyId : undefined)"
          >
            登记买家确认
          </el-button>
          <el-button
            v-if="workflow.latestConfirmation?.reviewStatus === 1 && has('order:quote:approve')"
            @click="flow?.openReviewConfirmation(workflow)"
          >
            复核买家确认
          </el-button>
          <el-button
            v-if="
              canConvertQuoteToOrder(quote.status, workflow.latestConfirmation, quote.validUntil) &&
                !workflow.convertedOrderId &&
                has('order:order:create')
            "
            type="primary"
            @click="order"
          >
            转销售订单
          </el-button>
          <b v-if="workflow.convertedOrderNo && has('order:order:query')">已转单 · {{ workflow.convertedOrderNo }}</b>
        </div>
      </section>
      <section v-if="mail" class="mail">
        <div class="line">
          <b>报价邮件</b><el-tag size="small">
            {{ mail.source === 'model' ? 'AI 辅助' : '本地模板' }}
          </el-tag>
        </div>
        <p>{{ detail.from }} → {{ detail.recipient }} · 附件 {{ quote?.no }}.pdf</p>
        <el-input v-model="mail.subject" aria-label="报价邮件主题" maxlength="200" />
        <el-input
          v-model="mail.body"
          type="textarea"
          :rows="14"
          aria-label="报价邮件正文"
          maxlength="4000"
          show-word-limit
        />
        <el-checkbox v-model="checked">
          已核对买家、价格、条款、PDF 附件与本次联系许可
        </el-checkbox>
      </section>
      <PricingForm v-else-if="editing && form" ref="editor" v-model="form" :detail="detail" />
      <p v-else-if="!detail.canPrice">
        核价需要商品、SKU 与成本查询权限。
      </p>
      <p v-else-if="!quote && detail.inquiry && !detail.reason">
        需要报价新增权限才可生成报价单。
      </p>
      <p v-if="canCompose && !editing && !mail">
        生成 PDF 并起草邮件。已授权模型仅接收产品名称和语言，用于补充规格核对问题。发送前仍需审核。
      </p>
    </div>
    <el-skeleton v-else :rows="6" animated />
    <template #footer>
      <div class="actions">
        <el-button :disabled="busy" @click="close">
          关闭
        </el-button>
        <template v-if="detail && !busy">
          <template v-if="editing">
            <el-button v-if="quote" @click="reset">
              取消修改
            </el-button>
            <el-button type="primary" :disabled="!editor?.ready" @click="save">
              {{
                quote ? '更新报价草稿' : '生成报价单'
              }}
            </el-button>
          </template>
          <template v-else-if="mail">
            <el-button @click="discard">
              返回报价
            </el-button>
            <el-button
              v-if="has('mail:message:send') && has('order:quote:send')"
              type="primary"
              :disabled="!checked || !mail.subject.trim() || !mail.body.trim()"
              @click="send"
            >
              审核发送报价
            </el-button>
          </template>
          <template v-else-if="quote">
            <el-button v-if="canEdit" @click="editing = true">
              重新核价
            </el-button>
            <el-button
              v-if="low && workflow && canEdit"
              type="primary"
              @click="flow?.openSubmitApproval(workflow)"
            >
              提交审批
            </el-button>
            <el-button v-if="canCompose" type="primary" @click="compose">
              生成 PDF 和报价邮件
            </el-button>
          </template>
        </template>
      </div>
    </template>
  </el-drawer>
  <InquiryDetailDrawer ref="inquiry" />
  <QuoteDetailPreviewDialog ref="preview" />
  <QuoteWorkflowDialogs ref="flow" :users="users" @done="reload" />
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref, computed, onMounted, watch } from 'vue'

import { fields } from '@/api/growth/follow'
import { pricing, makeForm, type Form, type PricingDetail, type PriceMail } from '@/api/growth/pricing'
import {
  getQuoteDetailApi,
  canConvertQuoteToOrder,
  canRegisterBuyerConfirmation,
  canSendQuote,
  getQuoteStatusMeta,
  type OrderQuoteVO,
} from '@/api/order/quote'
import { getUserPage, type UserVO } from '@/api/system/user'
import { useAuthStore } from '@/stores/auth'
import InquiryDetailDrawer from '@/views/crm/inquiry/components/InquiryDetailDrawer.vue'
import QuoteDetailPreviewDialog from '@/views/order/quote/components/QuoteDetailPreviewDialog.vue'
import QuoteWorkflowDialogs from '@/views/order/quote/components/QuoteWorkflowDialogs.vue'

import PricingForm from './PricingForm.vue'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const auth = useAuthStore()
const has = (p: string) => auth.hasPermission(p)
const canIntake = has('crm:inquiry:create') && has('crm:opportunity:create')
const detail = ref<PricingDetail>(),
  form = ref<Form>(),
  mail = ref<PriceMail>(),
  workflow = ref<OrderQuoteVO>(),
  users = ref<UserVO[]>([])
const busy = ref(false),
  editing = ref(false),
  checked = ref(false)
const preview = ref<InstanceType<typeof QuoteDetailPreviewDialog>>(),
  inquiry = ref<InstanceType<typeof InquiryDetailDrawer>>(),
  flow = ref<InstanceType<typeof QuoteWorkflowDialogs>>(),
  editor = ref<InstanceType<typeof PricingForm>>()
const quote = computed(() => detail.value?.quote)
const canEdit = computed(
  () =>
    detail.value?.inquiry &&
    !detail.value.reason &&
    detail.value.canPrice &&
    (quote.value
      ? quote.value.status === 0 &&
        quote.value.version === 1 &&
        !quote.value.queued &&
        has('order:quote:update')
      : has('order:quote:create')),
)
const low = computed(
  () =>
    quote.value?.status === 0 &&
    detail.value?.snapshot &&
    detail.value.snapshot.totals.margin < detail.value.threshold,
)
const canCompose = computed(
  () =>
    quote.value &&
    canSendQuote(quote.value.status) &&
    !quote.value.queued &&
    !low.value &&
    !detail.value?.reason &&
    detail.value?.snapshot?.input.replyId === detail.value?.replyId &&
    has('order:quote:update'),
)
watch(
  mail,
  () => {
    checked.value = false
  },
  { deep: true },
)
async function act(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await fn()
  } catch {
    if (!detail.value) emit('close')
  } finally {
    busy.value = false
  }
}
function reset() {
  form.value = makeForm(detail.value!)
  editing.value = !quote.value && !!canEdit.value
  mail.value = undefined
}
async function apply(d: PricingDetail) {
  detail.value = d
  workflow.value = undefined
  reset()
  if (d.quote) workflow.value = await getQuoteDetailApi(d.quote.id)
}
function reload() {
  emit('changed')
  return act(async () => apply(await pricing.view(props.id)))
}
onMounted(() => act(async () => apply(await pricing.view(props.id))))
function save() {
  return act(async () => {
    const d = await pricing.draft(detail.value!, form.value!)
    emit('changed')
    await apply(d)
    ElMessage.success('报价草稿已保存')
  })
}
function convert() {
  return act(async () => {
    const d = await pricing.intake(detail.value!)
    emit('changed')
    await apply(d)
  })
}
function compose() {
  return act(async () => {
    const value = await pricing.mail(detail.value!)
    quote.value!.revision = value.revision
    quote.value!.pdf = true
    mail.value = value
  })
}
function send() {
  return act(async () => {
    await ElMessageBox.confirm(
      '确认将 ' + quote.value!.no + ' 与报价附件发送至 ' + detail.value!.recipient + '？',
      '确认发送报价',
      { confirmButtonText: '确认入队' },
    )
    await pricing.send(props.id, mail.value!)
    ElMessage.success('报价已排队')
    emit('changed')
    emit('close')
  })
}
async function order() {
  users.value = (
    await getUserPage({ pageNo: 1, pageSize: 100, status: true }).catch(() => ({ list: [] }))
  ).list
  flow.value?.openConvert(workflow.value!)
}
async function discard() {
  try {
    await ElMessageBox.confirm('返回后将放弃本次邮件内容，报价单仍保留。', '返回报价')
    mail.value = undefined
  } catch {
    return
  }
}
async function close() {
  if (busy.value) return
  if (
    mail.value ||
    (editing.value && detail.value && JSON.stringify(form.value) !== JSON.stringify(makeForm(detail.value)))
  ) {
    try {
      await ElMessageBox.confirm('关闭后将放弃本次未保存的修改。', '关闭智能报价')
    } catch {
      return
    }
  }
  emit('close')
}
</script>
<style scoped>
:global(body:has(.pricing-drawer) .ai-assistant-root .ai-orb){visibility:hidden}
.content {
  line-height: 1.6;
  color: var(--n1-text-1);
  font-size: 14px;
}
.content > section,
.content > .el-alert {
  margin-bottom: 20px;
}
.line,
.actions,
.facts {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.line .el-button,
.actions .el-button {
  margin: 0;
}
.rfq,
.quote {
  border: 1px solid var(--n1-border);
  padding: 15px 18px;
  border-radius: 10px;
}
.rfq {
  background: var(--el-fill-color-lighter);
}
.rfq .line,
.quote .line {
  justify-content: space-between;
}
.facts {
  margin: 9px 0;
  font-size: 13px;
}
.facts span {
  margin-right: 9px;
}
details,
.figures,
p {
  font-size: 13px;
  color: var(--n1-text-2);
}
.figures {
  margin: 8px 0;
}
summary {
  cursor: pointer;
}
details p {
  white-space: pre-wrap;
}
.actions {
  justify-content: flex-end;
}
.mail .el-input,
.mail .el-textarea {
  margin-bottom: 12px;
}
</style>
