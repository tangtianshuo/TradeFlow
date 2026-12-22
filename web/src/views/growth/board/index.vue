<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板大屏页（恒定深色 ECharts 数据大屏）：自适应布局（页头 / KPI / 趋势 / 品类 / 市场 /
  明细 / 页脚署名）、四态（未配置 / 空 / 加载 / 同步中）、筛选联动（时间窗 + 来源多选）、自动刷新、
  全屏投放与钻取抽屉（设计见 docs/增长运营/获客看板设计.md §7）
-->
<template>
  <!-- 未配置态：整页居中引导卡（菜单恒可见 ADR-001，凭据未配置由此兜底） -->
  <div v-if="syncStatus?.configured === false" class="growth-board growth-board--gate">
    <div class="board-gate">
      <h2 class="board-gate__title">
        数据开放平台未接入
      </h2>
      <p class="board-gate__text">
        获客看板依赖 NovaDataHub 数据快照。请联系管理员在服务端配置
        <code>DATAHUB_BASE_URL</code> / <code>DATAHUB_APP_ID</code> / <code>DATAHUB_APP_SECRET</code>，
        配置后触发首次同步即可使用。
      </p>
    </div>
  </div>

  <div v-else ref="boardRoot" class="growth-board">
    <!-- ① 页头条 -->
    <header class="board-header">
      <div class="board-header__info">
        <div class="board-header__titles">
          <h2 class="board-header__title">
            获客看板
          </h2>
          <span class="board-header__sub">公共采购市场趋势 · 外部市场情报</span>
        </div>

        <!-- 数据截至角标（常显不可关闭；同步中追加 spinner 徽标，角标不撤） -->
        <el-tooltip placement="bottom-start" popper-class="board-popper">
          <template #content>
            <div class="board-header__tip">
              <p>快照版本：{{ displayMeta?.snapshotVersion || '—' }}</p>
              <p>最近同步：{{ lastSyncedText || '—' }}</p>
              <p v-for="s in overview?.meta.sources ?? []" :key="s.sourceCode">
                {{ s.label }}：{{ syncStatusText(s.syncStatus) }}
              </p>
            </div>
          </template>
          <span class="board-header__cutoff" data-testid="data-cutoff">{{ emptySnapshot ? '概览尚未同步' : '数据截至 ' + (lastSyncedText || '—') }}</span>
        </el-tooltip>
        <span v-if="hasRunning" class="board-header__syncing" data-testid="syncing-badge">
          <el-icon class="is-loading"><Loading /></el-icon>
          同步中…
        </span>
      </div>
      <div class="board-header__actions">
        <el-tooltip content="开启后每 5 分钟自动重查" popper-class="board-popper">
          <span class="board-header__auto">
            自动刷新
            <el-switch v-model="autoRefresh" size="small" />
          </span>
        </el-tooltip>
        <el-button
          size="small"
          :icon="Refresh"
          circle
          title="手动刷新"
          @click="reload(false)"
        />
        <el-button
          v-hasPermi="'growth:board:sync'"
          size="small"
          type="primary"
          :loading="syncSubmitting"
          :disabled="hasRunning"
          data-testid="sync-button"
          @click="triggerSync"
        >
          {{ failedSources.length && !hasRunning ? '重试同步' : '立即同步' }}
        </el-button>
        <el-button
          size="small"
          :icon="isFullscreen ? Close : FullScreen"
          circle
          :title="isFullscreen ? '退出全屏' : '全屏投放'"
          @click="toggleFullscreen"
        />
      </div>
    </header>
    <BoardFilters
      v-model:country="country"
      v-model:codes="cpv"
      v-model:match="match"
      v-model:range="range"
      v-model:months="months"
      v-model:sources="sourceCodes"
      :tree="tree"
      :meta="overview?.meta"
      :fullscreen="isFullscreen"
    />

    <div v-if="overview?.cpvIncomplete" class="board-warning" role="alert">
      小类快照与大类总数尚未对齐，部分来源可能缺失。请检查同步任务，零条结果暂不能代表没有采购。
    </div>
    <div v-if="catalogError" class="board-warning">
      品类库加载失败 <el-button link type="primary" @click="loadCatalog">
        重试
      </el-button>
    </div>
    <div class="lookup">
      <el-input
        v-model="term"
        clearable
        maxlength="120"
        placeholder="补充检索公告标题或买方，如 firefighting backpack"
        @keyup.enter="lookup"
      />
      <el-button :disabled="!term.trim() || !overview || pending" @click="lookup">
        查公告
      </el-button>
      <span>沿用国家、来源及时间，忽略分类码，不改变统计</span>
    </div>
    <div v-if="failedSources.length && !hasRunning" class="board-warning" role="status">
      上次同步失败：{{ failedSources.join('、') }}。
      <template v-if="invalidSources.length">
        请核对 NovaDataHub 来源 UUID（{{ invalidSources.join('、') }}），更新配置并重启 Worker 后重试。
      </template>
      <template v-else>
        可重试已停止的失败任务。
      </template>
    </div>
    <section v-if="pending" class="board-panel board-summary-state" role="status">
      正在查询采购数据…
    </section>
    <section v-else-if="emptySnapshot" class="board-panel board-summary-state">
      <h3 class="board-panel__title">
        暂无市场概览快照
      </h3>
      <span>{{ hasRunning ? '快照同步中，完成后请刷新看板' : '同步成功后可查看趋势和排行，采购动态独立更新' }}</span>
    </section>
    <template v-else>
      <section v-if="!overview" class="board-panel board-summary-state" role="status">
        <template v-if="firstLoading || refreshing">
          <el-icon class="is-loading">
            <Loading />
          </el-icon>
          正在加载市场概览…
        </template>
        <template v-else>
          <h3 class="board-panel__title">
            市场概览加载失败
          </h3>
          <el-button size="small" @click="reload(false)">
            重新加载概览
          </el-button>
        </template>
      </section>
      <template v-else>
        <div v-if="overviewFailed" class="board-warning" role="alert">
          概览更新失败，当前显示上次加载的数据
          <el-button size="small" :loading="refreshing" @click="reload(false)">
            重试
          </el-button>
        </div>
        <template v-if="filtered">
          <section class="board-panel results">
            <div class="scope">
              {{ selection }}
              · {{ overview.meta.windowStart }} 至 {{ overview.meta.windowEnd }} · 按采购来源所属国家统计
            </div>
            <div class="metrics">
              <div>采购流程总数<strong>{{ overview.kpi.processTotal.value.toLocaleString() }}</strong></div>
              <div>核心获客池（有分类码且金额为正）<strong>{{ overview.kpi.qualifyingPool.value.toLocaleString() }}</strong></div>
              <div>披露金额（主币种）<strong>{{ formatBoardMoney(overview.kpi.amountPool.primary?.currency, overview.kpi.amountPool.primary?.total) }}</strong></div>
            </div>
            <span v-if="!overview.kpi.processTotal.value">当前条件暂无采购流程，请调整品类、国家或时间。</span>
            <span v-else-if="overview.kpi.amountPool.missingPct === 1 && !overview.kpi.amountPool.primary">
              这些公告均缺少可用预算，未计入核心获客池。仍可在月度明细中查看公告。
            </span>
          </section>
          <div v-if="overview.kpi.processTotal.value" class="board-charts">
            <BoardTrend :trend="overview.monthlyTrend" />
            <BoardHealth :items="overview.health" />
          </div>
          <section v-if="overview.breakdown?.length" class="board-panel">
            <h3 class="board-panel__title">
              月度采购明细
            </h3>
            <el-table :data="overview.breakdown" max-height="390">
              <el-table-column label="月份" width="110">
                <template #default="{ row }">
                  {{ row.dateFrom.slice(0, 7) }}
                </template>
              </el-table-column>
              <el-table-column label="国家与来源" min-width="195">
                <template #default="{ row }">
                  {{ BOARD_SOURCE_LABELS[row.sourceCode]?.label || row.sourceCode }}
                </template>
              </el-table-column>
              <el-table-column prop="count" label="采购流程" align="right" width="115" />
              <el-table-column prop="qualifying" label="核心获客池" align="right" width="120" />
              <el-table-column label="采购公告" min-width="160" align="center">
                <template #default="{ row }">
                  <el-select
                    v-if="row.items?.length > 1"
                    filterable
                    :teleported="!isFullscreen"
                    :placeholder="'选择编码（' + row.items.length + '）'"
                    @change="showMonth(row, $event)"
                  >
                    <el-option v-for="item in row.items" :key="item.code" :value="item.code" :label="label(item.code) + ' · ' + item.count + ' 条'" />
                  </el-select>
                  <el-button v-else link type="primary" @click="showMonth(row, row.items?.[0]?.code)">
                    {{ row.items?.[0]?.code || '查看公告' }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </section>
        </template>
        <template v-else>
          <BoardKpi
            v-loading="refreshing"
            :kpi="overview.kpi"
            :award-trend="overview.awardTrend"
            :supplier-top="overview.supplierTop"
            :scope-note="overview.scopeNote"
          />
          <div class="board-charts">
            <BoardTrend :trend="overview.monthlyTrend" />
            <BoardHealth :items="overview.health" />
            <BoardCategoryRank :items="overview.categoryRank" @drill="drillCategory" />
            <BoardHeatmap :heat="overview.heatmap" @drill="drillHeat" />
            <BoardBuyerTop :items="overview.buyerTop" @drill="drillBuyer" />
            <BoardCurrency :items="overview.currencyAmount" />
          </div>
        </template>
      </template>
    </template>

    <!-- ⑥ 明细行（最新采购动态 = drill 无维度过滤特例） -->
    <section
      v-if="!filtered && !pending"
      v-loading="refreshing || firstLoading"
      class="board-panel board-feed"
    >
      <header class="board-panel__head">
        <h3 class="board-panel__title">
          最新采购动态
        </h3>
        <span v-if="feed.length" class="board-feed__total">
          <template v-if="!emptySnapshot && feedSnapshotTotal != null && feedSnapshotTotal >= feed.length">近 12 月共 {{ feedTotalText }} 条 · </template>显示最新 {{ feed.length }} 条
        </span>
      </header>
      <!-- 失败降级三态与抽屉对齐（§六②）：平台故障不得显示为「暂无动态明细」空态，快照图表不受影响 -->
      <BoardEmpty v-if="feedFailed" text="动态明细暂不可用，快照图表不受影响">
        <el-button size="small" @click="loadFeed()">
          重试
        </el-button>
      </BoardEmpty>
      <BoardEmpty v-else-if="feed.length === 0 && !firstLoading && !refreshing" text="暂无动态明细" />
      <N1Table
        v-else-if="feed.length"
        :columns="feedColumns"
        :data="feed"
        persist-key="GrowthBoard:feed"
        :column-drag-config="{ showIcon: false }"
        :height="Math.min(6, feed.length) * 48 + 70"
      >
        <template #market="{ row }">
          <span class="board-feed__country">{{ countryOf(row.sourceCode) }}</span>
        </template>
        <template #category="{ row }">
          <span v-if="row.mainCode" :title="`${row.mainScheme} ${row.mainCode}`">
            {{ categoryLabel(row.mainScheme ?? '', row.mainCode.slice(0, 2)) }}
          </span>
          <span v-else>—</span>
        </template>
        <template #title="{ row }">
          <el-tooltip placement="top" :content="`${row.title || '—'}（ocid: ${row.ocid}）`" popper-class="board-popper">
            <span class="board-feed__title">{{ row.title || '—' }}</span>
          </el-tooltip>
        </template>
        <template #amount="{ row }">
          {{ money(row.currency, row.amount) }}
        </template>
        <template #stage="{ row }">
          <el-tag size="small" type="info" effect="plain">
            {{ row.stage || '—' }}
          </el-tag>
        </template>
        <template #action="{ row }">
          <el-tooltip
            v-if="!row.sourceUrl"
            placement="top"
            :content="`无原文链接 · ocid 末段 ${ocidTail(row.ocid)} · 数据集 ${row.sourceLabel || '—'}`"
            popper-class="board-popper"
          >
            <span>—</span>
          </el-tooltip>
          <a
            v-else
            :href="row.sourceUrl"
            target="_blank"
            rel="noopener"
            class="board-feed__link"
            title="查看原文"
          >
            <el-icon><Link /></el-icon>
          </a>
        </template>
      </N1Table>
    </section>

    <!-- ⑦ 页脚署名行（许可硬义务：不可折叠、不可隐藏） -->
    <footer class="board-footer" data-testid="board-footer">
      <span class="board-footer__attr" :class="{ 'board-footer__attr--missing': !attribution }">
        {{ attribution || (firstLoading ? '正在加载数据来源…' : '署名信息缺失') }}
      </span>
      <span v-for="l in displayMeta?.license ?? []" :key="l.name" class="board-footer__license">
        {{ l.name }}<template v-if="l.publisher">（{{ l.publisher }}）</template>
      </span>
      <span v-if="displayMeta?.snapshotVersion" class="board-footer__version">
        快照版本 {{ displayMeta.snapshotVersion }}
      </span>
      <span class="board-footer__scope">{{ overview?.scopeNote || '' }}</span>
    </footer>

    <CategoryDrillDrawer
      v-model="drill.show"
      :title="drill.title"
      :keyword="drill.keyword"
      :category-code="drill.categoryCode"
      :prefill="drill.prefill"
      :scope="drill.scope"
    />
  </div>
</template>

<script setup lang="ts">
import { Close, FullScreen, Link, Loading, Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

import type { BoardCategoryRankItemVO, BoardDrillItemVO, BoardDrillVO, BoardSyncStatusVO, BoardOverviewVO } from '@/api/growth/board'
import {
  BOARD_SOURCE_LABELS,
  categoryLabel,
  formatBoardMoney,
  formatBoardTime,
  getBoardCategoriesApi,
  getBoardDrillApi,
  getBoardOverviewApi,
  getBoardSyncStatusApi,
  triggerBoardSyncApi,
} from '@/api/growth/board'
import { buildCpvTree } from '@/api/growth/board-cpv'
import { isRequestCancel } from '@/api/http'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useBoardReload } from '@/composables/use-board-reload'



import BoardBuyerTop from './components/BoardBuyerTop.vue'
import BoardCategoryRank from './components/BoardCategoryRank.vue'
import BoardCurrency from './components/BoardCurrency.vue'
import BoardEmpty from './components/BoardEmpty.vue'
import BoardFilters from './components/BoardFilters.vue'
import BoardHealth from './components/BoardHealth.vue'
import BoardHeatmap from './components/BoardHeatmap.vue'
import BoardKpi from './components/BoardKpi.vue'
import BoardTrend from './components/BoardTrend.vue'
import CategoryDrillDrawer from './components/CategoryDrillDrawer.vue'

defineOptions({ name: 'GrowthBoard' })

const AUTO_REFRESH_KEY = 'N1_BOARD_AUTO_REFRESH'
const AUTO_REFRESH_INTERVAL_MS = 300 * 1000



/* ==================== 页面状态 ==================== */

const boardRoot = ref<HTMLElement>()
const syncStatus = ref<BoardSyncStatusVO>()
const overviewFailed = ref(false)
const overview = ref<BoardOverviewVO>()
const feedMeta = ref<BoardDrillVO['meta']>()
const feed = ref<BoardDrillItemVO[]>([])
/** feed 区头快照窗口计数（drill.snapshotTotal） */
const feedSnapshotTotal = ref<number | null>(null)
/** feed 实时通道失败态（§六② 降级：与「暂无动态明细」空态区分，防把平台故障误读为无采购动态） */
const feedFailed = ref(false)

/** 时间窗（自然月数白名单 {3,6,12}） */
const cpv = ref<string[]>([])
const match = ref<'exact' | 'tree'>('tree')
const entries = shallowRef<Awaited<ReturnType<typeof getBoardCategoriesApi>>>([])
const catalogError = ref(false)
const term = ref('')
const tree = computed(() => buildCpvTree(entries.value, overview.value?.cpvStats, BOARD_SOURCE_LABELS))
const label = (code: string) => {
  const node = tree.value.map.get(code)
  return code + ' ' + (node?.zh || node?.en || '')
}
const selection = computed(() => cpv.value.length
  ? cpv.value.map(label).join('、') + (match.value === 'exact' ? ' · 精确匹配' : ' · 包含下级（去重）')
  : '全部品类')
async function loadCatalog() {
  try {
    entries.value = await getBoardCategoriesApi()
    catalogError.value = false
  } catch {
    catalogError.value = true
  }
}
function lookup() {
  if (!term.value.trim() || !overview.value || pending.value) return
  const { windowStart, windowEnd } = overview.value.meta
  drill.value = {
    show: true, title: '公告关键词 · ' + term.value.trim(), keyword: term.value.trim(),
    scope: { dateFrom: windowStart, dateTo: windowEnd, sources: selectedSources.value.length
      ? selectedSources.value : overview.value.meta.sources?.filter(s => ['GB', 'DE'].includes(s.countryLabel)).map(s => s.sourceCode) },
  }
}
const country = ref<string>()
const range = ref<string[] | null>(null)
const pending = ref(false)
const months = ref<3 | 6 | 12>(12)
/** 来源多选（空数组 = 全源） */
const sourceCodes = ref<string[]>([])
const selectedSources = computed(() => sourceCodes.value.length || !country.value
  ? sourceCodes.value
  : Object.keys(BOARD_SOURCE_LABELS).filter(key => BOARD_SOURCE_LABELS[key].countryLabel === country.value))
const filtered = computed(() => !!(cpv.value.length || selectedSources.value.length || range.value?.length || months.value !== 12))
type MonthRow = NonNullable<BoardOverviewVO['breakdown']>[number]
function showMonth(row: MonthRow, code?: string) {
  drill.value = {
    show: true,
    title: `${BOARD_SOURCE_LABELS[row.sourceCode]?.label} · ${row.dateFrom.slice(0, 7)}`,
    categoryCode: code,
    scope: { dateFrom: row.dateFrom, dateTo: row.dateTo, sourceCode: row.sourceCode },
  }
}

const syncSubmitting = ref(false)

/**
 * 全量重查状态机：首载期间筛选变更为待处理标记（完成即补查，radio 选中态与数据窗口不失配）、
 * 并发重查引用计数管理 refreshing 遮罩、同步状态随每次重查刷新（同步完成后徽标与按钮禁用即时解除）
 */
const { firstLoading, refreshing, reload, finishFirstLoad } = useBoardReload({
  loadOverview,
  loadFeed,
  loadSyncStatus,
})

/** 自动刷新（默认关；localStorage 记忆纯本地偏好） */
const autoRefresh = ref(localStorage.getItem(AUTO_REFRESH_KEY) === 'true')

/** 钻取抽屉上下文 */
const drill = ref<{
  show: boolean
  scope?: { dateFrom: string, dateTo: string, sourceCode?: string, sources?: string[] }
  title: string
  keyword?: string
  categoryCode?: string
  prefill?: string
}>({ show: false, title: '' })

/* ==================== 派生态 ==================== */

const displayMeta = computed(() => {
  if ((!overview.value || emptySnapshot.value) && feedMeta.value) {
    return feedMeta.value
  }
  return overview.value?.meta ?? syncStatus.value
})
const attribution = computed(() => displayMeta.value?.attribution)
const failures = computed(() => syncStatus.value?.sources.filter(s => s.lastStatus === 'failed') ?? [])
const failedSources = computed(() => failures.value.map(s =>
  s.syncKind === 'awards' ? '授标数据' : BOARD_SOURCE_LABELS[s.sourceCode]?.label ?? s.sourceCode,
))
const invalidSources = computed(() => failures.value
  .filter(s => s.syncKind === 'process' && /UUID/i.test(s.errorMessage ?? ''))
  .map(s => s.sourceCode))
const hasRunning = computed(() => syncStatus.value?.sources.some(s => s.running) ?? false)

/** 空态：已配置但快照从未同步 */
const emptySnapshot = computed(() => overview.value?.meta.dataStatus === 'never_synced')



const lastSyncedText = computed(() => {
  const at = overview.value?.meta.lastSyncedAt ?? syncStatus.value?.sources.find(s => s.lastStatus === 'success' && s.lastSyncedAt)?.lastSyncedAt
  return at ? formatBoardDateTime(at) : ''
})

const feedTotalText = computed(() =>
  feedSnapshotTotal.value == null ? '—' : feedSnapshotTotal.value.toLocaleString('en-US'),
)

const money = formatBoardMoney
/** 市场列国别徽标（来源字段未过滤钻取时为 null，显示「—」不虚构） */
const countryOf = (sourceCode: string | null) =>
  (sourceCode ? BOARD_SOURCE_LABELS[sourceCode]?.countryLabel ?? sourceCode : '—')
const ocidTail = (ocid: string) => ocid.split(':').pop() ?? ocid
const syncStatusText = (s: string) =>
  ({ success: '正常', partial: '部分成功', failed: '同步失败', none: '未同步' })[s] ?? s

/** epoch 毫秒 → YYYY-MM-DD HH:mm（数据截至角标用） */
function formatBoardDateTime(ms: number): string {
  const d = new Date(ms)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/* ==================== 数据加载 ==================== */

/** 进行中的 overview 请求控制器（筛选连续变更作废旧请求） */
let overviewAbort: AbortController | null = null
let feedAbort: AbortController | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null

async function loadOverview(): Promise<void> {
  overviewAbort?.abort()
  const controller = new AbortController()
  overviewAbort = controller
  try {
    const data = await getBoardOverviewApi({
      months: months.value,
      cpv: cpv.value.join(',') || undefined,
      match: cpv.value.length ? match.value : undefined,
      cpvStats: '1',
      fromMonth: range.value?.[0],
      toMonth: range.value?.[1],
      sources: selectedSources.value.join(',') || undefined,
    }, { signal: overviewAbort.signal })
    if (controller.signal.aborted) return
    overview.value = data
    overviewFailed.value = false
  } catch (err) {
    if (!isRequestCancel(err)) {
      if (pending.value) overview.value = undefined
      overviewFailed.value = true
    }
  } finally {
    if (!controller.signal.aborted) pending.value = false
  }
}

async function loadFeed(): Promise<void> {
  feedAbort?.abort()
  if (filtered.value) return
  feedAbort = new AbortController()
  try {
    const data = await getBoardDrillApi({ pageSize: 20 }, { signal: feedAbort.signal })
    feedMeta.value = data.meta
    feed.value = data.list
    feedSnapshotTotal.value = data.snapshotTotal
    feedFailed.value = false
  } catch (err) {
    // 作废请求静默丢弃（新请求已接管）；真实失败进入降级态（§六②：动态服务暂不可用，快照图表不受影响）
    if (isRequestCancel(err)) {
      return
    }
    feedFailed.value = true
    feedMeta.value = undefined
    feed.value = []
    feedSnapshotTotal.value = null
  }
}

/** 全量重查（overview + feed + 同步状态）由 useBoardReload 状态机承接；重查期间旧渲染 opacity .6 保持帧 */

async function loadSyncStatus(): Promise<void> {
  try {
    syncStatus.value = await getBoardSyncStatusApi()
  } catch {
    /* 查询失败保持未加载态：页面主体渲染，引导卡不误弹 */
  }
}

async function triggerSync(): Promise<void> {
  syncSubmitting.value = true
  try {
    const result = await triggerBoardSyncApi()
    const labels = {
      queued: '已加入同步队列',
      retried: '失败任务已重新排队',
      active: '正在排队或同步中',
      completed: '今日已同步完成',
      partial: '今日仅部分同步成功',
      blocked: '任务未执行，请检查任务状态',
      changed: '任务状态已变化，请刷新查看',
    }
    const states = result.tasks.map(t => t.state ?? (t.deduplicated ? 'changed' : 'queued'))
    const message = [...new Set(states)].map(state => {
      const count = states.filter(item => item === state).length
      return states.length === 1 ? labels[state] : `${count} 个任务${labels[state]}`
    }).join('，')
    if (states.some(state => ['partial', 'blocked', 'changed'].includes(state))) {
      ElMessage.warning(message)
    } else if (states.some(state => state === 'retried' || state === 'queued')) {
      ElMessage.success(message)
    } else {
      ElMessage.info(message)
    }
    await loadSyncStatus()
  } catch {
    /* 请求层已提示 */
  }
  syncSubmitting.value = false
}

// 仅有任务在队列中时轮询本地状态，结束后重新查询快照。
watch(hasRunning, (running, wasRunning, onCleanup) => {
  if (running) {
    const timer = setInterval(() => {
      if (!document.hidden) void loadSyncStatus()
    }, 10000)
    onCleanup(() => clearInterval(timer))
  } else if (wasRunning && !refreshing.value) {
    void reload(false)
  }
})

/* ==================== 筛选联动（300ms 防抖合并连续变更） ==================== */

watch([months, sourceCodes, country, cpv, match, range], () => {
  overviewAbort?.abort()
  feedAbort?.abort()
  drill.value.show = false
  pending.value = true
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }
  debounceTimer = setTimeout(() => void reload(false), 300)
})

/* ==================== 自动刷新（默认关；隐藏时暂停记脏标记、回前台补刷） ==================== */

let autoTimer: ReturnType<typeof setInterval> | null = null
let autoDirty = false

function stopAutoRefresh(): void {
  if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
}

function startAutoRefresh(): void {
  stopAutoRefresh()
  autoTimer = setInterval(() => {
    if (!document.hidden) {
      void reload(false)
    } else {
      autoDirty = true
    }
  }, AUTO_REFRESH_INTERVAL_MS)
}

function onVisibilityChange(): void {
  if (!document.hidden && autoDirty) {
    autoDirty = false
    void reload(false)
  }
}

watch(autoRefresh, (on) => {
  localStorage.setItem(AUTO_REFRESH_KEY, String(on))
  if (on) {
    startAutoRefresh()
  } else {
    stopAutoRefresh()
  }
})

/* ==================== 全屏投放（作用于页面根元素，侧栏顶栏标签栏不占位） ==================== */

const isFullscreen = ref(false)

async function toggleFullscreen(): Promise<void> {
  const root = boardRoot.value
  if (!root) {
    return
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen()
  } else {
    await root.requestFullscreen()
  }
}

function onFullscreenChange(): void {
  isFullscreen.value = document.fullscreenElement === boardRoot.value
}

/* ==================== 钻取抽屉组装 ==================== */

function openDrill(next: { title: string, keyword?: string, categoryCode?: string, prefill?: string }): void {
  drill.value = { show: true, ...next }
}

/** 品类排行条目钻取：聚合期代表原码优先，缺失回退品类标签关键词检索 */
function drillCategory(item: BoardCategoryRankItemVO): void {
  const label = categoryLabel(item.scheme, item.division)
  const code = item.sampleCodes?.[0]
  openDrill({
    title: `${label} · ${item.scheme} ${item.division} · 近 12 月`,
    categoryCode: code,
    keyword: code ? undefined : label,
    prefill: code ?? label,
  })
}

/** 热力格钻取：市场维度受检索契约限制不上钻（DTO 单来源码，国别多来源无法精确下钻），只按品类钻取并如实标注 */
function drillHeat(payload: { dimKey: string, colCode?: string }): void {
  const label = dimKeyToLabel(payload.dimKey)
  const col = overview.value?.heatmap.cols.find(c => c.code === payload.colCode)
  const marketText = col ? ` · ${col.label}` : ''
  const code = overview.value?.categoryRank.find(r => r.dimKey === payload.dimKey)?.sampleCodes?.[0]
  openDrill({
    title: `${label}${marketText} · 近 12 月`,
    categoryCode: code,
    keyword: code ? undefined : label,
    prefill: code ?? label,
  })
}

/** 买方条钻取：买方名填 keyword */
function drillBuyer(name: string): void {
  openDrill({ title: `${name} · 近 12 月`, keyword: name, prefill: name })
}

function dimKeyToLabel(dimKey: string): string {
  const idx = dimKey.indexOf(':')
  if (idx <= 0) {
    return dimKey
  }
  return categoryLabel(dimKey.slice(0, idx), dimKey.slice(idx + 1))
}

/* ==================== 明细行表格列（persist-key GrowthBoard:feed） ==================== */

const feedColumns: N1TableColumn[] = [
  { field: 'processDate', title: '时间', width: 126, formatter: ({ cellValue }) => formatBoardTime(cellValue) },
  { field: 'market', title: '市场', width: 78, slot: 'market' },
  { field: 'category', title: '品类', width: 150, slot: 'category', showOverflow: true },
  { field: 'title', title: '标题', minWidth: 240, slot: 'title' },
  { field: 'buyerName', title: '买方', width: 170, showOverflow: true },
  { field: 'amount', title: '金额', width: 128, slot: 'amount', align: 'right' },
  { field: 'stage', title: '阶段', width: 112, slot: 'stage' },
  { field: 'action', title: '操作', width: 64, slot: 'action', align: 'center' },
]

/* ==================== 生命周期 ==================== */

onMounted(async () => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('visibilitychange', onVisibilityChange)
  await loadSyncStatus()
  if (syncStatus.value?.configured) {
    void loadCatalog()
    await Promise.all([loadOverview(), loadFeed()])
  }
  await finishFirstLoad()
  if (autoRefresh.value) {
    startAutoRefresh()
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  stopAutoRefresh()
  overviewAbort?.abort()
  feedAbort?.abort()
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }
})
</script>

