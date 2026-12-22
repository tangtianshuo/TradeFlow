<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C4 买方 Top 卡（横向条形 Top 8 slot-1 单色；长名截断 + tooltip 全名；
  条点击 → 钻取抽屉按买方名检索）
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        买方 Top
      </h3>
    </header>
    <div class="board-panel__body">
      <BoardEmpty v-if="items.length === 0" text="该时间窗内无买方记录" />
      <div v-else :ref="bindEl" class="board-chart" />
    </div>
    <footer class="board-panel__note">
      流程级名称聚合 · 未做实体归并（同名多写未合并）· 占位名已滤
    </footer>
  </section>
</template>

<script setup lang="ts">
import type { ECElementEvent } from 'echarts/core'
import { watch } from 'vue'


import type { BoardBuyerTopItemVO } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildBuyerOption } from '../chart-options'
import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardBuyerTop' })

const props = defineProps<{
  items: BoardBuyerTopItemVO[]
}>()

const emit = defineEmits<{
  /** 点击买方条钻取（买方名填抽屉 keyword） */
  drill: [name: string]
}>()

const { refresh, chartRef, bindEl } = useBoardChart(tc => buildBuyerOption(props.items, tc))

watch(() => props.items, () => refresh(), { deep: true })

// 条点击 → 钻取抽屉（买方名填 keyword）；绑定随惰性 init 的实例走
watch(chartRef, (chart) => {
  chart?.on('click', (p: ECElementEvent) => {
    const item = props.items[p.dataIndex]
    if (item) {
      emit('drill', item.name)
    }
  })
})
</script>

<style scoped>
.board-chart {
  width: 100%;
  height: 100%;
}
</style>
