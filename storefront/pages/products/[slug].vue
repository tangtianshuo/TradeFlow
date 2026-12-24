<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站产品详情页路由（兼容无语言前缀 /products/:slug）
-->
<script setup lang="ts">
import StorefrontProductDetailView from '~/components/StorefrontProductDetailView.vue'

defineOptions({ name: 'StorefrontProductDetailPage' })
</script>

<template>
  <StorefrontProductDetailView />
</template>
