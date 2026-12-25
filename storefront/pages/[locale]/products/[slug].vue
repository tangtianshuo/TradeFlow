<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言产品详情页（/{locale}/products/:slug）
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontProductDetailView from '~/components/StorefrontProductDetailView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { safeDecodeURIComponent } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'

defineOptions({ name: 'StorefrontLocalizedProductDetailPage' })

const route = useRoute()
const { site } = useStorefrontContext()
const localeParam = computed(() => safeDecodeURIComponent(String(route.params.locale || '')).trim())
const productSlug = computed(() => safeDecodeURIComponent(String(route.params.slug || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="['products', productSlug]"
  />
  <StorefrontProductDetailView v-else />
</template>
