<!--
  作者: Void
  创建: 2026-12-18

  描述: 从采购证据生成可编辑的中英文开发信，人工复核后交付邮件中心
-->
<template>
  <el-dialog
    model-value
    title="采购开发信"
    width="min(920px, 95vw)"
    top="5vh"
    append-to-body
    :close-on-click-modal="false"
    :before-close="beforeClose"
    @closed="emit('close')"
  >
    <div v-loading="busy" class="letter-content">
      <el-empty v-if="!view" :description="busy ? '正在核对采购联系人' : '暂时无法读取资料，请关闭后重试'" />
      <template v-else>
        <aside>
          <strong>{{ view.company }}</strong>
          <p>{{ person.name }} · {{ view.role }}<br>{{ view.recipient }}</p>
          <el-tag type="success" size="small">
            邮箱有效 · {{ person.verifiedOn }}
          </el-tag>
          <h4>{{ draft ? '起草时的证据' : '可用证据' }}</h4>
          <div v-for="(fact, index) in facts" :key="index" class="fact">
            <b>{{ roles[fact.role] }}</b> {{ fact.published }}
            <span v-if="fact.matched != null"> · 匹配 {{ fact.matched }} 票</span>
            <p>{{ fact.summary || '暂无产品摘要' }}</p>
          </div>
          <p v-if="!facts.length">
            暂无采购记录，将从企业和岗位切入。
          </p>
          <small>进口票数不等于订单。中标或官网线索不能证明对方有采购需求。</small>
        </aside>
        <main>
          <template v-if="!locked">
            <div class="row">
              <strong>产品与卖点</strong><el-radio-group v-model="language" size="small">
                <el-radio-button value="en">
                  英文
                </el-radio-button><el-radio-button value="zh">
                  中文
                </el-radio-button>
              </el-radio-group>
            </div>
            <el-input
              v-model="offer"
              type="textarea"
              :rows="2"
              maxlength="400"
              aria-label="产品与卖点"
              placeholder="填写真实产品和可提供的服务，例如可按图提供空气过滤器样品"
            />
            <div class="row">
              <small>{{
                view.model
                  ? '将向 ' + view.model + ' 提供企业、岗位、证据摘要及卖点。请勿填写隐私信息。'
                  : '无可用模型或生成权限，将用本地模板。请用目标语言填写卖点。'
              }}</small>
              <el-button plain type="primary" :disabled="!offer.trim() || busy" @click="generate">
                {{ draft ? '重新生成' : '生成开发信' }}
              </el-button>
            </div>
          </template>
          <small v-if="changedBrief && !view.delivery">写作要求已修改，重新生成后才会应用到邮件。</small>
          <div v-if="view.delivery" class="row">
            <el-tag :type="getDeliveryStatusMeta(view.delivery.status).tagType">
              {{ getDeliveryStatusMeta(view.delivery.status).label }}
            </el-tag>
            <el-button
              v-if="view.delivery.threadId"
              type="primary"
              link
              @click="openThread(view.delivery.threadId)"
            >
              查看邮件会话 ↗
            </el-button>
            <el-button link @click="load">
              刷新状态
            </el-button>
          </div>
          <small v-if="locked && view.delivery">{{ deliveryNote }}</small>
          <template v-if="draft">
            <div class="row">
              <strong>邮件内容</strong><el-tag :type="draft.source === 'model' ? 'primary' : 'warning'" size="small">
                {{
                  draft.source === 'model'
                    ? view.delivery
                      ? 'AI 起草'
                      : 'AI 草稿'
                    : '本地模板 · 请核对语言和内容'
                }}
              </el-tag>
            </div>
            <el-input
              v-model="draft.subject"
              :readonly="!!view.delivery"
              maxlength="180"
              aria-label="邮件主题"
              placeholder="邮件主题"
            />
            <el-input
              v-model="draft.body"
              :readonly="!!view.delivery"
              type="textarea"
              :rows="9"
              maxlength="4000"
              aria-label="邮件正文"
              placeholder="正文与签名"
            />
            <template v-if="!view.delivery">
              <template v-if="view.canSend && view.senders.length">
                <div class="row">
                  <el-select v-model="sender" aria-label="品牌发信身份" placeholder="品牌发信身份">
                    <el-option
                      v-for="s in view.senders"
                      :key="s.id"
                      :value="s.id"
                      :label="s.displayName + ' · ' + s.fromEmail"
                    />
                  </el-select>
                  <span>跟进</span><el-input-number
                    v-model="days"
                    :min="1"
                    :max="30"
                    size="small"
                    :precision="0"
                    aria-label="跟进天数"
                  /><span>天后</span>
                </div>
                <el-input
                  v-model="basis"
                  maxlength="180"
                  aria-label="联系依据"
                  placeholder="联系依据（内部留档），例如展会现场同意接收产品资料"
                />
                <el-checkbox v-model="confirmed">
                  已核对收件人、事实、签名及联系许可
                </el-checkbox>
              </template>
              <small v-else>{{
                view.canSend
                  ? '本站没有已验证且可用的发信身份，可先保存草稿。'
                  : '发送需要客户编辑、邮件查询和发信权限。可先保存草稿。'
              }}</small>
            </template>
          </template>
          <el-empty v-else :image-size="65" description="生成后可编辑主题、正文和签名，草稿不会自动发送" />
        </main>
      </template>
    </div>
    <template #footer>
      <el-button :disabled="busy" @click="close">
        关闭
      </el-button>
      <template v-if="draft && view && !view.delivery">
        <el-button :disabled="!valid || busy" @click="save">
          保存草稿
        </el-button>
        <el-button
          v-if="view.canSend"
          type="primary"
          :disabled="
            busy || changedBrief || !valid || !confirmed || !sender || !days || basis.trim().length < 3
          "
          @click="send"
        >
          审核并发送
        </el-button>
      </template>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'

