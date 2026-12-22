<!--
  作者: Void
  创建: 2026-12-20

  描述: 获客看板统一小空态（图卡内；口径行保留由外层图卡承载，此组件只表达「该维度无数据」）
-->
<template>
  <div class="board-empty">
    <el-icon class="board-empty__icon">
      <Box />
    </el-icon>
    <span class="board-empty__text">{{ text }}</span>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { Box } from '@element-plus/icons-vue'

defineOptions({ name: 'BoardEmpty' })

defineProps<{
  /** 空态文案（如「该维度下最新窗口无明细记录」） */
  text: string
}>()
</script>

<style scoped>
.board-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--n1-board-text-3);
  font-size: 12px;
}
.board-empty__icon {
  font-size: 18px;
}
</style>
