<!--
  作者: Void
  创建: 2026-12-18

  描述: 销售跟进队列、询价摘录、人工意向校准与原会话二次开发
-->
<template>
  <section>
    <div class="bar">
      <strong>我的跟单</strong><span>已发送首封的会话 · {{ total }} 条</span>
      <el-select
        v-model="intent"
        clearable
        placeholder="全部意向"
        style="width: 165px"
        @change="filter"
      >
        <el-option label="已到跟进日" value="due" /><el-option label="尚未回复" value="waiting" />
        <el-option v-for="(label, key) in intents" :key="key" :label="label" :value="key" />
      </el-select>
      <el-button @click="load">
        刷新跟单
      </el-button>
    </div>
    <N1Table
      v-if="loading || rows.length"
      persist-key="GrowthProspect:follow"
      :data="rows"
      :columns="columns"
      :loading="loading"
    >
      <template #company="{ row }">
        <el-button link type="primary" @click="open(row)">
          {{ row.company }}
        </el-button>
      </template>
      <template #intent="{ row }">
        <el-tag :type="tone(row.intent)">
          {{ labelOf(row.intent) }}
        </el-tag>
      </template>
      <template #time="{ row }">
        {{ date(row.receivedAt || row.sentAt) }}
      </template>
      <template #next="{ row }">
        {{ nextStep(row) }}
      </template>
      <template #action="{ row }">
        <el-button type="primary" plain size="small" @click="open(row)">
          查看跟单
        </el-button>
      </template>
    </N1Table>
    <el-empty
      v-else
      :description="intent ? '没有匹配的会话' : '暂无跟单。首封开发信确认发出后会出现在这里。'"
    />
    <el-pagination
      v-if="total > 12"
      v-model:current-page="page"
      layout="total,prev,pager,next"
      :total="total"
      :page-size="12"
      @current-change="load"
    />
    <el-drawer
      v-model="visible"
      :title="current?.company + ' · 智能跟单'"
      size="min(680px,96vw)"
      destroy-on-close
      :before-close="close"
    >
      <div v-if="detail" v-loading="busy" class="content">
        <div class="head">
          <div>
            <b>{{ detail.subject }}</b>
            <p>{{ detail.recipient }}</p>
          </div>
          <el-button type="primary" link @click="customer">
            客户档案 ↗
          </el-button>
          <el-button type="primary" link @click="thread">
            原始会话 ↗
          </el-button>
        </div>
        <template v-if="detail.analysis">
          <div class="line">
            <el-tag :type="tone(detail.analysis.intent)">
              {{ intents[detail.analysis.intent] }}
            </el-tag>
            <span>{{ origins[detail.analysis.source] }} · {{ date(current?.receivedAt) }}</span>
            <template
              v-if="
                canReview && (detail.analysis.intent !== 'unsubscribe' || detail.analysis.source === 'model')
              "
            >
              <el-select v-model="chosen" size="small" aria-label="校准意向" style="width: 120px">
                <el-option v-for="(label, key) in intents" :key="key" :label="label" :value="key" />
              </el-select>
              <el-button
                link
                type="primary"
                :disabled="chosen === detail.analysis.intent && detail.analysis.source !== 'model'"
                @click="review"
              >
                修正意向
              </el-button>
            </template>
          </div>
          <blockquote>{{ detail.text || '正文为空，请查看原始邮件或附件。' }}</blockquote>
          <h3>询价需求</h3>
          <div class="facts">
            <div v-for="(label, key) in fields" :key="key">
              <span>{{ label }}</span><b>{{ detail.analysis.needs[key] || '未提及' }}</b>
            </div>
          </div>
          <p>仅提取正文可核对的内容。报价前请检查单位、规格和附件。</p>
        </template>
        <div v-else class="muted">
          尚未收到客户业务回复 · 计划跟进 {{ date(current?.dueAt) }}
        </div>
        <div class="advice">
          <strong>下一步建议</strong>
          <div>
            {{ detail.analysis?.advice || '可在跟进日简短确认客户是否仍有采购计划，避免重复首封介绍。' }}
          </div>
        </div>
        <div class="line">
          <h3>二次开发信</h3>
          <el-tag
            v-if="detail.secondStatus != null"
            :type="getDeliveryStatusMeta(detail.secondStatus).tagType"
          >
            {{ getDeliveryStatusMeta(detail.secondStatus).label }}
          </el-tag>
          <el-button
            v-if="!detail.reason && canWrite"
            type="primary"
            plain
            :disabled="busy"
            @click="generate"
          >
            {{ detail.draft ? '重新生成' : '生成二次开发信' }}
          </el-button>
        </div>
        <p v-if="detail.reason">
          {{ detail.reason }}
        </p>
        <p v-else-if="!canWrite">
          需要采购联系人和开发信权限。
        </p>
        <p v-else>
          使用原发信身份和原会话。生成时会向已授权模型提供产品、意向和需求摘录，不会自动发送。
        </p>
        <template v-if="detail.draft && !detail.reason && canWrite">
          <el-tag size="small" :type="detail.draft.source === 'model' ? 'primary' : 'warning'">
            {{ detail.draft.source === 'model' ? 'AI 草稿' : '本地模板 · 请核对语言及签名' }}
          </el-tag>
          <el-input v-model="detail.draft.subject" aria-label="二次信主题" maxlength="180" />
          <el-input
            v-model="detail.draft.body"
            aria-label="二次信正文"
            type="textarea"
            :rows="7"
            maxlength="4000"
          />
          <template v-if="canSend">
            <div class="line">
              <span>发件人 {{ detail.from }}</span><span>发出后
                <el-input-number
                  v-model="days"
                  :min="1"
                  :max="30"
                  :precision="0"
                  size="small"
                /> 天跟进</span>
            </div>
            <el-input
              v-model="basis"
              placeholder="本次联系依据，仅内部留档"
              aria-label="本次联系依据"
              maxlength="180"
            />
            <el-checkbox v-model="confirmed">
              已核对最新回复、联系人、事实、签名及联系许可
            </el-checkbox>
          </template>
        </template>
      </div>
      <template #footer>
        <div class="footer">
          <el-button :disabled="busy" @click="close">
            关闭
          </el-button>
          <template v-if="canWrite && detail?.draft && !detail.reason">
            <el-button :disabled="busy || !valid" @click="save">
              保存二次信
            </el-button>
            <el-button
              v-if="canSend"
              type="primary"
              :disabled="busy || !confirmed || !days || !valid || basis.trim().length < 3"
              @click="send"
            >
              审核二次信
            </el-button>
          </template>
        </div>
      </template>
    </el-drawer>
  </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'

