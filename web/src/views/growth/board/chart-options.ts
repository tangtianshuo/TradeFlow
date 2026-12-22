/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板五类图表 option 组装纯函数（jsdom 无 canvas，单测主战场；mark 规格统一见设计 §7.5：
 * 柱 barMaxWidth 24、堆叠段 panel 色描边、合计线 accent 2px + 端点 8px 圆点、hairline 网格禁虚线）
 */
import type { EChartsCoreOption } from 'echarts/core'

import type {
  BoardAwardTrendVO,
  BoardBuyerTopItemVO,
  BoardCategoryRankItemVO,
  BoardCurrencyAmountItemVO,
  BoardHeatmapVO,
  BoardMonthlyTrendVO,
} from '@/api/growth/board'
import { boardSourceSlot, categoryLabel, formatBoardMoney } from '@/api/growth/board'
import type { BoardThemeColors } from '@/composables/use-board-chart'

/** 通用 tooltip（底 fill、边 border、文 text-1；axis 触发一次列全系列，值为主系列名为次） */
function boardTooltip(tc: BoardThemeColors, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    backgroundColor: tc.fill,
    borderColor: tc.border,
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: tc.text1, fontSize: 12 },
    confine: true,
    ...extra,
  }
}

/** hairline 网格（1px 实线，禁虚线） */
function boardGrid(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { top: 12, left: 8, right: 16, bottom: 4, containLabel: true, ...overrides }
}

/** 轴刻度 / 分割线统一 chrome */
function boardAxisLabel(tc: BoardThemeColors): Record<string, unknown> {
  return { color: tc.text3, fontSize: 11 }
}

