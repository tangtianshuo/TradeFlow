/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板图表挂载 composable：--n1-board-* token 经 getComputedStyle 读取（带兜底常量）、
 * 容器级 ResizeObserver 跟随（el-scrollbar 唯一滚动容器 + 侧栏收起 / 992px 断点不触发 window resize）、
 * 主题跟随重渲染与卸载 dispose（设计见 docs/增长运营/获客看板设计.md §7.4）
 */
import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import type { ComponentPublicInstance, ShallowRef } from 'vue'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

import { useAppStore } from '@/stores/app'
import { echarts } from '@/views/growth/board/echarts-setup'

/** 图表主题色集合（option 组装纯函数的 tokens 入参形态） */
export interface BoardThemeColors {
  /** 页面画布 */
  bg: string
  /** 图表面板底（堆叠段描边色，段间留白的 canvas 实现） */
  panel: string
  /** tooltip 底 */
  fill: string
  /** tooltip 边框 */
  border: string
  /** 面板内分割 */
  divider: string
  text1: string
  text2: string
  text3: string
  accent: string
  accentBg: string
  /** 网格 hairline（禁虚线） */
  grid: string
  /** 轴线 */
  axis: string
  /** 增量徽标升色 */
  up: string
  upBg: string
  /** 增量徽标降色 */
  down: string
  downBg: string
  /** 健康状态三色 */
  good: string
  warn: string
  bad: string
  /** 系列色 chart-1..8（固定顺序即 CVD 安全机制） */
  series: string[]
  /** 热力顺序色阶 seq-1..7（值大=亮） */
  seq: string[]
}

/** token 兜底常量（与 tokens.css 的 --n1-board-* 同值；jsdom 无样式表或 token 缺失时兜底） */
export const BOARD_TOKEN_FALLBACK: BoardThemeColors = {
  bg: '#0b1118',
  panel: '#121a24',
  fill: '#1a2634',
  border: '#223041',
  divider: '#1a2530',
  text1: '#e9f0f6',
  text2: '#a3b5c5',
  text3: '#71879b',
  accent: '#2dd4bf',
  accentBg: 'rgba(45, 212, 191, 0.12)',
  grid: '#1d2937',
  axis: '#2b3a4a',
  up: '#4ade80',
  upBg: 'rgba(74, 222, 128, 0.12)',
  down: '#f87171',
  downBg: 'rgba(248, 113, 113, 0.12)',
  good: '#34d399',
  warn: '#fbbf24',
  bad: '#f87171',
  series: [
    '#10a394',
    '#e0761f',
    '#4d94f0',
    '#c2930b',
    '#e0559e',
    '#3fae5c',
    '#8f7bf2',
    '#e35d5d',
  ],
  seq: [
    '#2a565e',
    '#1e6f6e',
    '#17877f',
    '#129e91',
    '#10bcaa',
    '#33d2bc',
    '#6fe8d2',
  ],
}

/** 从文档根读取 board token（取不到走兜底，保证 jsdom / SSR 场景不炸） */
export function readBoardThemeColors(): BoardThemeColors {
  const cs = getComputedStyle(document.documentElement)
  const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb
  return {
    bg: v('--n1-board-bg', BOARD_TOKEN_FALLBACK.bg),
    panel: v('--n1-board-panel', BOARD_TOKEN_FALLBACK.panel),
    fill: v('--n1-board-fill', BOARD_TOKEN_FALLBACK.fill),
    border: v('--n1-board-border', BOARD_TOKEN_FALLBACK.border),
    divider: v('--n1-board-divider', BOARD_TOKEN_FALLBACK.divider),
    text1: v('--n1-board-text-1', BOARD_TOKEN_FALLBACK.text1),
    text2: v('--n1-board-text-2', BOARD_TOKEN_FALLBACK.text2),
    text3: v('--n1-board-text-3', BOARD_TOKEN_FALLBACK.text3),
    accent: v('--n1-board-accent', BOARD_TOKEN_FALLBACK.accent),
    accentBg: v('--n1-board-accent-bg', BOARD_TOKEN_FALLBACK.accentBg),
    grid: v('--n1-board-grid', BOARD_TOKEN_FALLBACK.grid),
    axis: v('--n1-board-axis', BOARD_TOKEN_FALLBACK.axis),
    up: v('--n1-board-up', BOARD_TOKEN_FALLBACK.up),
    upBg: v('--n1-board-up-bg', BOARD_TOKEN_FALLBACK.upBg),
    down: v('--n1-board-down', BOARD_TOKEN_FALLBACK.down),
    downBg: v('--n1-board-down-bg', BOARD_TOKEN_FALLBACK.downBg),
    good: v('--n1-board-status-good', BOARD_TOKEN_FALLBACK.good),
    warn: v('--n1-board-status-warn', BOARD_TOKEN_FALLBACK.warn),
    bad: v('--n1-board-status-bad', BOARD_TOKEN_FALLBACK.bad),
    series: BOARD_TOKEN_FALLBACK.series.map((_, i) => v(`--n1-board-chart-${i + 1}`, BOARD_TOKEN_FALLBACK.series[i])),
    seq: BOARD_TOKEN_FALLBACK.seq.map((_, i) => v(`--n1-board-seq-${i + 1}`, BOARD_TOKEN_FALLBACK.seq[i])),
  }
}