import { follow, fields, intents, type FollowDetail, type FollowRow, type Intent } from '@/api/growth/follow'
import { getDeliveryStatusMeta } from '@/api/mail/thread'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ siteId: string }>()
const auth = useAuthStore()
const router = useRouter()
const canReview = auth.hasPermission('crm:account:update')
const canWrite = auth.hasPermission('growth:prospect:letter') && auth.hasPermission('growth:prospect:hunter')
const canSend = canReview && auth.hasPermission('mail:message:send')
const columns: N1TableColumn[] = [
  { field: 'company', title: '企业', slot: 'company', minWidth: 155 },
  { field: 'recipient', title: '收件人', minWidth: 184 },
  { field: 'subject', title: '首封主题', minWidth: 200 },
  { field: 'intent', title: '客户意向', slot: 'intent', width: 112 },
  { field: 'receivedAt', title: '最近收信 / 首发', slot: 'time', width: 172 },
  { field: 'next', title: '跟进状态', slot: 'next', minWidth: 162 },
  { field: 'action', title: '操作', slot: 'action', width: 116, fixed: 'right' },
]
const origins = { model: '模型研判', manual: '人工复核', local: '本地识别', history: '历史邮件 · 本地识别' }
const rows = ref<FollowRow[]>([])
const current = ref<FollowRow>()
const detail = ref<FollowDetail>()
const chosen = ref<Intent>()
const intent = ref('')
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const visible = ref(false)
const busy = ref(false)
const basis = ref('')
const confirmed = ref(false)
const days = ref(3)
const saved = ref('')
const valid = computed(() => detail.value?.draft?.subject.trim() && detail.value.draft.body.trim())
const dirty = computed(() => !!detail.value?.draft && saved.value !== JSON.stringify(detail.value.draft))
watch(
  [detail, days, basis],
  () => {
    confirmed.value = false
  },
  { deep: true },
)
const date = (t?: number | null) =>
  t ? new Date(t).toLocaleString('zh-CN', { hour12: false }).replace(/:[0-9]{2}$/, '') : '—'
