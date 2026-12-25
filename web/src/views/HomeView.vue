<!--
 * 作者: Harley-xk
 * 创建: 2026-12-14
 *
 * 描述: 工作台首页：工作台（按权限过滤的业务快捷入口）与经营看板（复用 AnalyticsDashboard）经 el-switch 切换，偏好持久化本地
-->
<script setup lang="ts">
import {
  ChatDotRound,
  Goods,
  MagicStick,
  Message,
  Monitor,
  OfficeBuilding,
  Shop,
  Tickets,
  TrendCharts,
  Van,
} from '@element-plus/icons-vue'
import { computed, ref, watch } from 'vue'
import type { Component } from 'vue'
import { useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import AnalyticsDashboard from '@/views/analytics/dashboard/index.vue'

defineOptions({ name: 'Home' })

/** 视图偏好存储键（切换结果本地记忆，下次进入恢复） */
const VIEW_STORAGE_KEY = 'N1_HOME_VIEW'

const router = useRouter()
const authStore = useAuthStore()

/** 快捷入口清单：permission 缺省 = 仅需登录，无权限的入口自动隐藏（与菜单过滤同语义） */
interface HomeEntry {
  title: string
  desc: string
  path: string
  icon: Component
  permission?: string
}

const entries: HomeEntry[] = [
  { title: '销售工作台', desc: '今日询盘与待跟进', path: '/crm/workbench', icon: TrendCharts, permission: 'crm:inquiry:query' },
  { title: '询盘管理', desc: '询盘受理与分单', path: '/crm/inquiry', icon: ChatDotRound, permission: 'crm:inquiry:query' },
  { title: '客户与商机', desc: '客户档案与商机推进', path: '/crm/account', icon: OfficeBuilding, permission: 'crm:account:query' },
  { title: '报价管理', desc: '报价单编制与发送', path: '/order/quote', icon: Tickets, permission: 'order:quote:query' },
  { title: '销售订单履约', desc: '订单确认与交付收款', path: '/order/sales', icon: Van, permission: 'order:order:query' },
  { title: '产品与SKU', desc: '产品档案与多语言', path: '/pim/product', icon: Goods, permission: 'pim:product:query' },
  { title: '站点选品上架', desc: '站点商品与上下架', path: '/pim/site-product', icon: Shop, permission: 'pim:site-product:query' },
  { title: '业务邮件线程', desc: '往来邮件与归站', path: '/mail/thread', icon: Message, permission: 'mail:message:query' },
  { title: '站群运维总览', desc: '独立站健康与解析', path: '/cms/site', icon: Monitor, permission: 'cms:site:query' },
]

/** 按当前用户权限过滤后的可见入口 */
const visibleEntries = computed(() =>
  entries.filter(entry => !entry.permission || authStore.hasPermission(entry.permission)),
)

/** 经营看板视图按数据权限可见（嵌入的看板组件内部还有资金毛利等细粒度权限控制） */
const canViewDashboard = computed(() => authStore.hasPermission('analytics:dashboard:query'))

/** 是否具备向导式新建独立站产品的权限 */
const canCreateProduct = computed(
  () => authStore.hasPermission('pim:product:query') && authStore.hasPermission('pim:product:create'),
)

function startProductWizard(): void {
  void router.push({ path: '/pim/product', query: { action: 'wizard' } })
}

/** 首次切换到看板时才挂载组件（避免进首页即拉看板数据），挂载后保持不销毁 */
const dashboardMounted = ref(false)
const showDashboard = ref(readStoredPreference())

function readStoredPreference(): boolean {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'dashboard'
  }
  catch {
    return false
  }
}

watch(showDashboard, (value) => {
  if (value)
    dashboardMounted.value = true
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, value ? 'dashboard' : 'workspace')
  }
  catch {
    // 存储不可用（隐私模式等）时仅不记忆偏好，切换功能不受影响
  }
}, { immediate: true })

/** 问候语按当前时段区分 */
const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 6)
    return '夜深了'
  if (hour < 12)
    return '早上好'
  if (hour < 18)
    return '下午好'
  return '晚上好'
})

const todayText = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'long',
}).format(new Date())

function openEntry(entry: HomeEntry): void {
  void router.push(entry.path)
}
</script>

<template>
  <div class="page-container home-page">
    <header class="home__header">
      <div>
        <h1 class="home__title">
          {{ greeting }}，{{ authStore.user?.nickname || authStore.user?.username }}
        </h1>
        <p class="home__subtitle">
          {{ todayText }}
        </p>
      </div>
      <el-switch
        v-if="canViewDashboard"
        v-model="showDashboard"
        active-text="看板"
        inactive-text="工作台"
      />
    </header>

    <!-- 工作台视图：向导式快捷操作栏 + 快捷入口网格 -->
    <div v-if="canCreateProduct" v-show="!showDashboard" class="wizard-quick-banner">
      <div class="wizard-quick-banner__info">
        <span class="wizard-quick-banner__icon">
          <el-icon :size="22">
            <MagicStick />
          </el-icon>
        </span>
        <div>
          <div class="wizard-quick-banner__title">
            向导式新增独立站产品
          </div>
          <div class="wizard-quick-banner__desc">
            5 步防呆引导：基础图文 → 动态技术参数表 → 多图与 PDF 规格书 → SKU 变体 → 独立站分类上架与草稿预览
          </div>
        </div>
      </div>
      <el-button type="primary" @click="startProductWizard">
        + 开始新增产品向导
      </el-button>
    </div>

    <div v-show="!showDashboard" class="home-grid">
      <el-card
        v-for="entry in visibleEntries"
        :key="entry.path"
        shadow="hover"
        class="home-card"
        @click="openEntry(entry)"
      >
        <div class="home-card__body">
          <span class="home-card__icon">
            <el-icon :size="22">
              <component :is="entry.icon" />
            </el-icon>
          </span>
          <div class="home-card__text">
            <div class="home-card__title">
              {{ entry.title }}
            </div>
            <div class="home-card__desc">
              {{ entry.desc }}
            </div>
          </div>
        </div>
      </el-card>
    </div>

    <!-- 看板视图：复用经营看板（首次切换才挂载，之后保持状态） -->
    <AnalyticsDashboard v-if="dashboardMounted" v-show="showDashboard" />
  </div>
</template>

<style scoped>
.home__header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 16px;
}

.home__title {
  margin: 0;
  font-size: 22px;
  color: var(--n1-text-1);
}

.home__subtitle {
  margin: 6px 0 0;
  color: var(--n1-text-3);
  font-size: 13px;
}

.wizard-quick-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
  padding: 16px 20px;
  margin-bottom: 14px;
  border-radius: 10px;
  border: 1px solid var(--n1-border);
  background: var(--n1-color-primary-bg-light);
}

.wizard-quick-banner__info {
  display: flex;
  align-items: center;
  gap: 14px;
}

.wizard-quick-banner__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: var(--n1-card-bg);
  color: var(--n1-color-primary);
}

.wizard-quick-banner__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.wizard-quick-banner__desc {
  margin-top: 4px;
  font-size: 13px;
  color: var(--n1-text-2);
}

.home-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
}

.home-card {
  cursor: pointer;
}

.home-card :deep(.el-card__body) {
  padding: 18px;
}

.home-card__body {
  display: flex;
  align-items: center;
  gap: 14px;
}

.home-card__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  color: var(--n1-color-primary);
  background: var(--n1-color-primary-bg-light);
}

.home-card__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.home-card__desc {
  margin-top: 3px;
  font-size: 12px;
  color: var(--n1-text-3);
}
</style>