/**
 * 图表挂载 composable：build 收 token 返回完整 option，token 或主题变化后 notMerge 全量重渲染。
 * echarts.init 包 try/catch（jsdom 无 canvas 兜底，失败时容器保持空态）；惰性 init——容器可能因
 * 空数据 v-if 分支在数据到达后才挂载，render 时确保实例存在；bindEl 是模板函数 ref
 * （`:ref="bindEl"`，模板会解包普通 ref 对象故不可直接绑定），节点变化即销毁旧实例并重渲染
 * （空态 v-if 切换会卸载旧容器重挂新容器，旧实例持有已脱离 DOM 的死节点，不销毁则 setOption 永远落空）；
 * 渲染验证交 use-board-chart 单测（mock echarts 实例）与浏览器 e2e 的 canvas 断言
 */
export function useBoardChart(build: (tc: BoardThemeColors) => EChartsCoreOption): {
  refresh: () => void
  chartRef: ShallowRef<EChartsType | null>
  bindEl: (node: Element | ComponentPublicInstance | null) => void
} {
  const el = ref<HTMLElement>()
  const chartRef = shallowRef<EChartsType | null>(null)
  let ro: ResizeObserver | null = null

  /** 实例失联（无容器 / 归属其他节点）即销毁重建，防 setOption 渲染到已脱离 DOM 的死实例 */
  function disposeStaleChart(): void {
    if (!chartRef.value) {
      return
    }
    if (!el.value || chartRef.value.getDom() !== el.value) {
      ro?.disconnect()
      ro = null
      chartRef.value.dispose()
      chartRef.value = null
    }
  }

  /** 模板函数 ref：容器挂载记录节点（卸载时置空）；节点变化即销毁旧实例并立即重渲染新容器 */
  function bindEl(node: Element | ComponentPublicInstance | null): void {
    const next = (node as HTMLElement | null) ?? undefined
    if (next === el.value) {
      return
    }
    el.value = next
    disposeStaleChart()
    if (next) {
      render()
    }
  }

  /** 确保实例存在且归属当前容器（init 包 try/catch；jsdom / 极端环境无 canvas 时容器空态兜底） */
  function ensureChart(): boolean {
    disposeStaleChart()
    if (chartRef.value || !el.value) {
      return !!chartRef.value
    }
    try {
      chartRef.value = echarts.init(el.value)
    } catch {
      return false
    }
    if (typeof window.ResizeObserver === 'function') {
      ro = new ResizeObserver(() => chartRef.value?.resize())
      ro.observe(el.value)
    }
    return true
  }

  const render = () => {
    if (ensureChart()) {
      chartRef.value!.setOption(build(readBoardThemeColors()), { notMerge: true })
    }
  }

  const app = useAppStore()

  onMounted(render)

  // 恒定深色下今天是 no-op；保留结构防未来双套分化
  watch(() => app.isDark, () => render())

  onBeforeUnmount(() => {
    ro?.disconnect()
    ro = null
    chartRef.value?.dispose()
    chartRef.value = null
  })

  return { refresh: render, chartRef, bindEl }
}
