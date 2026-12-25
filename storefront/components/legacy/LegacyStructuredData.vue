<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: JSON-LD 结构化数据输出组件（通过 Unhead script innerHTML 原样输出合法 JSON-LD，避免 SSR 属性转义）
-->
<script setup lang="ts">
import { computed, useHead } from '#imports'

const props = defineProps<{
  data: Record<string, unknown>
}>()

const safeJson = computed(() => JSON.stringify(props.data).replaceAll('<', '\\u003c'))

useHead({
  script: () => [
    {
      type: 'application/ld+json',
      innerHTML: safeJson.value,
    },
  ],
})
</script>

<template>
  <span hidden />
</template>
