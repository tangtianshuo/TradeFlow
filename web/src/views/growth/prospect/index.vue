<!--
  作者: Void
  创建: 2026-12-17

  描述: AI 获客中心的企业池、审核队列、采集记录与来源配置
-->
<template>
  <main class="center">
    <header>
      <div>
        <h2>AI 获客中心</h2>
        <span>从采购公告、官网和美国海运记录发现企业</span>
      </div>
      <div class="tools">
        <el-button v-if="auth.hasPermission('growth:prospect:settings')" @click="showSettings = true">
          服务配置
        </el-button>
        <el-select v-model="siteId" placeholder="选择站点" style="width: 200px" @change="switchSite">
          <el-option v-for="s in options?.sites" :key="s.id" :label="s.name" :value="s.id" />
        </el-select>
        <el-button
          v-hasPermi="'growth:prospect:run'"
          :disabled="!siteId"
          type="primary"
          @click="open()"
        >
          ＋ 新建获客任务
        </el-button>
      </div>
    </header>
    <ServiceSettings v-if="showSettings && auth.hasPermission('growth:prospect:settings')" @changed="refreshOptions" @close="showSettings = false" />
    <el-empty
      v-if="!siteId"
      :description="options ? '暂无可用站点，请先创建站点或申请权限' : '正在读取站点…'"
    />
    <template v-else>
      <el-tabs v-model="tab" @tab-change="resetPage">
        <el-tab-pane label="潜客工作台" name="pool" />
        <el-tab-pane label="获客任务" name="runs" />
        <el-tab-pane v-if="canFollow" label="智能跟单" name="follow" />
        <el-tab-pane v-if="canPrice" label="智能报价" name="pricing" />
        <el-tab-pane v-if="auth.hasPermission('growth:prospect:metrics')" label="转化与成本" name="metrics" />
        <el-tab-pane label="数据源" name="sources" />
      </el-tabs>
      <section v-if="tab === 'pool'">
        <div v-if="task" class="scope">
          当前任务 · {{ sources[task.source] }} · {{ task.input.term }} · 第 {{ task.input.page }} 页
          <el-button link type="primary" @click="filterRun()">
            查看全部企业
          </el-button>
        </div>
        <div class="metrics">
          <button
            v-for="stat in stats"
            :key="stat.label"
            :class="{ active: status === stat.status }"
            @click="filterStatus(stat.status)"
          >
            <span>{{ stat.label }}</span><b>{{ stat.n }}</b>
          </button>
        </div>
        <div class="bar">
          <div class="tools">
            <el-input
              v-model="keyword"
              placeholder="搜索企业名称或域名"
              clearable
              style="width: 220px"
              @clear="resetPage"
              @keyup.enter="resetPage"
            />
            <el-select
              v-if="!task"
              v-model="source"
              clearable
              placeholder="全部来源"
              style="width: 200px"
              @change="resetPage"
            >
              <el-option v-for="(label, key) in sources" :key="key" :label="label" :value="key" />
            </el-select>
            <el-select
              v-model="role"
              clearable
              placeholder="全部角色"
              style="width: 134px"
              @change="resetPage"
            >
              <el-option v-for="(label, key) in roles" :key="key" :label="label" :value="key" />
            </el-select>
            <el-button type="primary" plain @click="resetPage">
              查询
            </el-button>
            <el-button @click="filterRun()">
              重置
            </el-button>
          </div>
          <span>企业筛选 · 不自动发信</span>
        </div>
        <N1Table
          v-if="pool.total || loading"
          persist-key="GrowthProspect:pool"
          :data="pool.list"
          :columns="columns"
          :loading="loading"
        >
          <template #name="{ row }">
            <button class="company" @click="inspect(row.id)">
              {{ row.name }}
            </button>
          </template>
          <template #role="{ row }">
            {{ roleOf(row.latest) }}
          </template>
          <template #signal="{ row }">
            {{ summary(row.latest) }}
          </template>
          <template #status="{ row }">
            <el-tag :type="tag(row.status)" size="small">
              {{ reviewName(row.status) }}
            </el-tag>
            <el-tag v-if="row.crmJoinedAt" size="small" type="success">
              CRM
            </el-tag>
          </template>
          <template #time="{ row }">
            {{ date(row.lastSeen) }}
          </template>
          <template #action="{ row }">
            <el-button type="primary" link @click="inspect(row.id)">
              查看证据
            </el-button>
          </template>
        </N1Table>
        <el-empty v-else :description="noFilter ? '从一次采购检索开始建立企业池' : '没有符合条件的企业'">
          <el-button
            v-if="noFilter"
            v-hasPermi="'growth:prospect:run'"
            type="primary"
            plain
            @click="open()"
          >
            新建免费 TED 检索
          </el-button>
          <el-button v-else @click="filterRun()">
            清空筛选
          </el-button>
        </el-empty>
      </section>
      <section v-else-if="tab === 'runs'">
        <div class="bar">
          <span>每次采集一页。长时间排队请检查 Worker 和对外任务开关。</span>
          <el-button @click="load()">
            刷新任务
          </el-button>
        </div>
        <N1Table persist-key="GrowthProspect:runs" :columns="runColumns" :data="runs.list" :loading="loading">
          <template #term="{ row }">
            {{ row.input.market }} · {{ row.input.term }}
          </template>
          <template #source="{ row }">
            {{ sourceName(row.source) }} · 第 {{ row.input.page }} 页
          </template>
          <template #state="{ row }">
            <el-tooltip
              v-if="row.error"
              :content="row.error"
            >
              <el-tag type="danger">
                失败 · 查看原因
              </el-tag>
            </el-tooltip>
            <el-tag v-else :type="row.state === 'done' ? 'success' : 'info'">
              {{ stateName(row) }}
            </el-tag>
          </template>
          <template #result="{ row }">
            {{
              row.state === 'done' ? [row.rows, row.found, row.added].join(' / ') : '—'
            }}
          </template>
          <template #cost="{ row }">
            {{ credits(row) }}
          </template>
          <template #time="{ row }">
            {{ date(row.createTime) }}
          </template>
          <template #action="{ row }">
            <el-button type="primary" link @click="selected = row">
              详情
            </el-button>
            <el-button
              v-if="row.state === 'done'"
              type="primary"
              link
              @click="filterRun(row)"
            >
              看企业
            </el-button>
          </template>
        </N1Table>
      </section>
      <FollowQueue v-else-if="tab==='follow'" :key="siteId" :site-id="siteId" />
      <PricingQueue v-else-if="tab==='pricing'" :key="siteId" :site-id="siteId" />
      <FollowReport v-else-if="tab==='metrics'" :key="siteId" :site-id="siteId" />
      <section v-else-if="options" class="providers">
        <article v-for="(label, key) in sources" :key="key">
          <el-tag :type="enabled(key) ? 'success' : 'info'">
            {{ enabled(key) ? '已启用' : '未启用' }}
          </el-tag>
          <h3>{{ label }}</h3>
          <p>{{ descriptions[key] }}</p>
          <span>{{
            key === 'ted' ? '免费 · 无需密钥' : key === 'importyeti' ? 'IMPORTYETI_API_KEY' : 'TAVILY_API_KEY'
          }}</span>
          <p v-if="key !== 'ted'">
            共享上限 {{ options[key].daily }} 点 / 日
          </p>
        </article>
        <div class="instructions">
          <strong>让 AI 员工协助复核</strong>
          <p>
            为员工授予「获客中心与采购证据查询」权限，在任务中要求它使用 lookup_prospects
            比较采购信号。示例：「查找 42514310
            的候选企业，区分采购方和中标方，按角色给出核实建议和来源链接。」
          </p>
          <p>启用状态仅表示已配置。服务端密钥和每日额度需要同时配置在 API 与 Worker 中。</p>
        </div>
      </section>
      <el-pagination
        v-if="(tab==='pool'||tab==='runs') && total"
        v-model:current-page="page"
        :page-size="size"
        layout="total,prev,pager,next"
        :total="total"
        @current-change="load()"
      />
    </template>
    <RunDialog
      v-if="creating && options"
      :options="options"
      :site-id="siteId"
      :initial="initial"
      @close="creating = false"
      @created="created"
    />
    <EvidenceDrawer
      v-if="detail"
      :detail="detail"
      @close="detail = undefined"
      @saved="saved"
      @joined="load()"
    />
    <el-dialog
      v-if="selected"
      :model-value="true"
      width="min(500px,95vw)"
      title="任务详情"
      @close="selected = undefined"
    >
      <h3>{{ sourceName(selected.source) }} · {{ stateName(selected) }}</h3>
      <p>{{ selected.product || '市场研究' }} · {{ selected.input.market }} · {{ selected.input.term }}</p>
      <p v-if="selected.input.start">
        {{ selected.input.start }} 至 {{ selected.input.end }} ·
        {{ selected.input.mainOnly ? '仅主分类' : '含附加分类' }}
      </p>
      <p>
        第 {{ selected.input.page }} 页，每页 {{ selected.input.limit }} 条，来源总量
        {{ selected.available ?? '未知' }}
      </p>
      <p>消耗 {{ credits(selected) }} · 预计 {{ selected.reserved / 10 }} 点</p>
      <p v-if="selected.state === 'done'">
        返回 {{ selected.rows }} 条，识别 {{ selected.found }} 家，新增 {{ selected.added }} 家，已有
        {{ selected.found - selected.added }} 家。
      </p>
      <el-alert v-if="selected.error" :title="selected.error" type="error" :closable="false" />
      <p v-if="selected.spent == null">
        实际扣点未确认，请先核对账单再发起新查询。
      </p>
      <template #footer>
        <el-button
          v-if="nextPage"
          v-hasPermi="'growth:prospect:run'"
          @click="open({ ...selected.input, page: selected.input.page + 1 })"
        >
          采集下一页
        </el-button>
        <el-button
          v-if="selected.state === 'done'"
          type="primary"
          @click="filterRun(selected)"
        >
          查看企业
        </el-button>
      </template>
    </el-dialog>
  </main>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'

