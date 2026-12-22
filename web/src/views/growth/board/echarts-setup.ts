/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板 ECharts 按需注册唯一入口（不进 main.ts、不全量引入；路由懒加载使其只进大屏异步 chunk）
 */
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'

// 图型取舍：不注册 PieChart（来源占比用 KPI 卡与条形图承载）、不注册 DataZoom（月份桶 + 页头时间窗
// radio 由服务端重聚合，无需滑动条）、不注册 TitleComponent（标题用 DOM 元素 token 化更自然）
echarts.use([
  BarChart,
  LineChart,
  HeatmapChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
])

export { echarts }
export type { EChartsCoreOption } from 'echarts/core'
