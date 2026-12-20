<!--
  作者: Void
  创建: 2026-12-11

  描述: 经营看板（Analytics）老板经营看板：站群与邮箱健康、获客与首复漏斗（分栏来源隔离）、履约资金毛利（权限受控）与售后复购三口径归因对比
-->
<template>
  <div class="page-container dashboard-page">
    <!-- 顶部筛选与快照重算栏 -->
    <el-card>
      <el-form class="search-bar" inline :model="filterForm" @submit.prevent>
        <el-form-item label="统计区间">
          <el-date-picker
            v-model="filterForm.dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            style="width: 250px"
          />
        </el-form-item>
        <el-form-item label="看板时区">
          <el-select v-model="filterForm.timezone" style="width: 195px">
            <el-option
              v-for="tz in ANALYTICS_TIMEZONE_OPTIONS"
              :key="tz.value"
              :label="tz.label"
              :value="tz.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="资金币种">
          <el-select
            v-model="filterForm.reportCurrency"
            filterable
            allow-create
            default-first-option
            style="width: 110px"
          >
            <el-option v-for="code in ['USD', 'CNY', 'EUR', 'GBP', 'JPY', 'HKD']" :key="code" :value="code" />
          </el-select>
        </el-form-item>
        <el-form-item label="授权站点">
          <el-select
            v-model="filterForm.siteIds"
            multiple
            collapse-tags
            clearable
            placeholder="全部授权站点"
            style="width: 220px"
          >
            <el-option
              v-for="site in sites"
              :key="site.id"
              :label="site.name"
              :value="site.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="loadAllPanels">
            刷新看板
          </el-button>
          <el-button @click="handleReset">
            重置
          </el-button>
        </el-form-item>
        <el-form-item>
          <el-button
            v-hasPermi="'analytics:snapshot:rebuild'"
            type="warning"
            plain
            @click="openRebuildDialog"
          >
            快照重算
          </el-button>
        </el-form-item>
      </el-form>

      <!-- 口径元数据栏：明确展示时区、区间与观察截止日 -->
      <div class="meta-banner">
        <el-tag size="small" effect="plain">
          统计时区：{{ funnel?.timezone || filterForm.timezone }}
        </el-tag>
        <el-tag size="small" effect="plain">
          统计区间：{{ formatMetaTime(funnel?.startAt) }} ~ {{ formatMetaTime(funnel?.endAt) }}
        </el-tag>
        <el-tag size="small" type="primary" effect="plain">
          观察截止时刻：{{ formatMetaTime(funnel?.cutoffAt) }}
        </el-tag>
        <span class="meta-tip">
          所有指标均按 SiteScope 授权交集实时/快照投影，严禁将 GSC 曝光混入询盘转化分母
        </span>
      </div>
    </el-card>

    <!-- 面板 1：站群与邮箱健康（实时聚合查询） -->
    <el-card v-loading="loading" class="table-card panel-card">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">
            一、站群与邮箱健康（实时聚合）
          </h3>
          <span class="panel-sub">暴露域名证书到期、物理邮箱断连及待归站歧义积压长尾</span>
        </div>
        <div class="panel-links">
          <el-button link type="primary" @click="goToModule('CmsSite')">
            前往站群运维
          </el-button>
          <el-button link type="primary" @click="goToModule('MailRouting')">
            前往邮箱路由
          </el-button>
        </div>
      </div>

      <div v-if="opsHealth" class="metric-grid grid-6">
        <div class="kpi-card">
          <div class="kpi-label">
            活跃已发布站点
          </div>
          <div class="kpi-value">
            {{ opsHealth.publishedSiteCount }}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">
            待发布站点
          </div>
          <div class="kpi-value">
            {{ opsHealth.pendingSiteCount }}
          </div>
        </div>
        <div
          class="kpi-card clickable-card"
          @click="openDrilldown('30天内到期/异常TLS证书', ANALYTICS_DRILLDOWN_METRIC.OPS_SITE_CERT_ABNORMAL)"
        >
          <div class="kpi-label">
            30天到期 / 异常 TLS 证书
          </div>
          <div class="kpi-value" :class="{ 'text-danger': opsHealth.expiringOrAbnormalCertCount > 0 }">
            {{ opsHealth.expiringOrAbnormalCertCount }}
          </div>
          <div class="kpi-action">
            点击下钻核查 →
          </div>
        </div>
        <div
          class="kpi-card clickable-card"
          @click="openDrilldown('连接异常物理邮箱', ANALYTICS_DRILLDOWN_METRIC.OPS_MAILBOX_UNHEALTHY)"
        >
          <div class="kpi-label">
            连接异常物理邮箱
          </div>
          <div class="kpi-value" :class="{ 'text-danger': opsHealth.unhealthyMailboxCount > 0 }">
            {{ opsHealth.unhealthyMailboxCount }}
          </div>
          <div class="kpi-action">
            点击下钻核查 →
          </div>
        </div>
        <div
          class="kpi-card clickable-card"
          @click="openDrilldown('待归站歧义邮件', ANALYTICS_DRILLDOWN_METRIC.OPS_MAIL_AMBIGUOUS)"
        >
          <div class="kpi-label">
            待归站歧义邮件
          </div>
          <div class="kpi-value" :class="{ 'text-warning': opsHealth.ambiguousMailCount > 0 }">
            {{ opsHealth.ambiguousMailCount }}
          </div>
          <div class="kpi-action">
            点击下钻认领 →
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">
            最早未处理异常时间
          </div>
          <div
            class="kpi-value kpi-time"
            :class="{ 'text-danger': opsHealth.earliestUnresolvedIssueAt != null }"
          >
            {{ formatDateTime(opsHealth.earliestUnresolvedIssueAt) }}
          </div>
          <div class="kpi-sub">
            {{ opsHealth.earliestUnresolvedIssueSummary || '暂无未处理积压异常' }}
          </div>
        </div>
      </div>
    </el-card>

    <!-- 面板 2：获客与首复漏斗（分栏来源隔离） -->
    <el-card v-loading="loading" class="table-card panel-card">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">
            二、获客与首复漏斗（统一询盘受理分母口径）
          </h3>
          <span class="panel-sub">首复时效仅计入具有可核实 first_response_at 的有效询盘</span>
        </div>
      </div>

      <template v-if="funnel">
        <div class="funnel-layout">
          <div class="funnel-steps">
            <div
              class="funnel-step clickable-card"
              @click="openDrilldown('受理总询盘', ANALYTICS_DRILLDOWN_METRIC.FUNNEL_INQUIRY_TOTAL)"
            >
              <div class="step-meta">
                <span>1. 受理总询盘</span>
                <strong>{{ funnel.totalInquiries }}</strong>
              </div>
              <el-progress :percentage="100" :show-text="false" />
            </div>
            <div
              class="funnel-step clickable-card"
              @click="openDrilldown('去重后有效询盘', ANALYTICS_DRILLDOWN_METRIC.FUNNEL_INQUIRY_VALID)"
            >
              <div class="step-meta">
                <span>2. 去重有效询盘（有效率 {{ formatAnalyticsPercent(funnel.validRate) }}）</span>
                <strong>{{ funnel.validInquiries }}</strong>
              </div>
              <el-progress :percentage="calcBarPct(funnel.validInquiries, funnel.totalInquiries)" :show-text="false" />
            </div>
            <div
              class="funnel-step clickable-card"
              @click="openDrilldown('已正式报价商机', ANALYTICS_DRILLDOWN_METRIC.FUNNEL_QUOTED_OPP)"
            >
              <div class="step-meta">
                <span>3. 已正式报价商机（报价率 {{ formatAnalyticsPercent(funnel.quoteRate) }}）</span>
                <strong>{{ funnel.quotedOpportunities }}</strong>
              </div>
              <el-progress :percentage="calcBarPct(funnel.quotedOpportunities, funnel.totalInquiries)" :show-text="false" />
            </div>
            <div
              class="funnel-step clickable-card"
              @click="openDrilldown('成交订单', ANALYTICS_DRILLDOWN_METRIC.FUNNEL_WON_ORDER)"
            >
              <div class="step-meta">
                <span>4. 成交订单（成交率 {{ formatAnalyticsPercent(funnel.winRate) }}）</span>
                <strong>{{ funnel.wonOrders }}</strong>
              </div>
              <el-progress
                status="success"
                :percentage="calcBarPct(funnel.wonOrders, funnel.totalInquiries)"
                :show-text="false"
              />
            </div>
          </div>

          <div class="first-reply-grid">
            <div class="kpi-card">
              <div class="kpi-label">
                首复中位数 (P50)
              </div>
              <div class="kpi-value">
                {{ formatResponseDuration(funnel.firstResponse.medianSec) }}
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">
                首复 P95 分位
              </div>
              <div class="kpi-value">
                {{ formatResponseDuration(funnel.firstResponse.p95Sec) }}
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">
                首复超时数
              </div>
              <div class="kpi-value" :class="{ 'text-warning': funnel.firstResponse.overdueCount > 0 }">
                {{ funnel.firstResponse.overdueCount }}
              </div>
            </div>
            <div
              class="kpi-card clickable-card"
              @click="openDrilldown('当前尚未首复有效询盘', ANALYTICS_DRILLDOWN_METRIC.FUNNEL_UNREPLIED)"
            >
              <div class="kpi-label">
                当前尚未首复数
              </div>
              <div class="kpi-value" :class="{ 'text-danger': funnel.firstResponse.unrepliedCount > 0 }">
                {{ funnel.firstResponse.unrepliedCount }}
              </div>
              <div class="kpi-action">
                点击下钻催办 →
              </div>
            </div>
          </div>
        </div>

        <!-- 双栏来源隔离展示 -->
        <div class="dual-source-grid">
          <div class="source-col">
            <div class="col-header">
              <h4 class="col-title">
                左栏：买家询盘 / 订单可核实主来源（含显式未知分组）
              </h4>
              <el-tag size="small" type="success">
                CRM 归因口径
              </el-tag>
            </div>
            <N1Table
              persist-key="AnalyticsDashboard:buyerSources"
              :columns="buyerSourceColumns"
              :data="funnel.buyerSources"
            >
              <template #action="{ row }">
                <el-button
                  link
                  type="primary"
                  @click="openDrilldown(`来源渠道：${row.label || row.channel}`, ANALYTICS_DRILLDOWN_METRIC.FUNNEL_INQUIRY_VALID, row.channel)"
                >
                  下钻
                </el-button>
              </template>
            </N1Table>
          </div>

          <div class="source-col">
            <div class="col-header">
              <h4 class="col-title">
                右栏：GSC 自然搜索页面聚合表现
              </h4>
              <el-tag size="small" type="warning">
                按授权站点统计，不区分负责人
              </el-tag>
            </div>
            <N1Table
              persist-key="AnalyticsDashboard:gscMetrics"
              :columns="gscColumns"
              :data="funnel.gscMetrics"
            >
              <template #ctr="{ row }">
                {{ formatAnalyticsPercent(row.ctr) }}
              </template>
            </N1Table>
          </div>
        </div>
      </template>
    </el-card>

    <!-- 面板 3：履约与资金毛利（本位币统一口径，毛利卡片受权限控制） -->
    <el-card v-loading="loading" class="table-card panel-card">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">
            三、履约与资金毛利（订单按本位币，应收按计划币种筛选：{{ finance?.baseCurrency || '-' }}）
          </h3>
          <span class="panel-sub">历史订单与核销锁定下单/入账汇率不可变；同步标明标准 SKU 与 OEM 非标占比</span>
        </div>
      </div>

      <template v-if="finance">
        <div class="metric-grid grid-5">
          <div
            class="kpi-card clickable-card"
            @click="openDrilldown('销售成交订单', ANALYTICS_DRILLDOWN_METRIC.FINANCE_ORDER)"
          >
            <div class="kpi-label">
              订单成交总额（{{ finance.orderCount }} 单）
            </div>
            <div class="kpi-value">
              {{ formatMoney(finance.totalOrderBaseAmount, finance.baseCurrency) }}
            </div>
            <div class="kpi-sub">
              标准 SKU: {{ formatMoney(finance.standardSkuBaseAmount, finance.baseCurrency) }} |
              OEM: {{ formatMoney(finance.customOemBaseAmount, finance.baseCurrency) }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">
              已实际交付金额
            </div>
            <div class="kpi-value">
              {{ formatMoney(finance.deliveredBaseAmount, finance.baseCurrency) }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-label">
              已到账实收净额
            </div>
            <div class="kpi-value text-success">
              {{ formatMoney(finance.netReceivedBaseAmount, finance.baseCurrency) }}
            </div>
          </div>

          <div
            class="kpi-card clickable-card"
            @click="openDrilldown('已逾期应收计划', ANALYTICS_DRILLDOWN_METRIC.FINANCE_RECEIVABLE_OVERDUE)"
          >
            <div class="kpi-label">
              到期未收 / 已逾期应收
            </div>
            <div class="kpi-value" :class="{ 'text-danger': finance.receivableOverdueBaseAmount > 0 }">
              {{ formatMoney(finance.receivableDueBaseAmount, finance.baseCurrency) }}
            </div>
            <div class="kpi-sub">
              其中已逾期：{{ formatMoney(finance.receivableOverdueBaseAmount, finance.baseCurrency) }}
            </div>
          </div>

          <div
            class="kpi-card clickable-card"
            @click="openDrilldown('订单退款支出', ANALYTICS_DRILLDOWN_METRIC.FINANCE_REFUND)"
          >
            <div class="kpi-label">
              累计退款总额
            </div>
            <div class="kpi-value" :class="{ 'text-warning': finance.refundBaseAmount > 0 }">
              {{ formatMoney(finance.refundBaseAmount, finance.baseCurrency) }}
            </div>
            <div class="kpi-action">
              点击下钻核查 →
            </div>
          </div>
        </div>

        <!-- 成本与毛利受控卡片 -->
        <div
          v-if="canViewProfit && isFinanceProfitAvailable(finance)"
          v-hasPermi="['order:cost:query', 'analytics:profit:query']"
          class="profit-panel"
        >
          <div class="profit-header">
            <span class="profit-title">受控成本与毛利核算（需 order:cost:query / analytics:profit:query）</span>
            <el-tag size="small" type="warning">
              成本完整率：{{ formatAnalyticsPercent(finance.costCompletenessRate) }}
              （{{ finance.costCompleteOrderCount ?? '-' }} / {{ finance.orderCount }} 单）
            </el-tag>
          </div>
          <div class="metric-grid grid-4" style="margin-top: 10px">
            <div class="kpi-card">
              <div class="kpi-label">
                预估毛利额
              </div>
              <div class="kpi-value text-success">
                {{ formatMoney(finance.estimatedProfitBaseAmount, finance.baseCurrency) }}
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">
                预估毛利率
              </div>
              <div class="kpi-value">
                {{ formatAnalyticsPercent(finance.estimatedMarginRate) }}
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">
                已确认成本 / 预估成本
              </div>
              <div class="kpi-value kpi-mid">
                {{ formatMoney(finance.confirmedCostBaseAmount, finance.baseCurrency) }} /
                {{ formatMoney(finance.estimatedCostBaseAmount, finance.baseCurrency) }}
              </div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">
                成本完整率（防漏录虚高）
              </div>
              <el-progress
                :percentage="normalizePct(finance.costCompletenessRate)"
                style="margin-top: 8px"
              />
              <div class="kpi-sub">
                已确认成本占比：{{ formatAnalyticsPercent(finance.confirmedCostRatio) }}
              </div>
            </div>
          </div>
        </div>
        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          style="margin-top: 12px"
          title="成本与毛利卡片受权限隔离保护，仅向具备 order:cost:query 或 analytics:profit:query 权限的角色展示。"
        />
      </template>
    </el-card>

    <!-- 面板 4：售后与复购归因三口径对比 -->
    <el-card v-loading="loading" class="table-card panel-card">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">
            四、售后与复购归因三口径对比
          </h3>
          <span class="panel-sub">严格区分推荐直接复购、有推荐历史自然复购与纯自然复购，禁止混算推荐归因</span>
        </div>
      </div>

      <template v-if="lifecycle">
        <div class="metric-grid grid-4">
          <div class="kpi-card">
            <div class="kpi-label">
              待回访售后任务
            </div>
            <div class="kpi-value">
              {{ lifecycle.afterSales.pendingCallbackCount }}
            </div>
          </div>
          <div
            class="kpi-card clickable-card"
            @click="openDrilldown('未关闭售后问题', ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_AFTER_SALES_OPEN)"
          >
            <div class="kpi-label">
              未关闭售后问题
            </div>
            <div class="kpi-value" :class="{ 'text-danger': lifecycle.afterSales.openIssueCount > 0 }">
              {{ lifecycle.afterSales.openIssueCount }}
            </div>
            <div class="kpi-action">
              点击下钻处理 →
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">
              问题平均解决时长 / 关闭率
            </div>
            <div class="kpi-value kpi-mid">
              {{ lifecycle.afterSales.avgResolveHours == null ? '-' : `${lifecycle.afterSales.avgResolveHours.toFixed(1)}h` }}
              / {{ formatAnalyticsPercent(lifecycle.afterSales.closeRate) }}
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">
              复购触达与买家回复率
            </div>
            <div class="kpi-value kpi-mid">
              触达 {{ lifecycle.repurchase.manualTouchCount }} / 到期 {{ lifecycle.repurchase.dueTaskCount }}
            </div>
            <div class="kpi-sub">
              买家回复：{{ lifecycle.repurchase.buyerReplyCount }}（{{ formatAnalyticsPercent(lifecycle.repurchase.buyerReplyRate) }}）
            </div>
          </div>
        </div>

        <!-- 三口径并列对比 -->
        <div class="attribution-grid">
          <div
            class="attr-card clickable-card"
            @click="openDrilldown('推荐直接促成复购', ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_REPURCHASE_DIRECT)"
          >
            <div class="attr-head">
              <span>口径 1：推荐直接促成复购</span>
              <el-tag type="success" size="small">
                attribution_kind = 1
              </el-tag>
            </div>
            <div class="attr-count">
              {{ lifecycle.repurchase.directRepurchaseCount }} 单
            </div>
            <div class="attr-amount">
              本位币成交：{{ formatMoney(lifecycle.repurchase.directRepurchaseBaseAmount, finance?.baseCurrency) }}
            </div>
            <div class="kpi-action">
              下钻核查推荐记录与新商机 →
            </div>
          </div>

          <div
            class="attr-card clickable-card"
            @click="openDrilldown('有推荐历史自然复购', ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_REPURCHASE_ASSISTED_ORGANIC)"
          >
            <div class="attr-head">
              <span>口径 2：有推荐历史自然复购</span>
              <el-tag type="warning" size="small">
                attribution_kind = 2
              </el-tag>
            </div>
            <div class="attr-count">
              {{ lifecycle.repurchase.historicalAssistedNaturalCount }} 单
            </div>
            <div class="attr-amount">
              本位币成交：{{ formatMoney(lifecycle.repurchase.historicalAssistedNaturalBaseAmount, finance?.baseCurrency) }}
            </div>
            <div class="kpi-action">
              下钻核查历史触达与原订单 →
            </div>
          </div>

          <div
            class="attr-card clickable-card"
            @click="openDrilldown('纯自然复购（无推荐）', ANALYTICS_DRILLDOWN_METRIC.LIFECYCLE_REPURCHASE_PURE_ORGANIC)"
          >
            <div class="attr-head">
              <span>口径 3：纯自然复购（无推荐）</span>
              <el-tag type="info" size="small">
                attribution_kind = 3
              </el-tag>
            </div>
            <div class="attr-count">
              {{ lifecycle.repurchase.pureOrganicRepurchaseCount }} 单
            </div>
            <div class="attr-amount">
              本位币成交：{{ formatMoney(lifecycle.repurchase.pureOrganicRepurchaseBaseAmount, finance?.baseCurrency) }}
            </div>
            <div class="kpi-action">
              下钻核查自然复购明细 →
            </div>
          </div>
        </div>
      </template>
    </el-card>

    <!-- 快照重算弹窗 -->
    <el-dialog
      v-model="rebuildVisible"
      title="手工触发日聚合快照重算"
      width="440px"
      destroy-on-close
    >
      <el-form label-width="96px">
        <el-form-item label="重算区间">
          <el-date-picker
            v-model="rebuildDateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            style="width: 100%"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="rebuildVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="rebuilding" @click="submitRebuild">
          执行重算
        </el-button>
      </template>
    </el-dialog>

    <AnalyticsDrilldownDrawer ref="drilldownRef" />
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import type {
  AnalyticsDrilldownMetricKey,
  AnalyticsFinanceVO,
  AnalyticsFunnelVO,
  AnalyticsLifecycleVO,
  AnalyticsOpsHealthVO,
  AnalyticsQueryParam,
} from '@/api/analytics/dashboard'
import {
  ANALYTICS_DRILLDOWN_METRIC,
  ANALYTICS_TIMEZONE_OPTIONS,
  formatAnalyticsPercent,
  formatResponseDuration,
  getAnalyticsFinanceApi,
  getAnalyticsFunnelApi,
  getAnalyticsLifecycleApi,
  getAnalyticsOpsHealthApi,
  hasAnalyticsProfitAccess,
  isFinanceProfitAvailable,
  rebuildAnalyticsSnapshotsApi,
} from '@/api/analytics/dashboard'
import type { CmsSiteVO } from '@/api/cms/site'
import { getSitePageApi } from '@/api/cms/site'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'
import AnalyticsDrilldownDrawer from '@/views/analytics/dashboard/components/AnalyticsDrilldownDrawer.vue'

defineOptions({ name: 'AnalyticsDashboard' })

const router = useRouter()
const authStore = useAuthStore()
const canViewProfit = computed(() => hasAnalyticsProfitAccess(authStore.permissions))

const loading = ref(false)
const sites = ref<CmsSiteVO[]>([])

const opsHealth = ref<AnalyticsOpsHealthVO | null>(null)
const funnel = ref<AnalyticsFunnelVO | null>(null)
const finance = ref<AnalyticsFinanceVO | null>(null)
const lifecycle = ref<AnalyticsLifecycleVO | null>(null)

const filterForm = reactive({
  dateRange: [] as string[],
  timezone: 'Asia/Shanghai',
  reportCurrency: 'USD',
  siteIds: [] as string[],
})

const rebuildVisible = ref(false)
const rebuilding = ref(false)
const rebuildDateRange = ref<string[]>([])
const drilldownRef = ref<InstanceType<typeof AnalyticsDrilldownDrawer>>()

const buyerSourceColumns: N1TableColumn[] = [
  { field: 'label', title: '可核实渠道', minWidth: 120 },
  { field: 'inquiryCount', title: '总询盘', width: 80, align: 'right' },
  { field: 'validInquiryCount', title: '有效询盘', width: 85, align: 'right' },
  { field: 'wonOrderCount', title: '成交单', width: 80, align: 'right' },
  { field: 'action', title: '下钻', width: 70, fixed: 'right', slot: 'action' },
]

const gscColumns: N1TableColumn[] = [
  { field: 'siteName', title: '站点', minWidth: 110 },
  { field: 'pagePath', title: '页面路径', minWidth: 130 },
  { field: 'impressions', title: '曝光', width: 85, align: 'right' },
  { field: 'clicks', title: '点击', width: 80, align: 'right' },
  { field: 'ctr', title: 'CTR', width: 80, align: 'right', slot: 'ctr' },
]

onMounted(async () => {
  initDefaultDates()
  await loadSites()
  await loadAllPanels()
})

function initDefaultDates(): void {
  const end = new Date()
  const start = new Date(end.getTime() - 29 * 24 * 3600 * 1000)
  const fmt = (d: Date): string => d.toISOString().slice(0, 10)
  filterForm.dateRange = [fmt(start), fmt(end)]
}

function buildQueryParams(): AnalyticsQueryParam {
  return {
    startDate: filterForm.dateRange[0] || undefined,
    endDate: filterForm.dateRange[1] || undefined,
    timezone: filterForm.timezone,
    reportCurrency: filterForm.reportCurrency.trim().toUpperCase(),
    siteIds: filterForm.siteIds.length > 0 ? filterForm.siteIds : undefined,
  }
}

async function loadSites(): Promise<void> {
  try {
    const page = await getSitePageApi({ pageNo: 1, pageSize: 100 })
    sites.value = page.list
  }
  catch {
    sites.value = []
  }
}

async function loadAllPanels(): Promise<void> {
  loading.value = true
  const params = buildQueryParams()
  try {
    const [opsData, funnelData, financeData, lifecycleData] = await Promise.all([
      getAnalyticsOpsHealthApi(params),
      getAnalyticsFunnelApi(params),
      getAnalyticsFinanceApi(params),
      getAnalyticsLifecycleApi(params),
    ])
    opsHealth.value = opsData
    funnel.value = funnelData
    finance.value = financeData
    lifecycle.value = lifecycleData
  }
  finally {
    loading.value = false
  }
}

function handleReset(): void {
  initDefaultDates()
  filterForm.timezone = 'Asia/Shanghai'
  filterForm.reportCurrency = 'USD'
  filterForm.siteIds = []
  loadAllPanels()
}

function openDrilldown(
  title: string,
  metricKey: AnalyticsDrilldownMetricKey,
  sourceChannel?: string,
): void {
  drilldownRef.value?.open({
    title,
    metricKey,
    filters: buildQueryParams(),
    sourceChannel,
  })
}

function openRebuildDialog(): void {
  rebuildDateRange.value = [...filterForm.dateRange]
  rebuildVisible.value = true
}

async function submitRebuild(): Promise<void> {
  if (!rebuildDateRange.value[0] || !rebuildDateRange.value[1]) {
    ElMessage.warning('请选择需要重算的起止日期')
    return
  }
  rebuilding.value = true
  try {
    const res = await rebuildAnalyticsSnapshotsApi({
      startDate: rebuildDateRange.value[0],
      endDate: rebuildDateRange.value[1],
      siteIds: filterForm.siteIds.length > 0 ? filterForm.siteIds : undefined,
    })
    ElMessage.success(res.message || '快照重算任务已触发')
    rebuildVisible.value = false
    await loadAllPanels()
  }
  finally {
    rebuilding.value = false
  }
}

function goToModule(name: string): void {
  router.push({ name }).catch(() => undefined)
}

function formatMetaTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '-'
  }
  if (typeof value === 'number') {
    return formatDateTime(value)
  }
  return String(value)
}

