<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言产品详情页（/{locale}/products/:slug）：复用商品详情并输出 Product JSON-LD、双语 FAQ 与多图切换
-->
<script setup lang="ts">
import StorefrontProductDetailView from '~/components/StorefrontProductDetailView.vue'

defineOptions({ name: 'StorefrontLocalizedProductDetailPage' })
</script>

<template>
  <StorefrontProductDetailView />
</template>