import { letterApi, type LetterView, type Draft } from '@/api/growth/letter'
import { roles, type BuyerCandidate } from '@/api/growth/prospect'
import { getDeliveryStatusMeta } from '@/api/mail/thread'

const props = defineProps<{ companyId: string; person: BuyerCandidate }>()
const emit = defineEmits<{ close: [] }>()
const api = letterApi(props.companyId, props.person.id)
const router = useRouter()
const view = ref<LetterView>()
const draft = ref<Draft>()
const busy = ref(false)
const sender = ref('')
const days = ref(3)
const confirmed = ref(false)
const basis = ref('')
const language = ref<'en' | 'zh'>('en')
const offer = ref('')
const saved = ref('')
const facts = computed(() => draft.value?.facts ?? view.value?.facts ?? [])
const locked = computed(() => !!view.value?.delivery && view.value.delivery.status !== 6)
const changedBrief = computed(
  () =>
    !!draft.value && (draft.value.offer !== offer.value.trim() || draft.value.language !== language.value),
)
const deliveryNote = computed(() => {
  const delivery = view.value?.delivery
  if (!delivery) return ''
  switch (delivery.status) {
    case 2:
      return '已确认发出，跟进待办已加入销售工作台。'
    case 3:
      return '邮件已退回，请核对邮箱及抑制状态。'
    case 4:
      return '投递失败，请在邮件会话中核对重试或撤销状态。'
    case 5:
      return '投递结果待确认，请在邮件中心核查，避免重复发送。'
    default:
      return '确认发出后将于 ' + delivery.followDays + ' 天后提醒查看回复。'
  }
})
const valid = computed(() => !!draft.value?.subject.trim() && !!draft.value.body.trim())
const dirty = computed(
  () => !!draft.value && !view.value?.delivery && saved.value !== JSON.stringify(draft.value),
)
watch(
  [draft, sender, basis, days, language, offer],
  () => {
    confirmed.value = false
  },
  { deep: true },
)
function apply(value: Draft) {
  draft.value = { ...value }
  saved.value = JSON.stringify(value)
}
async function run(task: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  try {
    await task()
  } catch {
    /* 取消确认或由请求层提示失败 */
  } finally {
    busy.value = false
  }
}
function load() {
  return run(async () => {
    const data = await api.view()
    view.value = data
    sender.value = data.senders[0]?.id ?? ''
    offer.value = data.draft?.offer || data.facts.find((f) => f.product)?.product || ''
    language.value = data.draft?.language ?? 'en'
    if (data.draft) apply(data.draft)
  })
}
onMounted(load)
function generate() {
  return run(async () => {
    if (draft.value) await ElMessageBox.confirm('将替换当前草稿，是否继续？', '重新生成')
    const value = await api.generate({
      offer: offer.value.trim(),
      language: language.value,
      revision: draft.value?.revision ?? 0,
    })
    apply(value)
    if (view.value) view.value.delivery = null
    ElMessage.success('已生成并保存草稿')
  })
}
function edit() {
  const d = draft.value!
  return { revision: d.revision, subject: d.subject, body: d.body }
}
function save() {
  return run(async () => {
    apply(await api.save(edit()))
    ElMessage.success('已保存草稿')
  })
}
function send() {
  return run(async () => {
    const from = view.value!.senders.find((s) => s.id === sender.value)
    if (!from || !confirmed.value) return
    const q = {
      ...edit(),
      senderIdentityId: from.id,
      confirmed: true,
      basis: basis.value,
      followDays: days.value,
    }
    await ElMessageBox.confirm(
      '从 ' +
        from.fromEmail +
        ' 向 ' +
        view.value!.recipient +
        ' 发送「' +
        q.subject +
        '」？邮件服务器接受后将在 ' +
        days.value +
        ' 天后提醒跟进。',
      '确认发送开发信',
      { confirmButtonText: '确认加入发信队列', cancelButtonText: '返回修改' },
    )
    view.value!.delivery = await api.send(q)
    ElMessage.success('已加入邮件队列')
  })
}
async function close() {
  if (busy.value) return
  if (dirty.value)
    try {
      await ElMessageBox.confirm('仍有未保存的修改，确定关闭？', '关闭开发信')
    } catch {
      return
    }
  emit('close')
}
function beforeClose() {
  void close()
}
function openThread(threadId: string) {
  emit('close')
  void router.push({ name: 'MailThread', query: { threadId } })
}
</script>
<style scoped>
.letter-content {
  display: grid;
  grid-template-columns: minmax(0, 31%) minmax(0, 1fr);
  gap: 22px;
  min-height: 180px;
  max-height: 70vh;
  overflow: auto;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
aside {
  background: var(--el-fill-color-lighter);
  border-radius: 10px;
  padding: 18px;
  align-self: start;
}
h4 {
  margin: 22px 0 10px;
}
p {
  margin: 6px 0 12px;
}
main {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.row span,
.row .el-input-number {
  flex-shrink: 0;
}
.fact {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 10px;
}
.fact b {
  color: var(--el-color-primary);
}
small {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
@media (max-width: 720px) {
  .letter-content {
    grid-template-columns: 1fr;
  }
  .row {
    flex-wrap: wrap;
  }
}
</style>