<style scoped>
/* 外层滚动视图为自然高度，按内容卡的实际高度铺满短页面。 */
:global(.n1-content-scrollbar > .el-scrollbar__wrap > .el-scrollbar__view:has(> .growth-board)) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-height: 100%;
}
.growth-board {
  container: board / inline-size;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  background: var(--n1-board-bg);
  color: var(--n1-board-text-1);
  --n1-board-text-3: var(--n1-board-text-2);
}
.board-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 340px;
  gap: 14px;
}
.board-summary-state {
  justify-content: center;
  align-items: center;
  min-height: 104px;
  font-size: 13px;
  gap: 12px;
  color: var(--n1-board-text-2);
}
.board-warning {
  color: var(--n1-board-status-warn);
  line-height: 1.6;
  font-size: 13px;
}

/* 未配置态：整页居中引导卡（ADR-001 菜单恒可见，凭据未配置由此兜底） */
.growth-board--gate {
  display: flex;
  align-items: center;
  justify-content: center;
}
.board-gate {
  max-width: 520px;
  padding: 32px 36px;
  background: var(--n1-board-panel);
  border: 1px solid var(--n1-board-border);
  border-radius: var(--n1-radius);
}
.board-gate__title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}
.board-gate__text {
  margin: 0;
  font-size: 13px;
  line-height: 1.9;
  color: var(--n1-board-text-2);
}
.board-gate__text code {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--n1-board-fill);
  color: var(--n1-board-accent);
  font-size: 12px;
}

