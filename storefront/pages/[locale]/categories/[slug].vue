<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 路径前缀多语言站点分类页（/{locale}/categories/:slug）：调用 /public/storefront/categories 与 /public/storefront/products，展示分类描述、商品列表、双语选购指南与型号对比参数
-->
<script setup lang="ts">
import { computed, createError, useAsyncData, useHead, useRoute } from '#imports'
import InquiryForm from '~/components/InquiryForm.vue'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import { useInquiryCart } from '~/composables/useInquiryCart'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  StorefrontCategory,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { sanitizeRichTextHtml, storefrontFailure, unwrapApiResponse } from '~/utils/api'
import { catalogQuery, galleryFor, inquiryItem, productTitleFor } from '~/utils/catalog'
import { getUiText, pickI18nText } from '~/utils/i18n'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'
import { buildLocalizedCanonicalUrl, buildLocalizedHreflangLinks } from '~/utils/seo'

defineOptions({ name: 'StorefrontLocalizedCategoryPage' })

const route = useRoute()
const {
  site,
  locale,
  isPreview,
  previewToken,
  primaryHost,
  isLocalePrefixMode,
  supportedLocales,
  resolveLink,
} = useStorefrontContext()
const { addItem, hasSku } = useInquiryCart()

const localeParam = computed(() => String(route.params.locale || ''))
const categorySlug = computed(() => decodeURIComponent(String(route.params.slug || '')).trim())
const useLegacy = computed(() => isLegacyBrandSite(site.value))

const { data: categoriesData, error: categoriesError } = await useAsyncData(
  () => `storefront-categories-${site.value?.id}-${previewToken.value || 'pub'}`,
  async () => {
    if (useLegacy.value || !site.value?.id)
      return [] as StorefrontCategory[]
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string> = { siteId: site.value.id }
    if (previewToken.value)
      query.previewToken = previewToken.value

    const headers = useStorefrontFetchHeaders()
    const raw = await $fetch<ApiEnvelope<StorefrontCategory[]> | StorefrontCategory[]>(
      `${apiBase}/public/storefront/categories`,
      { query, headers },
    )
    const unwrapped = unwrapApiResponse(raw)
    return Array.isArray(unwrapped) ? unwrapped : []
  },
)

if (categoriesError.value)
  throw createError(storefrontFailure(categoriesError.value))

const allCategories = computed<StorefrontCategory[]>(() => categoriesData.value ?? [])
const currentCategory = computed<StorefrontCategory | null>(() => {
  const lower = categorySlug.value.toLowerCase()
  return allCategories.value.find(cat => cat.slug.toLowerCase() === lower) ?? null
})

if (!useLegacy.value && !currentCategory.value) {
  throw createError({ statusCode: 404, statusMessage: 'Category Not Found' })
}

const childCategories = computed<StorefrontCategory[]>(() => (
  allCategories.value.filter(cat => cat.parentId === currentCategory.value?.id)
))

const siblingCategories = computed<StorefrontCategory[]>(() => (
  allCategories.value.filter(cat => cat.parentId === currentCategory.value?.parentId)
))

