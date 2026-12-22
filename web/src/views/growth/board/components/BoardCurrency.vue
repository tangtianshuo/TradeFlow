<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C5 授标金额按币种卡（一币种一柱独立标值——绝不跨币种累加就是这张图的存在意义；
  轴不做对数；授标数据全来源口径，不随来源筛选联动）
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        授标金额按币种
      </h3>
      <span class="board-panel__badge">授标数据 · 全来源</span>
    </header>
    <div class="board-panel__body">
      <BoardEmpty v-if="items.length === 0" text="该窗口内无授标金额记录" />
      <div v-else :ref="bindEl" class="board-chart" />
    </div>
    <footer class="board-panel__note">
      {{ missingPct }} 金额缺失未计入 · 已剔除零/负与 ≥100 亿脏值 · 授标检索不支持按来源过滤
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'

import type { BoardCurrencyAmountItemVO } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildCurrencyOption } from '../chart-options'
import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardCurrency' })

const props = defineProps<{
  items: BoardCurrencyAmountItemVO[]
}>()

// 缺失率取币种柱的最大档展示（接口逐柱给 missingPct 可为 null——分母 0 无从计算，口径行取最大档防乐观误读）
const missingPct = computed(() => {
  const known = props.items.map(i => i.missingPct).filter((v): v is number => v != null)
  if (known.length === 0) {
    return '—'
  }
  return `${(Math.max(...known) * 100).toFixed(1)}%`
})

const { refresh, bindEl } = useBoardChart(tc => buildCurrencyOption(props.items, tc))

watch(() => props.items, () => refresh(), { deep: true })
</script>

<style scoped>
.board-chart {
  width: 100%;
  height: 100%;
}
</style>
