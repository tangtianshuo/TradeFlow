<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: TradeFlow 多独立站 SSR 根壳组件：应用站点主题 Token、全链路归因采集与全站页头/页脚/询盘抽屉
-->
<script setup lang="ts">
import { onMounted, watch, useRoute  } from '#imports'
import InquiryCartDrawer from '~/components/InquiryCartDrawer.vue'
import SiteFooter from '~/components/SiteFooter.vue'
import SiteHeader from '~/components/SiteHeader.vue'
import { useAttribution } from '~/composables/useAttribution'
import { useStorefrontContext } from '~/composables/useStorefrontContext'

const { themeVars, applyPreviewHead } = useStorefrontContext()
const { captureAttribution } = useAttribution()
const route = useRoute()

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
  <div class="n1-storefront-shell" :style="themeVars">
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
