<!--
  作者: Void
  创建: 2026-12-17

  描述: 采购岗位检索、邮箱核验、客户档案关联与结果跟踪
-->
<template>
  <section v-if="canSearch || canAccept" class="contact-box">
    <div class="line">
      <strong>采购联系人与客户档案</strong>
      <el-tag v-if="joined" size="small" type="success">
        已加入 CRM
      </el-tag>
    </div>
    <p v-if="disabled || company.status === 'ignored'">
      请先恢复潜客并保存审核。
    </p>
    <template v-else>
      <p>核对企业官网后再查询。可单独加入企业，验证有效的联系人可一并加入。</p>
      <div class="line">
        <el-input
          v-model="domain"
          :disabled="busy || waiting"
          maxlength="140"
          placeholder="企业邮箱域名，如 company.de"
          aria-label="企业邮箱域名"
        />
        <el-button
          v-if="canSearch"
          :disabled="!state?.enabled || !domain.trim() || waiting || busy"
          type="primary"
          plain
          @click="ask()"
        >
          查找采购负责人
        </el-button>
      </div>
      <template v-if="canSearch">
        <p v-if="state && !state.enabled">
          Hunter 未启用，请在 API 和 Worker 配置 HUNTER_API_KEY 及每日点数上限。
        </p>
        <p v-else-if="state">
          Hunter · 查找最多 1 点 / 10 人，验证 0.5 点 / 人，每日共享上限 {{ state.daily }} 点。
        </p>
        <div v-if="state?.latest || loadError" class="line feedback" role="status">
          <span>{{ feedback }}</span>
          <el-button link type="primary" :disabled="busy" @click="refresh()">
            刷新
          </el-button>
        </div>
        <div v-if="state?.people.length">
          <p v-if="!sameDomain">
            当前候选来自 {{ state.domain }}，请恢复该域名后再操作。
          </p>
          <div v-for="c in state.people" :key="c.id" class="person">
            <div class="line">
              <b>{{ c.name }} · {{ c.title }}</b>
              <el-tag v-if="c.joined && c.eligible" type="success" size="small">
                已关联
              </el-tag>
              <el-tag v-else-if="c.blocked" type="danger" size="small">
                已抑制
              </el-tag>
              <el-tag
                v-else
                :type="c.eligible ? 'success' : c.status === 'invalid' ? 'danger' : 'info'"
                size="small"
              >
                {{ c.status === 'valid' && !c.eligible ? '需重新验证' : verificationLabels[c.status] }}
              </el-tag>
            </div>
            <div class="email">
              {{ c.email }}
            </div>
            <p>
              {{ c.decisionMaker ? '可能有决策权 · ' : '' }}{{ origin(c.provenance)
              }}{{ c.confidence != null ? ' · 置信度 ' + c.confidence + '%' : '' }}
              {{ c.source ? ' · ' + c.source : '' }}{{ c.lastSeen ? ' · 最近发现 ' + c.lastSeen : '' }}
            </p>
            <div class="line">
              <span>{{ c.verifiedOn ? '核验日期 ' + c.verifiedOn : '未取得核验日期' }}</span>
              <el-button
                v-if="!c.blocked && !c.eligible"
                type="primary"
                link
                :disabled="!state.enabled || !sameDomain || waiting || busy"
                @click="ask(c)"
              >
                验证邮箱
              </el-button>
              <el-button
                v-if="c.joined && c.eligible && canWrite"
                type="primary"
                size="small"
                :disabled="busy || waiting || !sameDomain"
                @click="recipient = c"
              >
                写开发信
              </el-button>
              <el-button
                v-if="canAccept && !c.blocked && !c.joined && c.eligible"
                type="primary"
                size="small"
                :disabled="!sameDomain || waiting || busy"
                @click="accept(c)"
              >
                {{ joined ? '补充到 CRM' : '企业与联系人加入 CRM' }}
              </el-button>
            </div>
          </div>
        </div>
      </template>
      <div v-if="canAccept" class="line footer">
        <span>入库保留原负责人，不创建询盘，不发送邮件。</span>
        <el-button
          v-if="!joined"
          type="primary"
          :loading="saving"
          :disabled="busy || waiting"
          @click="accept()"
        >
          仅企业加入 CRM
        </el-button>
        <el-button
          v-else
          type="primary"
          link
          :disabled="busy"
          @click="viewAccount"
        >
          查看客户档案 ↗
        </el-button>
      </div>
      <p v-if="link">
        {{ link.accountNo }} · {{ link.contactId ? '已关联采购联系人' : '已关联企业' }}
      </p>
    </template>
    <LetterDialog v-if="recipient" :company-id="company.id" :person="recipient" @close="recipient = undefined" />
  </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'

import {
  prospectContacts,
  prospectRequestId,
  verificationLabels,
  type BuyerCandidate,
  type Company,
  type HunterState,
  type CrmLink,
} from '@/api/growth/prospect'
import { useAuthStore } from '@/stores/auth'

import LetterDialog from './LetterDialog.vue'

