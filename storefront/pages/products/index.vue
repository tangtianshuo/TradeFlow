<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站产品目录页路由（兼容无语言前缀 /products）
-->
<script setup lang="ts">
import StorefrontCatalogView from '~/components/StorefrontCatalogView.vue'

defineOptions({ name: 'StorefrontProductsIndexPage' })
</script>

<template>
  <StorefrontCatalogView />
</template>