import {
  prospects,
  sources,
  roles,
  reviews,
  type Detail,
  type Source,
  type Options,
  type Pool,
  type Run,
  type RunInput,
  type Review,
  type Evidence,
} from '@/api/growth/prospect'
import type { PageResult } from '@/api/http'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'

import EvidenceDrawer from './EvidenceDrawer.vue'
import FollowQueue from './FollowQueue.vue'
import FollowReport from './FollowReport.vue'
import PricingQueue from './PricingQueue.vue'
import RunDialog from './RunDialog.vue'
import ServiceSettings from './ServiceSettings.vue'

defineOptions({ name: 'GrowthProspect' })
const auth = useAuthStore()
const route = useRoute()
const canFollow = ['growth:prospect:follow','crm:account:query','mail:message:query'].every(p => auth.hasPermission(p))
const descriptions = {
  ted: '按采购分类与国家查找欧洲招标和授标公告。',
  tavily: '按本地语言检索产品、经销商与渠道网站。',
  importyeti: '按产品查美国进口商和历史提单匹配情况。',
}
const options = ref<Options>()
const showSettings = ref(false)
async function refreshOptions() {
  try {
    options.value = await prospects.options()
  } catch {
    // 请求层提示刷新错误，保留当前站点和筛选。
  }
}
const canPrice=canFollow && ['growth:prospect:quote','crm:inquiry:query','crm:opportunity:query','order:quote:query'].every(p=>auth.hasPermission(p))
const siteId = ref('')
const tab = ref('pool')
const keyword = ref('')
const status = ref<Review>()
const source = ref<Source>()
const role = ref<keyof typeof roles>()
const task = ref<Run>()
const selected = ref<Run>()
const detail = ref<Detail>()
const initial = ref<RunInput>()
const creating = ref(false)
const loading = ref(false)
const pool = ref<Pool>({ list: [], total: 0, counts: {} })
const runs = ref<PageResult<Run>>({ list: [], total: 0 })
const size = 15
const page = ref(1)
const total = computed(() => (tab.value === 'pool' ? pool.value.total : runs.value.total))
const noFilter = computed(() => !task.value && !role.value && !source.value && !keyword.value && !status.value)
const nextPage = computed(() => {
  const r = selected.value
  return (
    r &&
    r.state === 'done' &&
    r.source !== 'tavily' &&
    r.input.page < 100 &&
    (r.available == null ? r.rows === r.input.limit : r.input.page * r.input.limit < r.available)
  )
})
const stats = computed(() => [
  { label: '候选企业', n: Object.values(pool.value.counts).reduce((a, b) => a + b, 0), status: undefined },
  ...Object.entries(reviews).map(([key, label]) => ({
    label,
    n: pool.value.counts[key as Review] ?? 0,
    status: key as Review,
  })),
])
const columns: N1TableColumn[] = [
  { field: 'name', title: '企业 / 域名', minWidth: 215, slot: 'name' },
  { field: 'market', title: '市场', width: 76 },
  { field: 'role', title: '来源与角色', width: 168, slot: 'role' },
  { field: 'signal', title: '采购与渠道信号', minWidth: 210, slot: 'signal' },
  { field: 'status', title: '审核 / 入库', width: 136, slot: 'status' },
  { field: 'lastSeen', title: '最近发现', width: 160, slot: 'time' },
  { field: 'action', title: '操作', width: 102, slot: 'action', fixed: 'right' },
]
const runColumns: N1TableColumn[] = [
  { field: 'term', title: '市场与查询', minWidth: 165, slot: 'term' },
  { field: 'source', title: '来源', minWidth: 216, slot: 'source' },
  { field: 'state', title: '执行状态', width: 145, slot: 'state' },
  { field: 'result', title: '记录 / 企业 / 新增', width: 154, slot: 'result' },
  { field: 'cost', title: '来源点数', width: 120, slot: 'cost' },
  { field: 'createTime', title: '提交时间', width: 160, slot: 'time' },
  { field: 'action', title: '操作', width: 140, slot: 'action', fixed: 'right' },
]
function enabled(key: Source) {
  return key === 'ted' || options.value?.[key].enabled
}
function roleOf(e?: Evidence) {
  return e ? sources[e.source].split(' · ')[0] + ' · ' + roles[e.signal.role] : '—'
}
function summary(e?: Evidence) {
  if (!e) return '—'
  const s = e.signal
  if (e.source === 'importyeti')
    return `匹配 ${s.matched ?? '—'} / ${s.shipments ?? '—'} 票 · 占比 ${s.share == null ? '—' : s.share + '%'}`
  return e.source === 'ted'
    ? s.published + ' · ' + (s.main ? '主分类' : '附加分类') + ' · ' + s.reference
    : s.reference
}
function reviewName(s: Review) {
  return reviews[s]
}
function sourceName(s: Source) {
  return sources[s]
}
function tag(s: Review) {
  return s === 'pending' ? 'warning' : s === 'kept' ? 'success' : 'info'
}
function date(value: number | string) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false }).replace(/:[0-9]{2}$/, '')
}
function stateName(r: Run) {
  if (r.state === 'running' && Date.now() - Number(new Date(r.updateTime)) > 120000) return '执行超时，待核对'
  return { queued: '排队中', running: '采集中', done: '已完成', failed: '失败' }[r.state]
}
function credits(r: Run) {
  return r.spent != null
    ? r.spent / 10 + ' 点'
    : r.state === 'queued'
      ? '预留 ' + r.reserved / 10 + ' 点'
      : '待核对'
}
let timer: ReturnType<typeof setTimeout> | undefined
let version = 0
let inspectId = 0
async function load(silent = false): Promise<void> {
  const current = ++version
  clearTimeout(timer)
  loading.value = !silent
  try {
    if (!siteId.value) return
    const params = { siteId: siteId.value, pageNo: page.value, pageSize: size }
    if (tab.value === 'pool') {
      const data = await prospects.pool({
        ...params,
        keyword: keyword.value || undefined,
        source: source.value || undefined,
        role: role.value || undefined,
        status: status.value,
        runId: task.value?.id,
      })
      if (current !== version) return
      if (!data.list.length && page.value > 1) {
        page.value = Math.max(1, Math.ceil(data.total / size))
        return load()
      }
      pool.value = data
    } else if (tab.value === 'runs') {
      const data = await prospects.runs(params)
      if (current !== version) return
      runs.value = data
      if (selected.value) selected.value = data.list.find((r) => r.id === selected.value?.id)
      if (
        data.list.some(
          (r) =>
            ['queued', 'running'].includes(r.state) && Date.now() - Number(new Date(r.updateTime)) < 120000,
        )
      )
        timer = setTimeout(() => load(true), 3500)
    }
  } catch {
    /* 请求层已提示 */
  } finally {
    if (current === version) loading.value = false
  }
}
function saved() {
  detail.value = undefined
  void load()
}
function filterStatus(next?: Review) {
  status.value = next
  resetPage()
}
function resetPage() {
  page.value = 1
  void load()
}
function switchSite() {
  inspectId++
  detail.value = undefined
  selected.value = undefined
  runs.value = { list: [], total: 0 }
  pool.value = { list: [], total: 0, counts: {} }
  filterRun()
}
function filterRun(r?: Run) {
  selected.value = undefined
  task.value = r
  keyword.value = ''
  status.value = undefined
  source.value = undefined
  role.value = undefined
  tab.value = 'pool'
  resetPage()
}
function open(data?: RunInput) {
  selected.value = undefined
  initial.value = data
  creating.value = true
}
function created() {
  creating.value = false
  ElMessage.success('已提交后台采集')
  tab.value = 'runs'
  resetPage()
}
async function inspect(id: string) {
  const n = ++inspectId
  try {
    const data = await prospects.detail(id)
    if (n === inspectId) detail.value = data
  } catch {
    /* 请求层已提示 */
  }
}
onMounted(async () => {
  const prefill = route.query.keyword
  if (typeof prefill === 'string' && prefill) keyword.value = prefill
  try {
    options.value = await prospects.options()
  } catch {
    options.value = { sites:[],products:[],tavily:{ enabled:false,daily:0 },importyeti:{ enabled:false,daily:0 } }
    return
  }
  siteId.value = options.value.sites[0]?.id ?? ''
  if (siteId.value) await load()
})
onBeforeUnmount(() => {
  version++
  inspectId++
  clearTimeout(timer)
})
</script>
<style scoped>
.center {
  padding: 18px;
  color: var(--n1-text-1);
}
header,
.tools,
.bar,
.scope {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
header,
.bar,
.scope {
  justify-content: space-between;
  margin-bottom: 18px;
}
h2 {
  margin: 0 0 6px;
  font-size: 22px;
}
header span,
.metrics span,
.bar span,
.providers span,
.providers p {
  font-size: 13px;
  color: var(--n1-text-2);
}
.tools .el-button + .el-button {
  margin: 0;
}
.metrics,
.providers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 20px;
}
.metrics button,
.providers article,
.instructions {
  border: 1px solid var(--n1-border);
  background: var(--n1-card-bg);
  border-radius: var(--n1-radius);
  padding: 18px;
  text-align: left;
  color: var(--n1-text-1);
}
.metrics button,
.company {
  cursor: pointer;
}
.metrics b {
  display: block;
  margin-top: 6px;
  font-size: 26px;
  font-variant-numeric: tabular-nums;
}
.metrics button:hover,
.metrics .active {
  border-color: var(--n1-color-primary);
  color: var(--n1-color-primary);
}
.scope,
.metrics .active {
  background: var(--n1-color-primary-bg-light);
}
.scope {
  padding: 10px 16px;
  border-radius: var(--n1-radius-small);
}
.company {
  max-width: 100%;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
  font: inherit;
  font-weight: 600;
  color: var(--n1-color-primary);
  background: none;
  border: 0;
  padding: 0;
}
.providers {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.instructions {
  grid-column: 1/-1;
}
.el-pagination {
  justify-content: flex-end;
  margin-top: 18px;
}
@media (max-width: 820px) {
  .center {
    padding: 8px;
  }
  .metrics {
    grid-template-columns: 1fr 1fr;
  }
  .providers {
    grid-template-columns: 1fr;
  }
}
</style>
