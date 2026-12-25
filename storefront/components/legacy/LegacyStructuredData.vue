<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: JSON-LD 结构化数据内联输出组件（StructuredData.tsx 1:1 移植）
-->
<script setup lang="ts">
import { computed } from '#imports'

const props = defineProps<{
  data: Record<string, unknown>
}>()

const safeJson = computed(() => JSON.stringify(props.data).replaceAll('<', '\\u003c'))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html, vue/no-v-text-v-html-on-component -->
  <component :is="'script'" type="application/ld+json" v-html="safeJson" />
</template>
