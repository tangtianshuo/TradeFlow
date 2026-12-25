<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言 OEM/ODM 定制说明与定制询盘表单页（/{locale}/oem-odm）
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import StorefrontOemOdmView from '~/components/StorefrontOemOdmView.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { safeDecodeURIComponent } from '~/utils/api'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'

defineOptions({ name: 'StorefrontLocalizedOemOdmPage' })

const route = useRoute()
const { site } = useStorefrontContext()
const localeParam = computed(() => safeDecodeURIComponent(String(route.params.locale || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="['oem-odm']"
  />
  <StorefrontOemOdmView v-else />
</template>
