<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: TradeFlow 多独立站 SSR 根壳组件：对已迁移双品牌独立站（SafetyBackpack / Poenyhome）1:1 渲染原站布局壳层，对新建模板站点渲染标准积木壳层
-->
<script setup lang="ts">
import { computed, onMounted, useRoute, watch } from '#imports'
import InquiryCartDrawer from '~/components/InquiryCartDrawer.vue'
import LegacyAppShell from '~/components/legacy/LegacyAppShell.vue'
import SiteFooter from '~/components/SiteFooter.vue'
import SiteHeader from '~/components/SiteHeader.vue'
import { useAttribution } from '~/composables/useAttribution'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'

const { site, themeVars, applyPreviewHead } = useStorefrontContext()
const { captureAttribution } = useAttribution()
const route = useRoute()

const useLegacyShell = computed(() => isLegacyBrandSite(site.value))

applyPreviewHead()

onMounted(() => {
  captureAttribution()
})

watch(
  () => route.fullPath,
  () => {
    if (import.meta.client) {
      captureAttribution()
    }
  },
)
</script>

<template>
  <LegacyAppShell v-if="useLegacyShell">
    <NuxtPage />
  </LegacyAppShell>

  <div v-else class="n1-storefront-shell" :style="themeVars">
    <SiteHeader />
    <div class="n1-storefront-main">
      <NuxtPage />
    </div>
    <SiteFooter />
    <InquiryCartDrawer />
  </div>
</template>

<style scoped>
.n1-storefront-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: var(--n1-color-bg);
  color: var(--n1-color-text);
}

.n1-storefront-main {
  flex: 1;
}
</style>
