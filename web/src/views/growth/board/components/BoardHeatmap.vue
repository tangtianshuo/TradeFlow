<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C3 品类 × 市场热力卡（teal 顺序色阶值大=亮；默认「行内占比」模式——
  中和德国 61% 规模失衡直接回答「这个品类在哪个市场更活跃」+「绝对量」切换；零值画空）
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        品类 × 市场热力
      </h3>
      <el-radio-group v-model="mode" size="small" class="board-heat__switch">
        <el-radio-button value="rowShare">
          行内占比
        </el-radio-button>
        <el-radio-button value="absolute">
          绝对量
        </el-radio-button>
      </el-radio-group>
    </header>
    <div class="board-panel__body">
      <BoardEmpty v-if="heat.cells.length === 0" text="该时间窗内无热力数据" />
      <div v-else :ref="bindEl" class="board-chart" />
    </div>
    <footer class="board-panel__note">
      零值画空 · 德国源占全量约 61%（规模失衡提示）· 行内占比 = 品类行内归一
    </footer>
  </section>
</template>

<script setup lang="ts">
import type { ECElementEvent } from 'echarts/core'
import { ref, watch } from 'vue'


import type { BoardHeatmapVO } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildHeatmapOption } from '../chart-options'
import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardHeatmap' })

const props = defineProps<{
  heat: BoardHeatmapVO
}>()

const emit = defineEmits<{
  /** 点击热力格钻取（取该品类行代表原码，市场信息作抽屉上下文） */
  drill: [payload: { dimKey: string, colCode?: string }]
}>()

// 默认「行内占比」模式（绝对量下德国单列刷满其余市场不可读）
const mode = ref<'rowShare' | 'absolute'>('rowShare')

const { refresh, chartRef, bindEl } = useBoardChart(tc => buildHeatmapOption(props.heat, tc, mode.value))

watch([() => props.heat, mode], () => refresh(), { deep: true })

// 热力格点击 → 钻取抽屉（品类行取代表原码，市场列作抽屉标题上下文）；绑定随惰性 init 的实例走
watch(chartRef, (chart) => {
  chart?.on('click', (p: ECElementEvent) => {
    const cell = p.data as [number, number, number]
    const row = props.heat.rows[cell[1]]
    const col = props.heat.cols[cell[0]]
    if (row) {
      emit('drill', { dimKey: row.key, colCode: col?.code })
    }
  })
})
</script>

<style scoped>
.board-chart {
  width: 100%;
  height: 100%;
}
.board-heat__switch :deep(.el-radio-button__inner) {
  padding: 3px 10px;
}
</style>
