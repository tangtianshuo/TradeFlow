<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 首页轮播下方内嵌 Cookie 统计提示条（AnalyticsConsentNotice 1:1 移植）
-->
<script setup lang="ts">
import type { ComputedRef, Ref } from 'vue'

import { inject } from '#imports'

interface InjectedConsent {
  choice: Ref<'yes' | 'no' | null>
  labels: ComputedRef<{
    title: string
    notice: string
    privacy: string
    reject: string
    accept: string
    error: string
  }>
  saving: Ref<boolean>
  error: Ref<boolean>
  settingsOpen: Ref<boolean>
  locale: ComputedRef<string>
  saveChoice: (accepted: boolean) => void
}

const ctx = inject<InjectedConsent | null>('legacy-analytics-consent', null)
</script>

<template>
  <section
    v-if="ctx && ctx.choice.value === null"
    id="analytics-cookie-panel"
    class="analytics-cookie-panel"
    :aria-label="ctx.labels.value.title"
  >
    <div class="wrap analytics-cookie-layout">
      <p>
        {{ ctx.labels.value.notice }}
        <NuxtLink :to="`/${ctx.locale.value}/privacy`">
          {{ ctx.labels.value.privacy }}
        </NuxtLink>
      </p>
      <div class="analytics-cookie-actions" :aria-busy="ctx.saving.value">
        <button type="button" :disabled="ctx.saving.value" @click="ctx.saveChoice(false)">
          {{ ctx.labels.value.reject }}
        </button>
        <button type="button" :disabled="ctx.saving.value" @click="ctx.saveChoice(true)">
          {{ ctx.labels.value.accept }}
        </button>
      </div>
      <p v-if="ctx.error.value && !ctx.settingsOpen.value" class="analytics-cookie-error" role="alert">
        {{ ctx.labels.value.error }}
      </p>
    </div>
  </section>
</template>
