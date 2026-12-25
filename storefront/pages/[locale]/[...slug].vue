<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言动态 CMS 页面路由（/{locale}/...）：承接 /about、/contact、/enquiry、/privacy、/terms、/solutions、/resources 及 /resources/:slug 等页面与 8 个双语 FAQ
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import StorefrontPageView from '~/components/StorefrontPageView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { isLocalePathSegment, normalizePageSlug } from '~/utils/site-host'

defineOptions({ name: 'StorefrontLocalizedDynamicPage' })

const route = useRoute()
const { supportedLocales } = useStorefrontContext()

const slug = computed(() => {
  const localeParam = String(route.params.locale || '')
  const rest = route.params.slug as string | string[] | undefined
  if (isLocalePathSegment(localeParam, supportedLocales.value)) {
    return normalizePageSlug(rest)
  }
  const restParts = Array.isArray(rest) ? rest : rest ? [rest] : []
  return normalizePageSlug([localeParam, ...restParts])
})
</script>

<template>
  <StorefrontPageView :slug="slug" allow-fallback />
</template>