/* ① 页头条 */
.board-header {
  justify-content: space-between;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 0 4px;
}
.board-header__titles {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.board-header__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 1px;
}
.board-header__sub {
  font-size: 12px;
  color: var(--n1-board-text-3);
}
.board-header__cutoff {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--n1-board-accent-bg);
  color: var(--n1-board-accent);
  font-size: 12px;
  white-space: nowrap;
  cursor: default;
}
.board-header__syncing {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--n1-board-status-warn);
  white-space: nowrap;
}
.board-header__tip {
  font-size: 12px;
  line-height: 1.8;
}
.board-header__tip p {
  margin: 0;
}
.lookup { display:flex; gap:10px; align-items:center; flex-wrap:wrap; color:var(--n1-board-text-2); font-size:12px; }
.lookup .el-input { flex:0 1 375px; }
.results { gap: 16px; font-size: 13px; color: var(--n1-board-text-2); }
.scope { color: var(--n1-board-accent); overflow-wrap:anywhere; line-height:1.65; }
.metrics { display: grid; grid-template-columns: repeat(auto-fit,minmax(210px,1fr)); gap: 14px; }
.metrics strong { display: block; margin-top: 6px; font-size: 23px; color: var(--n1-board-text-1); }
.board-header__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.board-header__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.board-header__auto {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--n1-board-text-2);
  white-space: nowrap;
}

