<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言动态页面路由（/{locale}/...）：承接 /about、/contact、/enquiry、/enquiry/received、/privacy、/terms、/solutions、/resources 及 /resources/:slug 等页面
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontPageView from '~/components/StorefrontPageView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { safeDecodeURIComponent } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'
import { isLocalePathSegment, normalizePageSlug } from '~/utils/site-host'

defineOptions({ name: 'StorefrontLocalizedDynamicPage' })

const route = useRoute()
const { site, supportedLocales } = useStorefrontContext()

const localeParam = computed(() => safeDecodeURIComponent(String(route.params.locale || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))

const segments = computed<string[]>(() => {
  const rest = route.params.slug as string | string[] | undefined
  const parts = Array.isArray(rest) ? rest : rest ? [rest] : []
  return parts.map(part => safeDecodeURIComponent(String(part)).trim()).filter(Boolean)
})

const slug = computed(() => {
  if (isLocalePathSegment(localeParam.value, supportedLocales.value)) {
    return normalizePageSlug(segments.value)
  }
  return normalizePageSlug([localeParam.value, ...segments.value])
})
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="segments"
  />
  <StorefrontPageView v-else :slug="slug" allow-fallback />
</template>