const { data: productsData, error: productsError } = await useAsyncData(
  () => `storefront-category-products-${site.value?.id}-${categorySlug.value}-${locale.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (useLegacy.value || !site.value?.id)
      return { list: [], total: 0 }
    const apiBase = useStorefrontApiBase()
    const query = catalogQuery(site.value.id, locale.value, 1, 100)
    if (previewToken.value)
      query.previewToken = previewToken.value

    const headers = useStorefrontFetchHeaders()
    const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
      `${apiBase}/public/storefront/products`,
      { query, headers },
    )
    return unwrapApiResponse(raw)
  },
  { watch: [locale, categorySlug] },
)

if (productsError.value)
  throw createError(storefrontFailure(productsError.value))

const categoryProducts = computed<StorefrontProductSummary[]>(() => {
  const list = productsData.value?.list ?? []
  const cat = currentCategory.value
  if (!cat)
    return list
  const targetIds = new Set([cat.id, ...childCategories.value.map(c => c.id)])
  const hasCategoryIds = list.some(item => Array.isArray(item.categoryIds) && item.categoryIds.length > 0)
  if (!hasCategoryIds)
    return list
  const matched = list.filter(item => item.categoryIds?.some(id => targetIds.has(id)))
  return matched.length > 0 ? matched : list
})

const categoryName = computed(() => (
  pickI18nText(currentCategory.value?.nameI18n, locale.value, categorySlug.value)
))
const categoryDescription = computed(() => (
  pickI18nText(currentCategory.value?.descriptionI18n, locale.value, '')
))
const buyingGuideHtml = computed(() => {
  const raw = pickI18nText(currentCategory.value?.buyingGuideI18n, locale.value, '')
  if (!raw)
    return ''
  return sanitizeRichTextHtml(raw.includes('<') ? raw : `<p>${raw.replace(/\n+/g, '</p><p>')}</p>`)
})
const comparisonParamsHtml = computed(() => {
  const raw = pickI18nText(currentCategory.value?.comparisonParametersI18n, locale.value, '')
  if (!raw)
    return ''
  return sanitizeRichTextHtml(raw.includes('<') ? raw : `<p>${raw.replace(/\n+/g, '</p><p>')}</p>`)
})

/** 从分类下商品列表自动汇总型号对比行，便于买家横向比较型号、材质、MOQ 与参考单价 */
const modelComparisonRows = computed(() => (
  categoryProducts.value.slice(0, 12).map(prod => {
    const firstSku = prod.skus?.[0]
    const moq = firstSku?.moq ?? 1
    const price = firstSku?.referencePrice != null
      ? `${firstSku.referencePrice} ${firstSku.currency || 'USD'}`
      : (locale.value === 'zh-CN' ? '询价获取' : 'On Request')
    const specsSummary = firstSku?.specs && typeof firstSku.specs === 'object' && !Array.isArray(firstSku.specs)
      ? Object.entries(firstSku.specs).slice(0, 3).map(([k, v]) => `${k}: ${String(v ?? '')}`).join(' · ')
      : ''
    return {
      slug: prod.siteSlug,
      spuCode: prod.spuCode,
      title: productTitleFor(prod, locale.value),
      material: prod.material || '-',
      moq: `${moq} ${firstSku?.unit || 'PCS'}`,
      price,
      specsSummary: specsSummary || '-',
    }
  })
))

function productName(product: StorefrontProductSummary): string {
  return productTitleFor(product, locale.value)
}

function productSummary(product: StorefrontProductSummary): string {
  return pickI18nText(product.summaryI18n, locale.value, '')
}

function productImage(product: StorefrontProductSummary): string {
  return galleryFor(product)[0] || ''
}

function quickAddDefaultSku(product: StorefrontProductSummary) {
  const sku = product.skus?.[0]
  if (sku && product.productId)
    addItem(inquiryItem(product, sku, locale.value))
}

const seoMeta = computed(() => (
  currentCategory.value?.seoI18n?.[locale.value]
  ?? currentCategory.value?.seoI18n?.[site.value?.defaultLocale ?? 'en']
))

const categoryPath = computed(() => `/categories/${encodeURIComponent(currentCategory.value?.slug || categorySlug.value)}`)

const canonicalUrl = computed(() => (
  seoMeta.value?.canonical
  || buildLocalizedCanonicalUrl({
    host: primaryHost.value,
    path: categoryPath.value,
    locale: locale.value,
    usePrefix: isLocalePrefixMode.value,
  })
))

const hreflangLinks = computed(() => buildLocalizedHreflangLinks({
  host: primaryHost.value,
  path: categoryPath.value,
  supportedLocales: supportedLocales.value,
  defaultLocale: site.value?.defaultLocale,
  usePrefix: isLocalePrefixMode.value,
}))

useHead(() => {
  if (useLegacy.value)
    return {}
  const tags: Array<{ name?: string, property?: string, content: string }> = []
  const desc = seoMeta.value?.description || categoryDescription.value
  if (desc) {
    tags.push({ name: 'description', content: desc })
    tags.push({ property: 'og:description', content: desc })
  }
  tags.push({ property: 'og:title', content: seoMeta.value?.title || categoryName.value })
  if (seoMeta.value?.ogImage || currentCategory.value?.imageUrl) {
    tags.push({ property: 'og:image', content: seoMeta.value?.ogImage || currentCategory.value?.imageUrl || '' })
  }
  if (isPreview.value) {
    tags.push({ name: 'robots', content: 'noindex, nofollow' })
  }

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

  return {
    title: seoMeta.value?.title || `${categoryName.value} - ${site.value?.name || 'TradeFlow'}`,
    meta: tags,
    link: links,
  }
})
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="['categories', categorySlug]"
  />
  <main v-else class="n1-container n1-category">
    <nav class="n1-breadcrumb" aria-label="Breadcrumb">
      <NuxtLink :to="resolveLink('/')">
        {{ getUiText(locale, 'home') }}
      </NuxtLink>
      <span>/</span>
      <NuxtLink :to="resolveLink('/products')">
        {{ getUiText(locale, 'products') }}
      </NuxtLink>
      <span>/</span>
      <span aria-current="page">{{ categoryName }}</span>
    </nav>

    <header class="n1-card n1-category__hero">
      <div class="n1-category__hero-body">
        <span class="n1-badge">{{ getUiText(locale, 'categories') }}</span>
        <h1 class="n1-category__title">
          {{ categoryName }}
        </h1>
        <p v-if="categoryDescription" class="n1-category__desc">
          {{ categoryDescription }}
        </p>
        <div class="n1-category__hero-actions">
          <NuxtLink :to="resolveLink('/products')" class="n1-btn n1-btn--outline n1-btn--sm">
            {{ getUiText(locale, 'backToProducts') }}
          </NuxtLink>
        </div>
      </div>
      <div v-if="currentCategory?.imageUrl" class="n1-category__hero-media">
        <img :src="currentCategory.imageUrl" :alt="categoryName">
      </div>
    </header>

    <nav v-if="siblingCategories.length > 1 || childCategories.length > 0" class="n1-category__pills" aria-label="Related categories">
      <NuxtLink
        v-for="cat in (childCategories.length > 0 ? childCategories : siblingCategories)"
        :key="cat.id"
        :to="resolveLink(`/categories/${encodeURIComponent(cat.slug)}`)"
        class="n1-cat-pill"
        :class="{ 'is-active': cat.id === currentCategory?.id }"
      >
        {{ pickI18nText(cat.nameI18n, locale, cat.slug) }}
      </NuxtLink>
    </nav>

    <section class="n1-category__section">
      <div v-if="categoryProducts.length === 0" class="n1-category__empty">
        {{ getUiText(locale, 'noProducts') }}
      </div>
      <div v-else class="n1-category__grid">
        <article v-for="product in categoryProducts" :key="product.id" class="n1-card n1-product-card">
          <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)" class="n1-product-card__media">
            <img
              v-if="productImage(product)"
              :src="productImage(product)"
              :alt="productName(product)"
              class="n1-product-card__img"
            >
            <div v-else class="n1-product-card__placeholder">
              {{ productName(product).slice(0, 2) }}
            </div>
          </NuxtLink>
          <div class="n1-product-card__body">
            <h2 class="n1-product-card__title">
              <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)">
                {{ productName(product) }}
              </NuxtLink>
            </h2>
            <p v-if="productSummary(product)" class="n1-product-card__desc">
              {{ productSummary(product) }}
            </p>
            <div class="n1-product-card__foot">
              <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)" class="n1-btn n1-btn--outline n1-btn--xs">
                {{ getUiText(locale, 'viewDetails') }}
              </NuxtLink>
              <button
                type="button"
                class="n1-btn n1-btn--primary n1-btn--xs"
                @click="quickAddDefaultSku(product)"
              >
                {{ product.skus?.[0] && hasSku(product.skus[0].id) ? getUiText(locale, 'addedToInquiry') : getUiText(locale, 'addToInquiry') }}
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>

    <section v-if="modelComparisonRows.length > 0 || comparisonParamsHtml" class="n1-card n1-category__panel">
      <h2 class="n1-category__section-title">
        {{ getUiText(locale, 'modelComparison') }}
      </h2>
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-if="comparisonParamsHtml" class="n1-category__rich" v-html="comparisonParamsHtml" />
      <div v-if="modelComparisonRows.length > 0" class="n1-table-wrap">
        <table class="n1-compare-table">
          <thead>
            <tr>
              <th>{{ getUiText(locale, 'skuCode') }}</th>
              <th>{{ getUiText(locale, 'products') }}</th>
              <th>{{ getUiText(locale, 'specifications') }}</th>
              <th>{{ getUiText(locale, 'moq') }}</th>
              <th>{{ locale === 'zh-CN' ? '参考单价' : 'Ref. Price' }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in modelComparisonRows" :key="row.slug">
              <td class="n1-mono">
                {{ row.spuCode }}
              </td>
              <td>
                <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(row.slug)}`)">
                  {{ row.title }}
                </NuxtLink>
              </td>
              <td>{{ row.specsSummary }}</td>
              <td>{{ row.moq }}</td>
              <td>{{ row.price }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="buyingGuideHtml" class="n1-card n1-category__panel">
      <h2 class="n1-category__section-title">
        {{ getUiText(locale, 'buyingGuide') }}
      </h2>
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div class="n1-category__rich" v-html="buyingGuideHtml" />
    </section>

    <section class="n1-category__section">
      <InquiryForm :title="getUiText(locale, 'submitInquiry')" />
    </section>
  </main>
</template>

<style scoped>
.n1-category {
  padding-top: 28px;
  padding-bottom: 56px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.n1-breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--n1-color-text-muted);
  flex-wrap: wrap;
}

