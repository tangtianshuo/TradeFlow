import { describe, expect, it } from 'vitest'

import { BOARD_TOKEN_FALLBACK, readBoardThemeColors } from '@/composables/use-board-chart'
import {
  buildAwardSparkOption,
  buildBuyerOption,
  buildCurrencyOption,
  buildHeatmapOption,
  buildRankOption,
  buildTrendOption,
  dimKeyLabel,
} from '@/views/growth/board/chart-options'

/** jsdom 无样式表：readBoardThemeColors 应整体回落兜底常量（§10.2 色板数组来自兜底常量的守护） */
const tc = readBoardThemeColors()

describe('获客看板图表 option 组装纯函数', () => {
  it('C1 趋势：堆叠柱按来源槽位取色 + 合计线，token 缺失时色板来自兜底常量', () => {
    const option = buildTrendOption({
      months: ['2026-01', '2026-02'],
      series: [
        { sourceCode: 'ocp-gb-fts', label: '英国 FTS', values: [10, 20] },
        { sourceCode: 'ocp-de-bmi', label: '德国 BMI', values: [5, 8] },
      ],
      total: [15, 28],
      excludedNoDate: { count: 3, pct: 0.013 },
    }, tc)
    const series = option.series as { type: string, stack?: string, color?: string, data: number[] }[]
    // 堆叠柱系列槽位固定映射：ocp-gb-fts → chart-1，ocp-de-bmi → chart-3（色随实体不随排名）
    expect(series[0].type).toBe('bar')
    expect(series[0].stack).toBe('process')
    expect(series[0].color).toBe(BOARD_TOKEN_FALLBACK.series[0])
    expect(series[1].color).toBe(BOARD_TOKEN_FALLBACK.series[2])
    // 合计线 accent 色 + 端点圆点 markPoint
    const total = series[2]
    expect(total.type).toBe('line')
    expect((total as unknown as { itemStyle: { color: string } }).itemStyle.color).toBe(BOARD_TOKEN_FALLBACK.accent)
    expect(((option as { legend?: object }).legend)).toBeTruthy()
    // 端点圆点以末月坐标定位（ECharts 无 'end' 标记类型，非法值整项不渲染）
    const markPoint = (total as unknown as { markPoint: { data: { coord: [number, number] }[] } }).markPoint
    expect(markPoint.data[0].coord).toEqual([1, 28])
    // 单系列不显示图例（§7.5 图例 ≥2 系列必有）
    const single = buildTrendOption({
      months: ['2026-01'],
      series: [{ sourceCode: 'ocp-gb-fts', label: '英国 FTS', values: [1] }],
      total: [1],
      excludedNoDate: { count: 0, pct: 0 },
    }, tc)
    expect((single as { legend?: object }).legend).toBeUndefined()
  })

  it('C2 品类排行：横向条形单色 slot-1，y 轴标签走词典渲染', () => {
    const option = buildRankOption([
      { dimKey: 'CPV:33', scheme: 'CPV', division: '33', processCount: 120, awardCount: 90, mom: { pct: 0.24, dir: 'up', basis: '近 3 月 vs 前 3 月' } },
      { dimKey: 'NONE:RAW', scheme: 'NONE', division: 'RAW', processCount: 30, awardCount: 0, mom: { pct: null, dir: 'none', basis: '近 3 月 vs 前 3 月' } },
    ], tc)
    const series = option.series as { type: string, color: string, data: number[] }[]
    expect(series[0].type).toBe('bar')
    expect(series[0].color).toBe(BOARD_TOKEN_FALLBACK.series[0])
    expect(series[0].data).toEqual([120, 30])
    expect((option.yAxis as { data: string[] }).data).toEqual(['医疗设备与精密仪器', '未分组'])
  })

  it('C3 热力：零值画空、行内占比与绝对量两档取值、色阶取 seq 兜底', () => {
    const heat = {
      rows: [{ key: 'CPV:33' }],
      cols: [
        { code: 'GB', label: '英国', countryLabel: 'GB' },
        { code: 'DE', label: '德国', countryLabel: 'DE' },
      ],
      cells: [
        { rowKey: 'CPV:33', colCode: 'GB', count: 10, rowShare: 0.4 },
        { rowKey: 'CPV:33', colCode: 'DE', count: 0, rowShare: 0 },
      ],
      mode: 'rowShare' as const,
    }
    const shareOption = buildHeatmapOption(heat, tc, 'rowShare')
    expect((shareOption.series as { data: unknown[] }[])[0].data).toEqual([[0, 0, 0.4]])
    expect(((shareOption.visualMap as { inRange: { color: string[] } }).inRange.color)).toEqual(BOARD_TOKEN_FALLBACK.seq)
    const absOption = buildHeatmapOption(heat, tc, 'absolute')
    expect((absOption.series as { data: unknown[] }[])[0].data).toEqual([[0, 0, 10]])
  })

  it('C4 买方 Top：长名截断轴标签 + tooltip 依 dataIndex 回取全名 + 条形 slot-1 单色', () => {
    const option = buildBuyerOption([
      { name: 'Commission Europeenne Des Longs Noms', processCount: 50, recent3mCount: 12, lastActivityMonth: '2026-11' },
    ], tc)
    expect((option.yAxis as { data: string[] }).data[0]).toContain('…')
    expect((option.series as { color: string }[])[0].color).toBe(BOARD_TOKEN_FALLBACK.series[0])
    // 轴类目是截断名，tooltip 必须显示完整原名（§7.2 长名截断 + tooltip 全名）
    const tooltip = (option as { tooltip: { formatter: (ps: { dataIndex: number, value: number }[]) => string } }).tooltip
    expect(tooltip.formatter([{ dataIndex: 0, value: 50 }])).toContain('Commission Europeenne Des Longs Noms')
    expect(tooltip.formatter([{ dataIndex: 0, value: 50 }])).not.toContain('…')
  })

  it('C5 币种：一币种一柱独立标值，不产生跨币种合计系列', () => {
    const option = buildCurrencyOption([
      { currency: 'EUR', amount: 12300000, awardCount: 5, missingPct: 0.274 },
      { currency: 'GBP', amount: 1200000, awardCount: 3, missingPct: 0.1 },
    ], tc)
    const series = option.series as { type: string, data: number[] }[]
    expect(series).toHaveLength(1)
    expect(series[0].data).toEqual([12300000, 1200000])
    expect((option.xAxis as { data: string[] }).data).toEqual(['EUR', 'GBP'])
  })

  it('授标迷你趋势无轴无图例，accent 面积填充', () => {
    const option = buildAwardSparkOption({ months: ['2026-10', '2026-11'], values: [4, 9] }, tc)
    const series = option.series as { type: string, areaStyle: object }[]
    expect(series[0].type).toBe('line')
    expect(series[0].areaStyle).toBeTruthy()
    expect((option as { legend?: object }).legend).toBeUndefined()
  })

  it('品类维度键标签：词典命中、未分组桶与未知原码回退', () => {
    expect(dimKeyLabel('CPV:33')).toBe('医疗设备与精密仪器')
    expect(dimKeyLabel('NAICS:54')).toBe('专业科技服务')
    expect(dimKeyLabel('NONE:RAW')).toBe('未分组')
    expect(dimKeyLabel('SBD:07')).toBe('SBD 07')
  })
})
