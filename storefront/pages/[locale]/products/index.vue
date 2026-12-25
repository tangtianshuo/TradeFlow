<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言产品目录页（/{locale}/products）：支持筛选、noindex,follow 与 ?category= canonical 指向分类页
-->
<script setup lang="ts">
import StorefrontCatalogView from '~/components/StorefrontCatalogView.vue'

defineOptions({ name: 'StorefrontLocalizedProductsPage' })
</script>

<template>
  <StorefrontCatalogView />
</template>