const labelOf = (value: Intent | null) => (value ? intents[value] : '尚未回复')
function tone(value: Intent | null) {
  if (value === 'rfq' || value === 'sample') return 'success'
  if (value === 'unsubscribe' || value === 'declined') return 'danger'
  return value === 'interest' ? 'primary' : 'info'
}
function nextStep(row: FollowRow) {
  if (row.intent === 'declined' || row.intent === 'unsubscribe' || row.intent === 'later') return '已暂停'
  if (row.secondStatus === 2 && row.receivedAt && row.secondAt && row.receivedAt >= row.secondAt)
    return '二次信后有新回复'
  if (row.secondStatus != null) return '二次信 · ' + getDeliveryStatusMeta(row.secondStatus).label
  if (row.intent) return row.intent === 'rfq' ? '优先核对询价' : '查看回复'
  return row.dueAt <= Date.now() ? '已到跟进日' : date(row.dueAt)
}
let version = 0
async function load() {
  const v = ++version
  loading.value = true
  try {
    const result = await follow.list(props.siteId, page.value, intent.value || undefined)
    if (v === version) {
      rows.value = result.list
      total.value = result.total
    }
  } finally {
    if (v === version) loading.value = false
  }
}
onMounted(load)
function filter() {
  page.value = 1
  void load()
}
function apply(value: FollowDetail) {
  detail.value = value
  chosen.value = value.analysis?.intent
  saved.value = JSON.stringify(value.draft)
  confirmed.value = false
}
async function act(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await fn()
  } catch {
    /* 用户取消或统一请求层已显示错误 */
  } finally {
    busy.value = false
  }
}
function open(row: FollowRow) {
  return act(async () => {
    const value = await follow.view(row.id)
    current.value = row
    apply(value)
    days.value = 3
    basis.value = ''
    visible.value = true
  })
}
async function close() {
  if (busy.value) return
  if (dirty.value)
    try {
      await ElMessageBox.confirm('放弃本次未保存的修改？', '关闭跟单')
    } catch {
      return
    }
  visible.value = false
}
async function customer() {
  await close()
  if (!visible.value && detail.value)
    await router.push({ name: 'CrmAccount', query: { accountId: detail.value.accountId } })
}
async function thread() {
  await close()
  if (!visible.value && detail.value)
    await router.push({ name: 'MailThread', query: { threadId: detail.value.threadId } })
}
function review() {
  return act(async () => {
    const value = chosen.value!
    await ElMessageBox.confirm(
      (value === 'unsubscribe' ? '将把邮箱加入全局退订名单。' : '') +
        '将标记为「' +
        intents[value] +
        '」并作废当前二次信草稿，确认继续？',
      '修正意向',
    )
    apply(await follow.review(detail.value!, value))
    await load()
  })
}
function generate() {
  return act(async () => {
    if (detail.value?.draft) await ElMessageBox.confirm('重新生成会替换现有草稿，继续吗？', '重新生成')
    apply(await follow.generate(detail.value!))
  })
}
function save() {
  return act(async () => {
    apply(await follow.save(detail.value!))
    ElMessage.success('二次信已保存')
  })
}
function send() {
  return act(async () => {
    const d = detail.value!
    await ElMessageBox.confirm(
      '从 ' + d.from + ' 向 ' + d.recipient + ' 发送「' + d.draft!.subject + '」？',
      '确认发送二次信',
      { confirmButtonText: '确认加入队列', cancelButtonText: '返回编辑' },
    )
    apply(await follow.save(d, { basis: basis.value, followDays: days.value }))
    ElMessage.success('二次信已排队')
    await load()
  })
}
</script>
<style scoped>
.bar,
.line,
.head,
.footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.bar {
  margin-bottom: 18px;
}
.bar span {
  margin-right: auto;
}
.line,
.head {
  justify-content: space-between;
}
.content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
h3,
p,
blockquote {
  margin: 0;
}
h3 {
  font-size: 15px;
}
.head {
  border-bottom: 1px solid var(--n1-border);
  padding-bottom: 14px;
}
span,
p {
  font-size: 13px;
  color: var(--n1-text-2);
}
blockquote,
.muted,
.advice {
  border-radius: 8px;
  padding: 14px 16px;
  background: var(--el-fill-color-lighter);
}
blockquote {
  white-space: pre-wrap;
  max-height: 165px;
  overflow: auto;
  border-left: 3px solid var(--n1-border);
}
.advice {
  background: var(--n1-color-primary-bg-light);
}
.advice strong {
  color: var(--n1-color-primary);
}
.facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.facts div {
  display: flex;
  gap: 10px;
}
.facts span {
  min-width: 56px;
}
.footer {
  padding-right: 54px;
  justify-content: flex-end;
}
@media (max-width: 560px) {
  .facts {
    grid-template-columns: 1fr;
  }
}
</style>