/** 条数中文紧凑（轴刻度用） */
function compactCount(value: number): string {
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1)} 万`
  }
  return String(value)
}

/** 品类维度键 → 展示标签（词典未命中回退原码；无码未分组桶显示「未分组」） */
export function dimKeyLabel(dimKey: string): string {
  const idx = dimKey.indexOf(':')
  if (idx <= 0) {
    return dimKey
  }
  const scheme = dimKey.slice(0, idx)
  const division = dimKey.slice(idx + 1)
  if (division === 'RAW') {
    return scheme === 'NONE' ? '未分组' : `${scheme} 未分组`
  }
  return categoryLabel(scheme, division)
}

/**
 * C1 月度发标趋势：堆叠柱 × 市场 + 同轴合计线（不用堆叠面积图——中层系列无共同基线难读；
 * 来源→槽位固定映射色随实体不随排名；合计线与堆叠柱同单位单轴合法）
 */
export function buildTrendOption(trend: BoardMonthlyTrendVO, tc: BoardThemeColors): EChartsCoreOption {
  const hasMulti = trend.series.length > 1
  const barSeries = trend.series.map(s => ({
    name: s.label,
    type: 'bar',
    stack: 'process',
    barMaxWidth: 24,
    // 堆叠段与相邻柱间 surface gap：panel 色描边（canvas 实现的分段留白，禁描边另色）
    itemStyle: { borderColor: tc.panel, borderWidth: 2 },
    color: tc.series[boardSourceSlot(s.sourceCode) - 1] ?? tc.series[0],
    emphasis: { focus: 'series' },
    data: s.values,
  }))
  const totalSeries = {
    name: '合计',
    type: 'line',
    z: 5,
    data: trend.total,
    showSymbol: false,
    symbol: 'circle',
    lineStyle: { width: 2, color: tc.accent },
    itemStyle: { color: tc.accent },
    // 直接标签只标端点（§7.5 禁逐点标数）
    endLabel: {
      show: true,
      formatter: (p: { value: number }) => compactCount(p.value),
      color: tc.text2,
      fontSize: 11,
    },
    markPoint: trend.total.length > 0
      ? {
        silent: true,
        symbol: 'circle',
        symbolSize: 8,
        label: { show: false },
        // 端点 8px 圆点 + 面板色 2px ring（ECharts 合法标记类型仅 min/max/average/median，
        // 'end' 不产生坐标整项失效，端点以末月索引坐标定位）
        itemStyle: { color: tc.accent, borderColor: tc.panel, borderWidth: 2 },
        data: [{ coord: [trend.total.length - 1, trend.total[trend.total.length - 1]] }],
      }
      : undefined,
  }
  return {
    tooltip: boardTooltip(tc, { trigger: 'axis', axisPointer: { type: 'shadow' } }),
    legend: hasMulti
      ? { top: 0, textStyle: { color: tc.text2, fontSize: 11 }, itemWidth: 12, itemHeight: 8, icon: 'circle' }
      : undefined,
    grid: boardGrid({ top: hasMulti ? 30 : 12, right: 44 }),
    xAxis: {
      type: 'category',
      data: trend.months,
      axisLine: { lineStyle: { color: tc.axis } },
      axisTick: { show: false },
      axisLabel: boardAxisLabel(tc),
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: tc.grid } },
      axisLabel: { ...boardAxisLabel(tc), formatter: compactCount },
    },
    series: [...barSeries, totalSeries],
  }
}

/** C2 品类排行：横向条形（全条 slot-1 单色）；环比徽标随 y 轴类目富文本同行渲染（不进第二轴，恒带 ↑↓ 图标字符） */
export function buildRankOption(items: BoardCategoryRankItemVO[], tc: BoardThemeColors): EChartsCoreOption {
  return {
    tooltip: boardTooltip(tc, {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value: number) => `${formatCountText(value)} 条流程`,
    }),
    grid: boardGrid({ top: 8, right: 56, left: 8 }),
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: tc.grid } },
      axisLabel: { ...boardAxisLabel(tc), formatter: compactCount },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: items.map(i => dimKeyLabel(i.dimKey)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        fontSize: 12,
        formatter: (label: string, idx: number) => {
          const mom = items[idx]?.mom
          const badge = momBadge(mom)
          const name = label.length > 7 ? label.slice(0, 6) + '…' : label
          return badge ? `{name|${name}} ${badge}` : `{name|${name}}`
        },
        rich: {
          name: { color: tc.text2, fontSize: 12, width: 88, overflow: 'truncate' },
          up: { color: tc.up, fontSize: 11, align: 'left' },
          down: { color: tc.down, fontSize: 11, align: 'left' },
          flat: { color: tc.text3, fontSize: 11, align: 'left' },
        },
      },
    },
    series: [{
      type: 'bar',
      barMaxWidth: 18,
      color: tc.series[0],
      data: items.map(i => i.processCount),
      // 条端单数值标签
      label: {
        show: true,
        position: 'right',
        color: tc.text2,
        fontSize: 11,
        formatter: (p: { value: number }) => formatCountText(p.value),
      },
    }],
  }
}

/** 环比徽标富文本片段（prev=0 → dir='none' 显「—」；恒带 ↑↓ 图标字符不作色彩单通道） */
function momBadge(mom: { pct: number | null, dir: 'up' | 'down' | 'none' } | undefined): string {
  if (!mom || mom.dir === 'none' || mom.pct == null) {
    return '{flat|—}'
  }
  const pctText = `${(Math.abs(mom.pct) * 100).toFixed(0)}%`
  return mom.dir === 'up' ? `{up|↑ ${pctText}}` : `{down|↓ ${pctText}}`
}

/** C3 品类 × 市场热力：teal 顺序色阶（值大=亮）；默认行内占比模式，零值画空（tooltip 明示无记录） */
export function buildHeatmapOption(
  heat: BoardHeatmapVO,
  tc: BoardThemeColors,
  mode: 'rowShare' | 'absolute',
): EChartsCoreOption {
  const cells = heat.cells
    .map(c => [
      heat.cols.findIndex(col => col.code === c.colCode),
      heat.rows.findIndex(r => r.key === c.rowKey),
      mode === 'rowShare' ? c.rowShare : c.count,
    ])
    .filter(cell => cell[0] >= 0 && cell[1] >= 0 && Number(cell[2]) > 0)
  const maxVal = Math.max(...cells.map(c => Number(c[2])), 0)
  return {
    tooltip: boardTooltip(tc, {
      trigger: 'item',
      formatter: (p: { data: number[] }) => {
        const col = heat.cols[p.data[0]]
        const row = heat.rows[p.data[1]]
        const value = p.data[2]
        const share = heat.cells.find(c => c.colCode === col?.code && c.rowKey === row?.key)?.rowShare
        const shareText = share != null ? ` · 行内占比 ${(share * 100).toFixed(1)}%` : ''
        return `${row ? dimKeyLabel(row.key) : ''} · ${col ? `${col.label}（${col.countryLabel}）` : ''}<br/>流程 ${formatCountText(value)} 条${shareText}`
      },
    }),
    grid: boardGrid({ top: 8, bottom: 44 }),
    xAxis: {
      type: 'category',
      data: heat.cols.map(c => `${c.label} ${c.countryLabel}`),
      splitArea: { show: false },
      axisLine: { lineStyle: { color: tc.axis } },
      axisTick: { show: false },
      axisLabel: boardAxisLabel(tc),
    },
    yAxis: {
      type: 'category',
      data: heat.rows.map(r => dimKeyLabel(r.label ?? r.key)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tc.text2, fontSize: 12 },
    },
    visualMap: {
      show: true,
      orient: 'horizontal',
      bottom: 0,
      left: 'center',
      min: 0,
      max: Math.max(maxVal, mode === 'rowShare' ? 1 : 1),
      calculable: false,
      itemWidth: 12,
      itemHeight: 60,
      inRange: { color: tc.seq },
      textStyle: { color: tc.text3, fontSize: 10 },
    },
    series: [{
      type: 'heatmap',
      data: cells,
      itemStyle: { borderColor: tc.panel, borderWidth: 2 },
    }],
  }
}

/** C4 买方 Top：横向条形 Top 8 slot-1 单色；长名截断 + tooltip 全名 */
export function buildBuyerOption(items: BoardBuyerTopItemVO[], tc: BoardThemeColors): EChartsCoreOption {
  const clip = (name: string) => (name.length > 14 ? `${name.slice(0, 13)}…` : name)
  return {
    tooltip: boardTooltip(tc, {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: { dataIndex: number, value: number }[]) => {
        const p = ps[0]
        // y 轴类目是截断名：tooltip 依 dataIndex 回取原名（§7.2 长名截断 + tooltip 全名）
        const item = items[p.dataIndex]
        return `${item?.name ?? ''}<br/>流程 ${formatCountText(p.value)} 条`
      },
    }),
    grid: boardGrid({ top: 8, right: 56 }),
    xAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: tc.grid } },
      axisLabel: { ...boardAxisLabel(tc), formatter: compactCount },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: items.map(i => clip(i.name)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: tc.text2, fontSize: 12 },
    },
    series: [{
      type: 'bar',
      barMaxWidth: 18,
      color: tc.series[0],
      data: items.map(i => i.processCount),
      label: {
        show: true,
        position: 'right',
        color: tc.text2,
        fontSize: 11,
        formatter: (p: { value: number }) => formatCountText(p.value),
      },
    }],
  }
}

/** C5 授标金额按币种：一币种一柱独立标值（绝不跨币种累加就是这张图的存在意义；轴不做对数） */
export function buildCurrencyOption(items: BoardCurrencyAmountItemVO[], tc: BoardThemeColors): EChartsCoreOption {

  return {
    tooltip: boardTooltip(tc, {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: { dataIndex: number, value: number }[]) => {
        const p = ps[0]
        const item = items[p.dataIndex]
        // 缺失率 null = 分母 0 无从计算，显「—」不造 0%（防误读）
        const missing = item
          ? (item.missingPct == null ? ' · 金额缺失 — 未计入' : ` · 金额缺失 ${(item.missingPct * 100).toFixed(1)}% 未计入`)
          : ''
        return `${item?.currency ?? ''} ${formatCountText(item?.awardCount ?? 0)} 条授标<br/>金额 ${p.value.toLocaleString('en-US')}${missing}`
      },
    }),
    grid: boardGrid({ top: 28, right: 16 }),
    xAxis: {
      type: 'category',
      data: items.map(i => i.currency),
      axisLine: { lineStyle: { color: tc.axis } },
      axisTick: { show: false },
      axisLabel: { ...boardAxisLabel(tc), color: tc.text2 },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: tc.grid } },
      axisLabel: { ...boardAxisLabel(tc), formatter: (value: number) => formatBoardMoney(null, value) },
    },
    series: [{
      type: 'bar',
      barMaxWidth: 32,
      color: tc.series[0],
      data: items.map(i => i.amount),
      // 柱端各自标值（`EUR 12.3M`），币种间不可比也各自可读
      label: {
        show: true,
        position: 'top',
        color: tc.text2,
        fontSize: 11,
        formatter: (p: { dataIndex: number, value: number }) =>
          formatBoardMoney(items[p.dataIndex]?.currency ?? '', p.value),
      },
    }],
  }
}

/** 授标 KPI 卡内迷你授标趋势（awardTrend 全来源口径的 sparkline；无轴无图例） */
export function buildAwardSparkOption(trend: BoardAwardTrendVO, tc: BoardThemeColors): EChartsCoreOption {
  return {
    grid: { top: 4, left: 0, right: 0, bottom: 0 },
    xAxis: { type: 'category', show: false, data: trend.months },
    yAxis: { type: 'value', show: false },
    series: [{
      type: 'line',
      data: trend.values,
      showSymbol: false,
      smooth: true,
      lineStyle: { width: 1.5, color: tc.accent },
      areaStyle: { color: tc.accentBg },
    }],
  }
}

/** 条数中文紧凑（formatter 内局部复用，避免与 api 层格式化函数循环依赖） */
function formatCountText(value: number): string {
  if (value == null || Number.isNaN(Number(value))) {
    return '—'
  }
  return compactCount(Number(value))
}
