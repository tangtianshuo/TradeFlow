<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言首页路由（/{locale}）：双品牌独立站 1:1 分发至 LegacyRouteDispatcher，标准模板站点回退渲染 CMS 落地页
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontPageView from '~/components/StorefrontPageView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { safeDecodeURIComponent } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'
import { isLocalePathSegment, normalizePageSlug } from '~/utils/site-host'

defineOptions({ name: 'StorefrontLocalizedHomePage' })

const route = useRoute()
const { site, supportedLocales } = useStorefrontContext()

const localeParam = computed(() => safeDecodeURIComponent(String(route.params.locale || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))
const isLocaleSegment = computed(() => isLocalePathSegment(localeParam.value, supportedLocales.value))
const resolvedSlug = computed(() => (isLocaleSegment.value ? '/' : normalizePageSlug(localeParam.value)))
</script>

<template>
  <LegacyRouteDispatcher v-if="useLegacy" :locale-param="localeParam" :segments="[]" />
  <StorefrontPageView v-else :slug="resolvedSlug" :allow-fallback="!isLocaleSegment" />
</template>
