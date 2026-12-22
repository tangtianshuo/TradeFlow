<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C2 品类排行卡（横向条形 + 同行环比徽标富文本；单轴铁律——徽标不进第二轴）；
  条 / 悬浮原码清单点击 → 钻取抽屉（sampleCodes[0] 代表原码，缺失回退品类标签关键词）
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        品类排行
      </h3>
      <span class="board-panel__badge">环比 = 近 3 月 vs 前 3 月</span>
    </header>
    <div class="board-panel__body">
      <BoardEmpty v-if="items.length === 0" text="该时间窗内无品类记录" />
      <div v-else :ref="bindEl" class="board-chart" />
    </div>
    <footer class="board-panel__note">
      同 scheme 前缀分组（CPV 前 2 位 division / NAICS 前 2 位 sector）· 跨 scheme 不合并 · 其余 scheme 归入未分组
    </footer>
  </section>
</template>

<script setup lang="ts">
import type { ECElementEvent } from 'echarts/core'
import { watch } from 'vue'


import type { BoardCategoryRankItemVO } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildRankOption } from '../chart-options'
import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardCategoryRank' })

const props = defineProps<{
  items: BoardCategoryRankItemVO[]
}>()

const emit = defineEmits<{
  /** 点击品类条钻取（携带该条目供抽屉取代表原码 / 标签） */
  drill: [item: BoardCategoryRankItemVO]
}>()

const { refresh, chartRef, bindEl } = useBoardChart(tc => buildRankOption(props.items, tc))

watch(() => props.items, () => refresh(), { deep: true })

// 条点击 → 钻取抽屉（品类组无法一次全量检索，取聚合期代表原码）；绑定随惰性 init 的实例走
watch(chartRef, (chart) => {
  chart?.on('click', (p: ECElementEvent) => {
    const item = props.items[p.dataIndex]
    if (item) {
      emit('drill', item)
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
