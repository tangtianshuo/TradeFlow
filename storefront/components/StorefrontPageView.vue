<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站通用页面渲染容器：请求 /api/public/storefront/pages，注入双语 SEO Meta/canonical/hreflang 与渲染区块，并支持旧站核心公开页兜底与 8 个双语 FAQ
-->
<script setup lang="ts">
import { computed, createError, useAsyncData, useHead } from '#imports'
import BlockRenderer from '~/components/BlockRenderer.vue'
import InquiryForm from '~/components/InquiryForm.vue'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type { ApiEnvelope, StorefrontPageBlock, StorefrontPageResponse } from '~/types/storefront'
import { serializeJsonLd, storefrontFailure, unwrapApiResponse } from '~/utils/api'
import { getUiText, pickI18nText } from '~/utils/i18n'
import { buildFaqJsonLd, buildLocalizedCanonicalUrl, buildLocalizedHreflangLinks } from '~/utils/seo'
import {
  buildFaqBlock,
  CORE_BILINGUAL_FAQS,
  isKnownPublicFallbackSlug,
  resolveFallbackPage,
} from '~/utils/storefront-fallbacks'

const props = withDefaults(defineProps<{
  slug: string
  allowFallback?: boolean
}>(), {
  allowFallback: false,
})

const {
  site,
  locale,
  isPreview,
  previewToken,
  primaryHost,
  isLocalePrefixMode,
  supportedLocales,
} = useStorefrontContext()

const canFallback = computed(() => props.allowFallback && isKnownPublicFallbackSlug(props.slug))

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

    const headers = useStorefrontFetchHeaders()
    try {
      const raw = await $fetch<ApiEnvelope<StorefrontPageResponse> | StorefrontPageResponse>(
        `${apiBase}/public/storefront/pages`,
        { query, headers },
      )
      return unwrapApiResponse(raw)
    }
    catch (err) {
      const failure = storefrontFailure(err)
      if (canFallback.value && failure.statusCode === 404)
        return null
      throw err
    }
  },
  { watch: [locale, () => props.slug] },
)

if (error.value)
  throw createError(storefrontFailure(error.value))

const fallbackDef = computed(() => (
  !pageData.value?.slug && canFallback.value
    ? resolveFallbackPage(props.slug, site.value?.name || 'TradeFlow')
    : null
))

if (!pageData.value?.slug && !fallbackDef.value) {
  throw createError({ statusCode: 404, statusMessage: 'Page Not Found' })
}

const resolvedBlocks = computed<StorefrontPageBlock[]>(() => {
  if (pageData.value?.slug) {
    const cmsBlocks = pageData.value.blocks || []
    const hasFaq = cmsBlocks.some(block => block.blockType === 'FAQ')
    if (!hasFaq && (props.slug === '/resources' || props.slug.startsWith('/resources/'))) {
      return [...cmsBlocks, buildFaqBlock(locale.value)]
    }
    return cmsBlocks
  }
  const fb = fallbackDef.value
  if (!fb)
    return []
  return fb.showFaqs ? [...fb.blocks, buildFaqBlock(locale.value)] : fb.blocks
})

const showFallbackInquiry = computed(() => Boolean(fallbackDef.value?.showInquiryForm))

const hasCoreFaqBlock = computed(() => resolvedBlocks.value.some(b => b.blockKey === 'core-bilingual-faq'))

const faqJsonLd = computed(() => {
  if (!hasCoreFaqBlock.value)
    return null
  return buildFaqJsonLd(
    CORE_BILINGUAL_FAQS.map(item => ({
      question: item.question[locale.value] || item.question.en,
      answer: item.answer[locale.value] || item.answer.en,
    })),
  )
})

const resolvedSeo = computed(() => {
  const res = pageData.value
  const pageSeo = res?.seoI18n?.[locale.value] ?? res?.seoI18n?.[res?.defaultLocale ?? 'en']
  return {
    ...pageSeo,
  }
})

const pageTitle = computed(() => {
  if (fallbackDef.value) {
    return fallbackDef.value.title[locale.value] || fallbackDef.value.title.en
  }
  const res = pageData.value
  const seoTitle = resolvedSeo.value.title
  if (seoTitle)
    return seoTitle
  const baseTitle = pickI18nText(res?.titleI18n, locale.value, res?.title || '')
  const suffix = site.value?.seoDefaultsI18n?.[locale.value]?.titleSuffix || site.value?.name || ''
  return baseTitle && suffix ? `${baseTitle} - ${suffix}` : baseTitle || suffix || 'TradeFlow'
})

const pageDescription = computed(() => (
  fallbackDef.value?.description[locale.value]
  || resolvedSeo.value.description
  || site.value?.seoDefaultsI18n?.[locale.value]?.defaultDescription
  || ''
))

const canonicalUrl = computed(() => (
  pageData.value?.canonical
  || resolvedSeo.value.canonical
  || buildLocalizedCanonicalUrl({
    host: primaryHost.value,
    path: props.slug,
    locale: locale.value,
    usePrefix: isLocalePrefixMode.value,
  })
))

const hreflangLinks = computed(() => {
  const fromApi = pageData.value?.hreflang ?? resolvedSeo.value.hreflang
  if (fromApi && fromApi.length > 0)
    return fromApi
  return buildLocalizedHreflangLinks({
    host: primaryHost.value,
    path: props.slug,
    supportedLocales: supportedLocales.value,
    defaultLocale: site.value?.defaultLocale,
    usePrefix: isLocalePrefixMode.value,
  })
})

const shouldNoIndex = computed(() => Boolean(isPreview.value || pageData.value?.isPreview))
const hasHeroBlock = computed(() => resolvedBlocks.value.some(block => block.blockType === 'HERO'))

useHead({
  title: () => pageTitle.value,
  meta: () => {
    const tags: Array<{ name?: string, property?: string, content: string }> = []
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
    const links: Array<{ rel: string, href: string, hreflang?: string }> = []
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
  script: () => (
    faqJsonLd.value
      ? [{
        key: 'page-faq-jsonld',
        type: 'application/ld+json',
        innerHTML: serializeJsonLd(faqJsonLd.value),
      }]
      : []
  ),
})
</script>

<template>
  <main>
    <header v-if="!hasHeroBlock && pageTitle" class="n1-container n1-page-header">
      <h1 class="n1-page-h1">
        {{ pageTitle }}
      </h1>
    </header>
    <BlockRenderer
      :blocks="resolvedBlocks"
      :inline-products="pageData?.products"
    />
    <section v-if="showFallbackInquiry" class="n1-container n1-page-inquiry">
      <InquiryForm :title="getUiText(locale, 'submitInquiry')" />
    </section>
  </main>
</template>

<style scoped>
.n1-page-header {
  padding-top: 32px;
  padding-bottom: 8px;
}

.n1-page-h1 {
  margin: 0;
  font-size: 28px;
  line-height: 1.3;
  font-weight: 700;
}
.n1-page-inquiry {
  padding-top: 16px;
  padding-bottom: 48px;
}
</style>
