<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站首页路由：加载 slug='/' 的服务端页面区块与双语 SEO
-->
<script setup lang="ts">
import StorefrontPageView from '~/components/StorefrontPageView.vue'

defineOptions({ name: 'StorefrontHomePage' })
</script>

<template>
  <StorefrontPageView slug="/" />
</template>
