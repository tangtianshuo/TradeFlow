<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站动态落地页路由：按路径 slug 请求服务端区块与双语 SEO（如 /about、/contact、/landing/...）
-->
<script setup lang="ts">
import { computed, useRoute } from '#imports'
import StorefrontPageView from '~/components/StorefrontPageView.vue'
import { normalizePageSlug } from '~/utils/site-host'

defineOptions({ name: 'StorefrontDynamicPage' })

const route = useRoute()
const slug = computed(() => normalizePageSlug(route.params.slug as string | string[] | undefined))
</script>

<template>
  <StorefrontPageView :slug="slug" allow-fallback />
</template>
