<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C1 月度发标趋势卡（堆叠柱 × 市场 + 同轴合计线；授标序列不在此——全来源口径见 KPI 卡）
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        月度发标趋势
      </h3>
      <span v-if="trend.series.length > 1" class="board-panel__badge">
        {{ trend.series.length }} 个来源堆叠
      </span>
    </header>
    <div class="board-panel__body">
      <BoardEmpty v-if="isEmpty" text="该时间窗内无发标记录" />
      <div v-else :ref="bindEl" class="board-chart" />
    </div>
    <footer class="board-panel__note">
      按采购日期归月 · 来源全窗口缺日期 {{ pct }} 未计入<template v-if="trend.series.length">
        · 来源随筛选联动
      </template>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'

import type { BoardMonthlyTrendVO } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildTrendOption } from '../chart-options'
import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardTrend' })

const props = defineProps<{
  trend: BoardMonthlyTrendVO
}>()

const isEmpty = computed(
  () => props.trend.series.length === 0 || props.trend.total.every(v => v === 0),
)

const pct = computed(() => (props.trend.excludedNoDate.pct == null ? '—' : `${(props.trend.excludedNoDate.pct * 100).toFixed(1)}%`))

const { refresh, bindEl } = useBoardChart(tc => buildTrendOption(props.trend, tc))

watch(() => props.trend, () => refresh(), { deep: true })
</script>

<style scoped>
.board-chart {
  width: 100%;
  height: 100%;
}
</style>