function formatMoney(amount: number | null | undefined, currency = ''): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return '-'
  }
  const formatted = Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return currency ? `${currency} ${formatted}` : formatted
}

function calcBarPct(part: number, totalCount: number): number {
  if (!totalCount || totalCount <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, Math.round((part / totalCount) * 100)))
}

function normalizePct(rate: number | null | undefined): number {
  if (rate == null || Number.isNaN(Number(rate))) {
    return 0
  }
  const num = Number(rate)
  const pct = Math.abs(num) <= 1 ? num * 100 : num
  return Math.min(100, Math.max(0, Math.round(pct)))
}
</script>

<style scoped>
.meta-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.meta-tip {
  font-size: 12px;
  color: var(--n1-text-3);
}

.panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.panel-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.panel-sub {
  font-size: 12px;
  color: var(--n1-text-2);
}

.panel-links {
  display: flex;
  gap: 8px;
}

.metric-grid {
  display: grid;
  gap: 12px;
}

.grid-6 {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

.grid-5 {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.grid-4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.kpi-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.clickable-card {
  cursor: pointer;
  transition: border-color 0.2s, background-color 0.2s;
}

.clickable-card:hover {
  border-color: var(--n1-color-primary);
  background: var(--n1-fill-hover);
}

.kpi-label {
  font-size: 12px;
  color: var(--n1-text-2);
}

.kpi-value {
  font-size: 22px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.kpi-mid {
  font-size: 16px;
}

.kpi-time {
  font-size: 15px;
}

.kpi-sub,
.kpi-action {
  font-size: 12px;
  color: var(--n1-text-3);
}

.kpi-action {
  color: var(--n1-color-primary);
}

.text-danger {
  color: var(--el-color-danger);
}

.text-warning {
  color: var(--el-color-warning);
}

.text-success {
  color: var(--el-color-success);
}

.funnel-layout {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 14px;
  margin-bottom: 14px;
}

.funnel-steps {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.funnel-step {
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.step-meta {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 13px;
  color: var(--n1-text-1);
}

.first-reply-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.dual-source-grid {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  gap: 14px;
}

.source-col {
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
}

.col-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.col-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.profit-panel {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-fill-hover);
}

.profit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.profit-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.attribution-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 12px;
}

.attr-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.attr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.attr-count {
  font-size: 22px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.attr-amount {
  font-size: 13px;
  color: var(--n1-text-2);
}

@media (max-width: 1200px) {
  .grid-6,
  .grid-5 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .funnel-layout,
  .dual-source-grid,
  .attribution-grid {
    grid-template-columns: 1fr;
  }
}
</style>
