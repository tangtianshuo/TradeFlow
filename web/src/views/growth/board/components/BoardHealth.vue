<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板 C6 数据健康卡（非图表，逐源状态行列表）：状态图标 + 文字恒在（色彩不作唯一通道）、
  金额缺失率 meter、同步中行 spinner；放在趋势行右翼——可信度上下文先于趋势被看到
-->
<template>
  <section class="board-panel board-panel--chart">
    <header class="board-panel__head">
      <h3 class="board-panel__title">
        数据健康
      </h3>
    </header>
    <div class="board-panel__body board-health">
      <BoardEmpty v-if="items.length === 0" text="暂无来源同步记录" />
      <ul v-else class="board-health__list">
        <li v-for="h in items" :key="h.sourceCode" class="board-health__row">
          <span class="board-health__status" :class="`board-health__status--${h.status}`">
            <el-icon v-if="h.status === 'running'" class="board-health__spin is-loading"><Loading /></el-icon>
            <el-icon v-else-if="h.status === 'good'"><CircleCheckFilled /></el-icon>
            <el-icon v-else-if="h.status === 'stale'"><WarningFilled /></el-icon>
            <el-icon v-else><CircleCloseFilled /></el-icon>
            {{ statusText(h.status) }}
          </span>
          <span class="board-health__name" :title="h.label">{{ h.label }}</span>
          <span class="board-health__meta">
            {{ h.windowRows.toLocaleString('en-US') }} 行 · {{ time(h.lastSyncAt) }}
          </span>
          <span
            class="board-health__meter"
            :title="h.amountMissingPct == null ? '金额缺失率 —（该源无可计算分母）' : `金额缺失率 ${(h.amountMissingPct * 100).toFixed(1)}%`"
          >
            <i class="board-health__meter-bar" :style="{ width: meterWidth(h.amountMissingPct) }" />
          </span>
          <span class="board-health__pct">缺失 {{ pct(h.amountMissingPct) }}</span>
          <span class="board-health__license">{{ h.license }}</span>
        </li>
      </ul>
    </div>
    <footer class="board-panel__note">
      缺失率 = 金额缺失流程数 / 该源流程总数 · 滞后 = 最近同步距今超过 48 小时
    </footer>
  </section>
</template>

<script setup lang="ts">
import { CircleCheckFilled, CircleCloseFilled, Loading, WarningFilled } from '@element-plus/icons-vue'

import type { BoardHealthItemVO } from '@/api/growth/board'
import { formatBoardTime } from '@/api/growth/board'

import BoardEmpty from './BoardEmpty.vue'

defineOptions({ name: 'BoardHealth' })

defineProps<{
  items: BoardHealthItemVO[]
}>()

const statusText = (status: string) =>
  ({ good: '正常', stale: '滞后', failed: '同步失败', running: '同步中' })[status] ?? status

const time = formatBoardTime

const pct = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)

// meter 上限 100% 直接线性映射（缺失率 null = 分母 0 无从计算，画空）；颜色语义由外层类控制，文字数值恒在（色彩不作唯一通道）
const meterWidth = (v: number | null) => (v == null ? '0%' : `${Math.min(100, Math.max(0, v * 100)).toFixed(0)}%`)
</script>

<style scoped>
.board-health {
  overflow: auto;
  container-type: inline-size;
}
.board-health__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  min-height: 100%;
}
.board-health__row {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr) auto 56px 72px minmax(0, 70px);
  align-items: center;
  gap: 10px;
  padding: 4px 0;
  border-bottom: 1px solid var(--n1-board-divider);
  font-size: 12px;
}
.board-health__row:last-child {
  border-bottom: none;
}
.board-health__status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.board-health__status--good {
  color: var(--n1-board-status-good);
}
.board-health__status--stale,
.board-health__status--running {
  color: var(--n1-board-status-warn);
}
.board-health__status--failed {
  color: var(--n1-board-status-bad);
}
.board-health__spin {
  animation: board-health-rotate 1s linear infinite;
}
@keyframes board-health-rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.board-health__name {
  min-width: 0;
  color: var(--n1-board-text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-health__meta {
  color: var(--n1-board-text-3);
  white-space: nowrap;
}
.board-health__meter {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: var(--n1-board-fill);
  overflow: hidden;
}
.board-health__meter-bar {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 3px;
  background: var(--n1-board-status-warn);
}
.board-health__pct {
  color: var(--n1-board-text-3);
  white-space: nowrap;
}
.board-health__license {
  color: var(--n1-board-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
@container (max-width: 600px) {
  .board-health__row {
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 5px 10px;
    padding: 8px 0;
  }
  .board-health__meta {
    grid-column: 1 / 3;
    grid-row: 2;
    white-space: normal;
  }
  .board-health__license {
    grid-column: 3;
    grid-row: 1;
    max-width: 90px;
  }
  .board-health__meter {
    grid-column: 1 / -1;
    grid-row: 3;
    height: 3px;
  }
}
</style>
