<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言产品目录页（/{locale}/products）
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontCatalogView from '~/components/StorefrontCatalogView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'

defineOptions({ name: 'StorefrontLocalizedProductsPage' })

const route = useRoute()
const { site } = useStorefrontContext()
const localeParam = computed(() => String(route.params.locale || ''))
const useLegacy = computed(() => isLegacyBrandSite(site.value))
</script>

<template>
  <LegacyRouteDispatcher v-if="useLegacy" :locale-param="localeParam" :segments="['products']" />
  <StorefrontCatalogView v-else />
</template>
