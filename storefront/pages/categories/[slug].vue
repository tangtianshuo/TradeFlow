<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 独立站分类详情页路由（兼容无语言前缀 query 模式 /categories/:slug）
-->
<script setup lang="ts">
import StorefrontCategoryView from '~/components/StorefrontCategoryView.vue'

defineOptions({ name: 'StorefrontCategoryPage' })
</script>

<template>
  <StorefrontCategoryView />
</template>
