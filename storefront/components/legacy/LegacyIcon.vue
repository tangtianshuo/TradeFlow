<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站线性图标组件 1:1 移植（Icon.tsx）
-->
<script setup lang="ts">
withDefaults(defineProps<{
  name?: string
  size?: number
}>(), {
  name: 'arrow',
  size: 20,
})
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    aria-hidden="true"
  >
    <path v-if="name === 'play'" d="m9 5 11 7-11 7Z" />
    <path v-else-if="name === 'pause'" d="M9 5v14m6-14v14" />
    <template v-else-if="name === 'page'">
      <rect
        x="4"
        y="4"
        width="16"
        height="16"
        rx="2"
      />
      <path d="M4 9h16m-12 4h8m-8 3h5" />
    </template>
    <template v-else-if="name === 'grid'">
      <rect
        x="4"
        y="4"
        width="6"
        height="6"
        rx="1"
      />
      <rect
        x="14"
        y="4"
        width="6"
        height="6"
        rx="1"
      />
      <rect
        x="4"
        y="14"
        width="6"
        height="6"
        rx="1"
      />
      <rect
        x="14"
        y="14"
        width="6"
        height="6"
        rx="1"
      />
    </template>
    <path v-else-if="name === 'box'" d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9" />
    <template v-else-if="name === 'image'">
      <rect
        x="3"
        y="4"
        width="18"
        height="16"
        rx="2"
      />
      <circle cx="8" cy="9" r="1.5" />
      <path d="m4 17 5-4 3 2 4-5 4 5" />
    </template>
    <template v-else-if="name === 'search'">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </template>
    <path v-else-if="name === 'plus'" d="M12 5v14M5 12h14" />
    <path v-else-if="name === 'close'" d="m6 6 12 12M6 18 18 6" />
    <path v-else-if="name === 'menu'" d="M4 6h16M4 12h16M4 18h16" />
    <path v-else-if="name === 'down'" d="m6 9 6 6 6-6" />
    <template v-else-if="name === 'external'">
      <path d="M14 3h7v7M21 3l-11 11M10 3H3v18h18v-7" />
    </template>
    <template v-else-if="name === 'mail'">
      <rect x="3" y="5" width="18" height="14" />
      <path d="m3 5 9 8 9-8" />
    </template>
    <path v-else-if="name === 'download'" d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
    <template v-else-if="name === 'check'">
      <path d="m5 12 4 4L20 5" />
      <circle cx="12" cy="12" r="10" />
    </template>
    <path v-else d="M4 12h16m-6-6 6 6-6 6" />
  </svg>
</template>
