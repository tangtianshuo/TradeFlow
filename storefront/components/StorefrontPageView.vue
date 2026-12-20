<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站通用页面渲染容器：请求 /api/public/storefront/pages，注入双语 SEO Meta/canonical/hreflang 与渲染区块
-->
<script setup lang="ts">
import { computed, createError, useAsyncData, useHead } from '#imports'
import BlockRenderer from '~/components/BlockRenderer.vue'
import { useStorefrontApiBase, useStorefrontContext } from '~/composables/useStorefrontContext'
import type { ApiEnvelope, StorefrontPageResponse } from '~/types/storefront'
import { storefrontFailure, unwrapApiResponse } from '~/utils/api'
import { pickI18nText } from '~/utils/i18n'

const props = defineProps<{
  slug: string
}>()

const { site, locale, isPreview, previewToken } = useStorefrontContext()

const { data: pageData, error } = await useAsyncData(
  () => `storefront-page-${site.value?.id}-${props.slug}-${locale.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (!site.value?.id)
      return null
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string> = {
      siteId: site.value.id,
      locale: locale.value,
      slug: props.slug,
    }
    if (previewToken.value) {
      query.previewToken = previewToken.value
    }

    const raw = await $fetch<ApiEnvelope<StorefrontPageResponse> | StorefrontPageResponse>(
      `${apiBase}/public/storefront/pages`,
      { query },
    )
    return unwrapApiResponse(raw)
  },
  { watch: [locale] },
)

if (error.value)
  throw createError(storefrontFailure(error.value))
if (!pageData.value?.slug) {
  throw createError({ statusCode: 404, statusMessage: 'Page Not Found' })
}

const resolvedSeo = computed(() => {
  const res = pageData.value
  const pageSeo = res?.seoI18n?.[locale.value] ?? res?.seoI18n?.[res?.defaultLocale ?? 'en']
  return {
    ...pageSeo,
  }
})

const pageTitle = computed(() => {
  const res = pageData.value
  const seoTitle = resolvedSeo.value.title
  if (seoTitle)
    return seoTitle
  const baseTitle = pickI18nText(res?.titleI18n, locale.value, res?.title || '')
  const suffix = site.value?.seoDefaultsI18n?.[locale.value]?.titleSuffix || site.value?.name || ''
  return baseTitle && suffix ? `${baseTitle} - ${suffix}` : baseTitle || suffix || 'TradeFlow'
})

const pageDescription = computed(() => (
  resolvedSeo.value.description
  || site.value?.seoDefaultsI18n?.[locale.value]?.defaultDescription
  || ''
))

const canonicalUrl = computed(() => (
  pageData.value?.canonical || resolvedSeo.value.canonical || ''
))

const hreflangLinks = computed(() => (
  pageData.value?.hreflang ?? resolvedSeo.value.hreflang ?? []
))

const shouldNoIndex = computed(() => Boolean(isPreview.value || pageData.value?.isPreview))

useHead({
  title: () => pageTitle.value,
  meta: () => {
    const tags: Array<{ name?: string; property?: string; content: string }> = []
    if (pageDescription.value) {
      tags.push({ name: 'description', content: pageDescription.value })
      tags.push({ property: 'og:description', content: pageDescription.value })
    }
    if (pageTitle.value) {
      tags.push({ property: 'og:title', content: pageTitle.value })
    }
    if (resolvedSeo.value.keywords) {
      tags.push({ name: 'keywords', content: resolvedSeo.value.keywords })
    }
    if (resolvedSeo.value.ogImage) {
      tags.push({ property: 'og:image', content: resolvedSeo.value.ogImage })
    }
    if (shouldNoIndex.value) {
      tags.push({ name: 'robots', content: 'noindex, nofollow' })
    }
    return tags
  },
  link: () => {
    const links: Array<{ rel: string; href: string; hreflang?: string }> = []
    if (canonicalUrl.value) {
      links.push({ rel: 'canonical', href: canonicalUrl.value })
    }
    for (const item of hreflangLinks.value) {
      const href = item.url ?? item.href
      const hreflang = item.locale ?? item.hreflang
      if (href && hreflang) {
        links.push({ rel: 'alternate', hreflang, href })
      }
    }
    return links
  },
})
</script>

<template>
  <main>
    <BlockRenderer
      :blocks="pageData?.blocks || []"
      :inline-products="pageData?.products"
    />
  </main>
</template>
