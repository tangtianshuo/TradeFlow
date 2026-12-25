<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言站点分类页（/{locale}/categories/:slug）
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontCategoryView from '~/components/StorefrontCategoryView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { safeDecodeURIComponent } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'

defineOptions({ name: 'StorefrontLocalizedCategoryPage' })

const route = useRoute()
const { site } = useStorefrontContext()
const localeParam = computed(() => safeDecodeURIComponent(String(route.params.locale || '')).trim())
const categorySlug = computed(() => safeDecodeURIComponent(String(route.params.slug || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="['categories', categorySlug]"
  />
  <StorefrontCategoryView v-else />
</template>
