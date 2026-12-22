<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 KPI 行（§7.1 R2 内部 5 等分）：采购流程总数（含核心获客池注记）、授标公告数
  （全来源口径角标 + 迷你授标趋势）、披露金额池（主币种 + 缺失率）、活跃买方（未归并注记）、
  已滤供应商（占位过滤注记 + Top 榜悬浮）；KPI value 禁 tabular-nums（§7.5）
-->
<template>
  <div class="board-kpi-row">
    <!-- B1 采购流程总数 -->
    <div class="board-kpi">
      <div class="board-kpi__label">
        采购流程总数
      </div>
      <div class="board-kpi__value">
        {{ formatCount(kpi.processTotal.value) }}
      </div>
      <div class="board-kpi__note">
        核心获客池 {{ formatCount(kpi.qualifyingPool.value) }}（有分类码且金额大于 0）
        · 缺日期 {{ pct(kpi.processTotal.excludedNoDate.pct) }} 未入月度统计
      </div>
    </div>

    <!-- B2 授标公告数（全来源口径角标 + 授标月度迷你趋势） -->
    <div class="board-kpi">
      <div class="board-kpi__label">
        授标公告数
        <span class="board-kpi__tag">授标数据 · 全来源</span>
      </div>
      <div class="board-kpi__value">
        {{ formatCount(kpi.awardTotal.value) }}
      </div>
      <div :ref="bindSpark" class="board-kpi__spark" data-testid="award-spark" />
      <div class="board-kpi__note">
        {{ kpi.awardTotal.note }}
      </div>
    </div>

    <!-- B3 披露金额池（主币种 + 币种数 + 缺失率；绝不跨币种累加的正面表达） -->
    <div class="board-kpi">
      <div class="board-kpi__label">
        披露金额池
      </div>
      <div class="board-kpi__value">
        <template v-if="kpi.amountPool.primary">
          {{ kpi.amountPool.primary.currency }} {{ money(kpi.amountPool.primary.total) }}
        </template>
        <template v-else>
          —
        </template>
      </div>
      <div class="board-kpi__note">
        覆盖 {{ kpi.amountPool.currencyCount }} 个币种 · 金额缺失 {{ pct(kpi.amountPool.missingPct) }} 未计入
        · 币种间不可加总
      </div>
    </div>

    <!-- B4 活跃买方（未归并注记） -->
    <div class="board-kpi">
      <div class="board-kpi__label">
        活跃买方
      </div>
      <div class="board-kpi__value">
        {{ formatCount(kpi.activeBuyers.value) }}
      </div>
      <div class="board-kpi__note">
        {{ kpi.activeBuyers.note }}
      </div>
    </div>

    <!-- B5 已滤供应商（占位过滤注记 + 全源聚合 Top 榜悬浮） -->
    <div class="board-kpi">
      <div class="board-kpi__label">
        已滤供应商
        <el-popover placement="bottom-start" width="360" trigger="hover" popper-class="board-popper">
          <template #reference>
            <span class="board-kpi__more">查看 Top 8</span>
          </template>
          <div class="board-kpi__scope">
            {{ scopeNote }}
          </div>
          <ul class="board-kpi__tops">
            <li v-for="s in supplierTop" :key="s.name" class="board-kpi__top">
              <span class="board-kpi__top-name">{{ s.name }}</span>
              <span class="board-kpi__top-count">{{ formatCount(s.awardCount) }} 次授标</span>
            </li>
            <li v-if="supplierTop.length === 0" class="board-kpi__top">
              暂无供应商数据
            </li>
          </ul>
        </el-popover>
      </div>
      <div class="board-kpi__value">
        {{ formatCount(kpi.filteredSuppliers.value) }}
      </div>
      <div class="board-kpi__note">
        {{ kpi.filteredSuppliers.note }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue'

import type { BoardAwardTrendVO, BoardKpiVO, BoardSupplierTopItemVO } from '@/api/growth/board'
import { formatBoardCount, formatBoardMoney } from '@/api/growth/board'
import { useBoardChart } from '@/composables/use-board-chart'

import { buildAwardSparkOption } from '../chart-options'

defineOptions({ name: 'BoardKpi' })

const props = defineProps<{
  kpi: BoardKpiVO
  awardTrend: BoardAwardTrendVO
  supplierTop: BoardSupplierTopItemVO[]
  scopeNote: string
}>()

const formatCount = formatBoardCount
const money = (v: number) => formatBoardMoney('', v)
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)

// 授标 KPI 卡内迷你授标趋势（awardTrend 的展示落点；全来源口径）
const { refresh, bindEl: bindSpark } = useBoardChart(tc => buildAwardSparkOption(props.awardTrend, tc))

watch(() => props.awardTrend, () => refresh(), { deep: true })
</script>

<style scoped>
.board-kpi-row {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
@container board (max-width: 990px) {
  .board-kpi-row {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
  }
}
.board-kpi {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 4px;
  min-width: 0;
  padding: 10px 16px;
  background: var(--n1-board-panel);
  border: 1px solid var(--n1-board-border);
  border-radius: var(--n1-radius-small);
}
.board-kpi__label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--n1-board-text-2);
}
.board-kpi__tag {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--n1-board-accent-bg);
  color: var(--n1-board-accent);
  font-size: 11px;
  white-space: nowrap;
}
.board-kpi__value {
  font-size: clamp(20px, 2cqw, 28px);
  line-height: 1.1;
  font-weight: 600;
  color: var(--n1-board-text-1);
  /* KPI value 用比例数字（禁 tabular-nums） */
  font-variant-numeric: normal;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-kpi__spark {
  height: 26px;
  flex: none;
}
.board-kpi__note {
  font-size: 11px;
  line-height: 1.5;
  color: var(--n1-board-text-3);
}
.board-kpi__more {
  color: var(--n1-board-accent);
  cursor: pointer;
  white-space: nowrap;
}
.board-kpi__scope {
  margin-bottom: 8px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--n1-board-text-3);
}
.board-kpi__tops {
  margin: 0;
  padding: 0;
  list-style: none;
}
.board-kpi__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  font-size: 12px;
}
.board-kpi__top-name {
  min-width: 0;
  color: var(--n1-board-text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-kpi__top-count {
  flex: none;
  color: var(--n1-board-text-2);
}
</style>
