<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言首页路由（/{locale}）；若首段非语言标识（如 /about、/contact）则自动回退渲染对应 CMS 落地页
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import StorefrontPageView from '~/components/StorefrontPageView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { isLocalePathSegment, normalizePageSlug } from '~/utils/site-host'

defineOptions({ name: 'StorefrontLocalizedHomePage' })

const route = useRoute()
const { supportedLocales } = useStorefrontContext()

const localeParam = computed(() => String(route.params.locale || ''))
const isLocaleSegment = computed(() => isLocalePathSegment(localeParam.value, supportedLocales.value))
const resolvedSlug = computed(() => (isLocaleSegment.value ? '/' : normalizePageSlug(localeParam.value)))
</script>

<template>
  <StorefrontPageView :slug="resolvedSlug" :allow-fallback="!isLocaleSegment" />
</template>