.board-feed {
  min-height: 160px;
  min-width: 0;
}
.board-feed :deep(.board-empty) {
  flex: 1;
}
.board-feed__total {
  font-size: 12px;
  color: var(--n1-board-text-3);
}
.board-feed__country {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--n1-board-fill);
  color: var(--n1-board-text-2);
}
.board-feed__title {
  cursor: default;
}
.board-feed__link {
  color: var(--n1-board-accent);
}

/* ⑦ 页脚署名行（许可硬义务位置） */
.board-footer {
  margin-top: auto;
  overflow-wrap: anywhere;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--n1-board-text-3);
}
.board-footer__attr {
  font-weight: 600;
}
.board-footer__attr--missing {
  color: var(--n1-board-status-warn);
}
.board-footer__scope {
  flex-basis: 100%;
  line-height: 1.6;
}
@container board (max-width: 1280px) {
  .board-header__info {
    flex-basis: 100%;
  }
  .board-header__sources {
    width: 210px;
  }
}
@container board (max-width: 940px) {
  .board-charts {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container board (max-width: 700px) {
  .board-header__titles {
    flex-wrap: wrap;
  }
  .board-header__actions {
    gap: 6px;
  }
}
</style>

<style>
/* ==== 非作用域公共样式：页面作用域 EP / vxe 深色映射 + 图表卡公共壳 + 弹层映射（.growth-board 类前缀限定） ==== */

/* EP 变量活引用 board token（非硬编码；vxe 暗色走自身属性 html.dark 不激活，必须显式给值） */
.growth-board {
  --el-bg-color: var(--n1-board-panel);
  --el-bg-color-overlay: var(--n1-board-fill);
  --el-text-color-primary: var(--n1-board-text-1);
  --el-text-color-regular: var(--n1-board-text-1);
  --el-text-color-secondary: var(--n1-board-text-2);
  --el-border-color: var(--n1-board-border);
  --el-border-color-lighter: var(--n1-board-divider);
  --el-fill-color: var(--n1-board-fill);
  --el-fill-color-light: var(--n1-board-fill);
  --el-fill-color-blank: var(--n1-board-panel);
  --vxe-ui-font-color: var(--n1-board-text-1);
  --vxe-ui-primary-color: var(--n1-board-accent);
  --vxe-ui-layout-background-color: var(--n1-board-panel);
  --vxe-ui-table-border-color: var(--n1-board-divider);
  --vxe-ui-table-header-background-color: var(--n1-board-fill);
  --vxe-ui-table-header-font-color: var(--n1-board-text-2);
  --vxe-ui-table-row-hover-background-color: var(--n1-board-fill);
  --vxe-ui-table-row-striped-background-color: var(--n1-board-fill);
}

/* EP loading 遮罩跟随 board bg token（60% alpha；走 token 消费通道，不用 prop 字面量，token 分化时自动跟随） */
.growth-board .el-loading-mask {
  background-color: var(--n1-board-mask);
}

/* 图表卡公共壳（各图表子组件复用的标题 / 角标 / 内容区 / 口径行结构） */
.growth-board .board-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 12px 16px;
  background: var(--n1-board-panel);
  border: 1px solid var(--n1-board-border);
  border-radius: var(--n1-radius-small);
}
.growth-board .board-panel--chart {
  min-height: 0;
  height: 100%;
}
.growth-board .board-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.growth-board .board-panel__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-board-text-1);
}
.growth-board .board-panel__badge {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--n1-board-accent-bg);
  color: var(--n1-board-accent);
  font-size: 11px;
  white-space: nowrap;
}
.growth-board .board-panel__body {
  flex: 1;
  min-height: 0;
}
.growth-board .board-panel__note {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--n1-board-divider);
  font-size: 12px;
  line-height: 1.5;
  color: var(--n1-board-text-3);
}

/* teleport 到 body 的弹层（来源多选下拉 / tooltip）深色映射（时间窗 radio 无弹层已规避一处） */
.board-popper.el-popper {
  background: var(--n1-board-fill);
  border-color: var(--n1-board-border);
  color: var(--n1-board-text-1);
}
.board-popper.el-popper .el-popper__arrow::before {
  background: var(--n1-board-fill);
  border-color: var(--n1-board-border);
}

/* 全屏投放：作用于页面根元素（侧栏 / 顶栏 / 标签栏不占位），Esc 退出，ResizeObserver 自动跟随 */
.growth-board:fullscreen {
  width: 100vw;
  height: 100vh;
  overflow: auto;
}
.growth-board:fullscreen > * {
  flex-shrink: 0;
}
.growth-board::backdrop {
  background: var(--n1-board-bg);
}
</style>
