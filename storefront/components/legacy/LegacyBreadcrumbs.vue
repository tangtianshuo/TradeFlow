<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站面包屑导航与 BreadcrumbList JSON-LD 组件（PageViews.tsx Breadcrumbs 1:1 移植）
-->
<script setup lang="ts">
import { computed } from '#imports'
import LegacyStructuredData from '~/components/legacy/LegacyStructuredData.vue'
import { legacyDictionary } from '~/utils/legacy/dictionary'

const props = defineProps<{
  locale: string
  title: string
  url?: string
  category?: { slug: string, name: string }
  parent?: { href: string, name: string }
}>()

const t = computed(() => legacyDictionary(props.locale))

const ancestor = computed(() => (
  props.parent
  ?? (props.category ? { href: `/${props.locale}/categories/${props.category.slug}`, name: props.category.name } : undefined)
))

const breadcrumbSchema = computed<Record<string, unknown> | null>(() => {
  if (!props.url)
    return null
  try {
    const homeHref = new URL(`/${props.locale}`, props.url).href
    const items: Record<string, unknown>[] = [
      { '@type': 'ListItem', position: 1, name: t.value.home, item: homeHref },
    ]
    if (ancestor.value) {
      items.push({
        '@type': 'ListItem',
        position: 2,
        name: ancestor.value.name,
        item: new URL(ancestor.value.href, props.url).href,
      })
    }
    items.push({
      '@type': 'ListItem',
      position: ancestor.value ? 3 : 2,
      name: props.title,
      item: props.url,
    })
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items,
    }
  }
  catch {
    return null
  }
})
</script>

<template>
  <nav class="wrap breadcrumbs" :aria-label="locale === 'zh-CN' ? '当前位置' : 'Breadcrumb'">
    <NuxtLink :to="`/${locale}`">
      {{ t.home }}
    </NuxtLink>
    <span aria-hidden="true">/</span>
    <template v-if="ancestor">
      <NuxtLink :to="ancestor.href">
        {{ ancestor.name }}
      </NuxtLink>
      <span aria-hidden="true">/</span>
    </template>
    <span aria-current="page">{{ title }}</span>
    <LegacyStructuredData v-if="breadcrumbSchema" :data="breadcrumbSchema" />
  </nav>
</template>