const props = defineProps<{ company: Company; disabled: boolean }>()
const emit = defineEmits<{ joined: [] }>()
const auth = useAuthStore()
const router = useRouter()
const recipient = ref<BuyerCandidate>()
const canWrite = auth.hasPermission('growth:prospect:letter') && auth.hasPermission('crm:account:query')
const canSearch = auth.hasPermission('growth:prospect:hunter')
const canAccept = ['growth:prospect:accept', 'crm:account:query', 'crm:account:update'].every((code) =>
  auth.hasPermission(code),
)
const domain = ref(/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(props.company.name) ? props.company.name : '')
const state = ref<HunterState>()
const link = ref<CrmLink>()
const saving = ref(false)
const requesting = ref(false)
const loadError = ref(false)
const busy = computed(() => saving.value || requesting.value)
const joined = computed(() => !!props.company.crmJoinedAt || !!link.value)
const sameDomain = computed(
  () =>
    state.value?.domain ===
    domain.value
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/$/, ''),
)
const waiting = computed(() => ['running', 'queued'].includes(state.value?.latest?.state ?? ''))
const feedback = computed(() => {
  if (loadError.value) return '未能读取最新状态，请刷新核对'
  const job = state.value?.latest
  if (!job) return ''
  if (waiting.value)
    return (
      (job.state === 'queued' ? '等待 Worker' : '正在请求 Hunter') + ' · 预留 ' + job.reserved / 10 + ' 点'
    )
  return job.message + (job.spent == null ? ' · 扣点待核对' : ' · 预计使用 ' + job.spent / 10 + ' 点')
})
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let version = 0
let retry: { key: string; id: string } | undefined
function origin(value: string) {
  if (value === 'inferred') return '推断邮箱'
  if (value === 'found') return '公开来源'
  if (value === 'previously_found') return '历史来源'
  return '来源待复核'
}
async function refresh(initial = false) {
  const n = ++version
  clearTimeout(timer)
  try {
    const current = await prospectContacts.list(props.company.id)
    if (disposed || version !== n) return
    state.value = current
    loadError.value = false
    if (initial && current.domain) domain.value = current.domain
    if (waiting.value && current.latest && Date.now() - current.latest.updated < 120000)
      timer = setTimeout(() => refresh(), 2500)
  } catch {
    if (!disposed && version === n) loadError.value = true
  }
}
async function ask(c?: BuyerCandidate) {
  if (busy.value || waiting.value || !state.value?.enabled) return
  requesting.value = true
  const target = domain.value.trim()
  try {
    await ElMessageBox.confirm(
      c
        ? '将此工作邮箱提交给 Hunter 核验，预计 0.5 点。验证结果不代表联系许可。'
        : '请确认 ' +
            target +
            ' 属于此企业，并具备查询采购岗位资料的依据。本次最多预留 1 点，成功后将替换当前候选。',
      '确认 Hunter 查询',
      { confirmButtonText: '确认查询', cancelButtonText: '取消' },
    )
    if (disposed) return
    const key = target + '|' + (c?.id ?? '')
    if (!retry || retry.key !== key) retry = { key, id: prospectRequestId() }
    await prospectContacts.request(props.company.id, {
      domain: target,
      candidateId: c?.id,
      confirmSpend: true,
      requestId: retry.id,
    })
    retry = undefined
    await refresh()
  } catch {
    /* 取消或由请求层提示错误，保留幂等键 */
  } finally {
    requesting.value = false
  }
}
async function accept(c?: BuyerCandidate) {
  if (busy.value || waiting.value) return
  saving.value = true
  try {
    link.value = await prospectContacts.accept(props.company.id, {
      domain: domain.value.trim() || undefined,
      candidateId: c?.id,
    })
    ElMessage.success(link.value.existing ? '已关联现有客户' : '已加入 CRM')
    emit('joined')
    if (canSearch) await refresh()
  } catch {
    /* 请求层已提示 */
  } finally {
    saving.value = false
  }
}
async function viewAccount() {
  if (busy.value) return
  saving.value = true
  try {
    const customer = link.value ?? (await prospectContacts.customer(props.company.id))
    await router.push({ name: 'CrmAccount', query: { accountId: customer.accountId } })
  } catch {
    /* 请求层已提示 */
  } finally {
    saving.value = false
  }
}
onMounted(() => {
  if (canSearch) void refresh(true)
})
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
})
</script>
<style scoped>
.contact-box {
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius);
  margin-top: 18px;
  padding: 16px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.line .el-input {
  min-width: 140px;
}
p,
.footer,
.person .line:last-child,
.feedback {
  font-size: 13px;
  color: var(--n1-text-2);
  line-height: 1.6;
}
p {
  margin: 9px 0;
}
.feedback {
  background: var(--n1-canvas);
  border-radius: var(--n1-radius-small);
  padding: 6px 10px;
  margin-top: 10px;
}
.person,
.footer {
  padding-top: 14px;
  margin-top: 14px;
  border-top: 1px solid var(--n1-divider);
}
.footer, .person .line:last-child {
  flex-direction: row-reverse;
  justify-content: flex-end;
  flex-wrap: wrap;
}
.email {
  margin-top: 7px;
  color: var(--n1-text-1);
}
@media (max-width: 570px) {
  .line {
    flex-wrap: wrap;
  }
}
</style>
