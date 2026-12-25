<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 页脚 Cookie 设置按钮（CookieSettings 1:1 移植）
-->
<script setup lang="ts">
import type { ComputedRef } from 'vue'

import { inject } from '#imports'

interface InjectedConsent {
  labels: ComputedRef<{ settings: string }>
  openSettings: (button: HTMLButtonElement) => void
}

const ctx = inject<InjectedConsent | null>('legacy-analytics-consent', null)

function handleClick(event: MouseEvent) {
  if (ctx && event.currentTarget instanceof HTMLButtonElement) {
    ctx.openSettings(event.currentTarget)
  }
}
</script>

<template>
  <button
    v-if="ctx"
    type="button"
    class="analytics-cookie-trigger"
    aria-haspopup="dialog"
    aria-controls="analytics-cookie-settings"
    @click="handleClick"
  >
    {{ ctx.labels.value.settings }}
  </button>
</template>