.n1-category__hero {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 24px;
  padding: 28px;
  align-items: center;
}

.n1-category__title {
  margin: 10px 0 10px;
  font-size: 30px;
}

.n1-category__desc {
  margin: 0 0 18px;
  color: var(--n1-color-text-muted);
  line-height: 1.6;
}

.n1-category__hero-media {
  aspect-ratio: 16 / 10;
  border-radius: var(--n1-radius-md);
  overflow: hidden;
  background-color: var(--n1-color-surface-alt);
}

.n1-category__hero-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.n1-category__pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.n1-cat-pill {
  display: inline-flex;
  align-items: center;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--n1-color-border);
  background-color: var(--n1-color-surface);
  color: var(--n1-color-text-muted);
  font-size: 13px;
  font-weight: 500;
}

.n1-cat-pill:hover,
.n1-cat-pill.is-active {
  border-color: var(--n1-color-primary);
  background-color: var(--n1-color-primary-soft);
  color: var(--n1-color-primary);
}

.n1-category__empty {
  padding: 40px;
  text-align: center;
  color: var(--n1-color-text-muted);
  border: 1px dashed var(--n1-color-border);
  border-radius: var(--n1-radius-md);
}

.n1-category__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 20px;
}

.n1-product-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.n1-product-card__media {
  aspect-ratio: 4 / 3;
  background-color: var(--n1-color-surface-alt);
  overflow: hidden;
}

.n1-product-card__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.n1-product-card__placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  font-weight: 700;
  color: var(--n1-color-text-muted);
}

.n1-product-card__body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}

.n1-product-card__title {
  margin: 0;
  font-size: 16px;
}

.n1-product-card__desc {
  margin: 0;
  font-size: 13px;
  color: var(--n1-color-text-muted);
  flex: 1;
}

.n1-product-card__foot {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.n1-category__panel {
  padding: 24px;
}

.n1-category__section-title {
  margin: 0 0 16px;
  font-size: 22px;
}

.n1-category__rich {
  color: var(--n1-color-text-muted);
  line-height: 1.7;
  margin-bottom: 16px;
}

.n1-table-wrap {
  overflow-x: auto;
}

.n1-compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.n1-compare-table th,
.n1-compare-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--n1-color-border);
  text-align: left;
}

.n1-mono {
  font-family: monospace;
  font-weight: 600;
}

.n1-btn--sm {
  padding: 7px 14px;
  font-size: 13px;
}

.n1-btn--xs {
  padding: 6px 12px;
  font-size: 12px;
}
</style>
