<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 独立站产品目录共享视图（支持 /products 与 /{locale}/products）：分类筛选、关键词搜索、分页、多 SKU 勾选与筛选态 SEO 契约
-->
<script setup lang="ts">
import { computed, createError, reactive, ref, useAsyncData, useHead, useRoute, useRouter, watch } from '#imports'
import InquiryForm from '~/components/InquiryForm.vue'
import { useInquiryCart } from '~/composables/useInquiryCart'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  InquiryCartItem,
  StorefrontCategory,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { storefrontFailure, unwrapApiResponse } from '~/utils/api'
import { catalogQuery, galleryFor, inquiryItem, productTitleFor } from '~/utils/catalog'
import { getUiText, pickI18nText } from '~/utils/i18n'
import { buildLocalizedHreflangLinks, resolveCatalogSeoDirectives } from '~/utils/seo'

defineOptions({ name: 'StorefrontCatalogView' })

const route = useRoute()
const router = useRouter()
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
const { addItem, addMany, hasSku, openDrawer } = useInquiryCart()

function readQueryString(key: string): string {
  const raw = route.query[key]
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' ? value.trim() : ''
}

const pageSize = 12
const page = ref(Math.max(1, Number(readQueryString('page')) || 1))
const keywordInput = ref(readQueryString('keyword') || readQueryString('q'))
const activeKeyword = ref(keywordInput.value)
const activeCategorySlug = computed(() => readQueryString('category'))

watch(
  () => route.query,
  () => {
    const nextPage = Math.max(1, Number(readQueryString('page')) || 1)
    const nextKeyword = readQueryString('keyword') || readQueryString('q')
    page.value = nextPage
    keywordInput.value = nextKeyword
    activeKeyword.value = nextKeyword
  },
)

const checkedSkuIds = reactive<Record<string, boolean>>({})
const skuQuantities = reactive<Record<string, number>>({})

const { data: categoriesData } = await useAsyncData(
  () => `storefront-catalog-categories-${site.value?.id}-${previewToken.value || 'pub'}`,
  async () => {
    if (!site.value?.id)
      return [] as StorefrontCategory[]
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string> = { siteId: site.value.id }
    if (previewToken.value)
      query.previewToken = previewToken.value
    const headers = useStorefrontFetchHeaders()
    try {
      const raw = await $fetch<ApiEnvelope<StorefrontCategory[]> | StorefrontCategory[]>(
        `${apiBase}/public/storefront/categories`,
        { query, headers },
      )
      const unwrapped = unwrapApiResponse(raw)
      return Array.isArray(unwrapped) ? unwrapped : []
    }
    catch {
      return [] as StorefrontCategory[]
    }
  },
)

const categories = computed<StorefrontCategory[]>(() => categoriesData.value ?? [])
const activeCategory = computed<StorefrontCategory | null>(() => {
  if (!activeCategorySlug.value)
    return null
  const lower = activeCategorySlug.value.toLowerCase()
  return categories.value.find(cat => cat.slug.toLowerCase() === lower) ?? null
})

const { data: listData, pending, error } = await useAsyncData(
  () => `storefront-products-${site.value?.id}-${locale.value}-${page.value}-${activeKeyword.value}-${activeCategorySlug.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (!site.value?.id)
      return { list: [], total: 0 }
    const apiBase = useStorefrontApiBase()
    const query = catalogQuery(site.value.id, locale.value, page.value, pageSize)
    if (activeKeyword.value)
      query.keyword = activeKeyword.value
    if (previewToken.value)
      query.previewToken = previewToken.value

    const headers = useStorefrontFetchHeaders()
    const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
      `${apiBase}/public/storefront/products`,
      { query, headers },
    )
    return unwrapApiResponse(raw)
  },
  { watch: [locale, page, activeKeyword, activeCategorySlug] },
)

if (error.value)
  throw createError(storefrontFailure(error.value))

const products = computed<StorefrontProductSummary[]>(() => {
  const rawList = listData.value?.list ?? []
  const cat = activeCategory.value
  if (!cat)
    return rawList
  const hasCategoryIds = rawList.some(item => Array.isArray(item.categoryIds) && item.categoryIds.length > 0)
  if (!hasCategoryIds)
    return rawList
  return rawList.filter(item => item.categoryIds?.includes(cat.id))
})

const total = computed(() => (
  activeCategory.value
    ? products.value.length
    : (listData.value?.total ?? products.value.length)
))
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

function productName(product: StorefrontProductSummary): string {
  return productTitleFor(product, locale.value)
}

function productSummary(product: StorefrontProductSummary): string {
  return pickI18nText(product.summaryI18n, locale.value, '')
}

function productImage(product: StorefrontProductSummary): string {
  return galleryFor(product)[0] || ''
}

function getSkuQty(skuId: string, moq?: number): number {
  const q = skuQuantities[skuId]
  return q && q > 0 ? q : (moq && moq > 0 ? moq : 1)
}

function addSingleProductSku(product: StorefrontProductSummary) {
  const sku = product.skus?.[0]
  if (sku && product.productId)
    addItem(inquiryItem(product, sku, locale.value, getSkuQty(sku.id, sku.moq)))
}

const selectedCount = computed(() => products.value.reduce((sum, product) => sum + product.skus.filter(sku => checkedSkuIds[sku.id]).length, 0))

function addCheckedSkusToCart() {
  const entries: InquiryCartItem[] = []
  for (const product of products.value) {
    for (const sku of product.skus) {
      if (!checkedSkuIds[sku.id])
        continue
      entries.push(inquiryItem(product, sku, locale.value, getSkuQty(sku.id, sku.moq)))
      checkedSkuIds[sku.id] = false
    }
  }
  if (entries.length > 0) {
    addMany(entries)
    openDrawer()
  }
}

function submitSearch() {
  const trimmed = keywordInput.value.trim()
  const nextQuery: Record<string, string> = {}
  if (activeCategorySlug.value)
    nextQuery.category = activeCategorySlug.value
  if (trimmed)
    nextQuery.keyword = trimmed
  if (previewToken.value)
    nextQuery.preview_token = previewToken.value
  void router.push({ path: route.path, query: nextQuery })
}

function goToPage(nextPage: number) {
  const safePage = Math.min(totalPages.value, Math.max(1, nextPage))
  const nextQuery: Record<string, string> = {}
  if (activeCategorySlug.value)
    nextQuery.category = activeCategorySlug.value
  if (activeKeyword.value)
    nextQuery.keyword = activeKeyword.value
  if (safePage > 1)
    nextQuery.page = String(safePage)
  if (previewToken.value)
    nextQuery.preview_token = previewToken.value
  void router.push({ path: route.path, query: nextQuery })
}

const seoDirectives = computed(() => resolveCatalogSeoDirectives({
  query: route.query as Record<string, string | string[] | undefined>,
  host: primaryHost.value,
  locale: locale.value,
  usePrefix: isLocalePrefixMode.value,
  isPreview: isPreview.value,
}))

const hreflangLinks = computed(() => buildLocalizedHreflangLinks({
  host: primaryHost.value,
  path: seoDirectives.value.categorySlug
    ? `/categories/${encodeURIComponent(seoDirectives.value.categorySlug)}`
    : '/products',
  supportedLocales: supportedLocales.value,
  defaultLocale: site.value?.defaultLocale,
  usePrefix: isLocalePrefixMode.value,
}))

const pageTitle = computed(() => {
  const catName = activeCategory.value ? pickI18nText(activeCategory.value.nameI18n, locale.value, '') : ''
  const base = catName || getUiText(locale.value, 'products')
  return `${base} - ${site.value?.name || 'TradeFlow'}`
})

useHead({
  title: () => pageTitle.value,
  meta: () => {
    const tags: Array<{ name?: string, property?: string, content: string }> = [
      { property: 'og:title', content: pageTitle.value },
    ]
    if (seoDirectives.value.robots) {
      tags.push({ name: 'robots', content: seoDirectives.value.robots })
    }
    return tags
  },
  link: () => {
    const links: Array<{ rel: string, href: string, hreflang?: string }> = []
    if (seoDirectives.value.canonical) {
      links.push({ rel: 'canonical', href: seoDirectives.value.canonical })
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
  <main class="n1-container n1-catalog">
    <div class="n1-catalog__head">
      <div>
        <h1 class="n1-catalog__title">
          {{ activeCategory ? pickI18nText(activeCategory.nameI18n, locale, getUiText(locale, 'products')) : getUiText(locale, 'products') }}
        </h1>
        <p class="n1-catalog__sub">
          {{ getUiText(locale, 'selectSkuTip') }}
        </p>
      </div>

      <form class="n1-catalog__search" @submit.prevent="submitSearch">
        <input
          v-model="keywordInput"
          type="search"
          :placeholder="getUiText(locale, 'searchProducts')"
          class="n1-catalog__input"
        >
        <button type="submit" class="n1-btn n1-btn--primary">
          {{ getUiText(locale, 'search') }}
        </button>
      </form>
    </div>

    <nav v-if="categories.length > 0" class="n1-catalog__cats" aria-label="Product categories">
      <NuxtLink
        :to="resolveLink('/products')"
        class="n1-cat-pill"
        :class="{ 'is-active': !activeCategorySlug }"
      >
        {{ getUiText(locale, 'allCategories') }}
      </NuxtLink>
      <NuxtLink
        v-for="cat in categories"
        :key="cat.id"
        :to="resolveLink(`/categories/${encodeURIComponent(cat.slug)}`)"
        class="n1-cat-pill"
        :class="{ 'is-active': activeCategorySlug.toLowerCase() === cat.slug.toLowerCase() }"
      >
        {{ pickI18nText(cat.nameI18n, locale, cat.slug) }}
      </NuxtLink>
    </nav>

    <div v-if="selectedCount > 0" class="n1-catalog__bulk">
      <span>{{ selectedCount }} SKU(s)</span>
      <button type="button" class="n1-btn n1-btn--accent" @click="addCheckedSkusToCart">
        {{ getUiText(locale, 'addSelectedToInquiry') }}
      </button>
    </div>

    <div v-if="pending" class="n1-catalog__empty">
      ...
    </div>

    <div v-else-if="error" class="n1-catalog__empty" role="alert">
      {{ getUiText(locale, 'productLoadError') }}
    </div>
    <div v-else-if="products.length === 0" class="n1-catalog__empty">
      {{ getUiText(locale, 'noProducts') }}
    </div>

    <div v-else class="n1-catalog__grid">
      <article v-for="product in products" :key="product.id" class="n1-card n1-catalog-card">
        <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)" class="n1-catalog-card__media">
          <img
            v-if="productImage(product)"
            :src="productImage(product)"
            :alt="productName(product)"
            class="n1-catalog-card__img"
          >
          <div v-else class="n1-catalog-card__placeholder">
            {{ productName(product).slice(0, 2) }}
          </div>
        </NuxtLink>

        <div class="n1-catalog-card__body">
          <h2 class="n1-catalog-card__title">
            <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)">
              {{ productName(product) }}
            </NuxtLink>
          </h2>
          <p v-if="productSummary(product)" class="n1-catalog-card__desc">
            {{ productSummary(product) }}
          </p>

          <div v-if="product.skus?.length" class="n1-catalog-card__skus">
            <label
              v-for="sku in product.skus.slice(0, 3)"
              :key="sku.id"
              class="n1-sku-check"
            >
              <input v-model="checkedSkuIds[sku.id]" type="checkbox">
              <span class="n1-sku-check__code">{{ sku.skuCode }}</span>
              <input
                :value="getSkuQty(sku.id, sku.moq)"
                type="number"
                min="1"
                class="n1-sku-check__qty"
                @input="skuQuantities[sku.id] = Number(($event.target as HTMLInputElement).value)"
              >
            </label>
          </div>

          <div class="n1-catalog-card__foot">
            <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)" class="n1-btn n1-btn--outline n1-btn--xs">
              {{ getUiText(locale, 'viewDetails') }}
            </NuxtLink>
            <button
              type="button"
              class="n1-btn n1-btn--primary n1-btn--xs"
              @click="addSingleProductSku(product)"
            >
              {{ product.skus?.[0] && hasSku(product.skus[0].id) ? getUiText(locale, 'addedToInquiry') : getUiText(locale, 'addToInquiry') }}
            </button>
          </div>
        </div>
      </article>
    </div>

    <div v-if="totalPages > 1" class="n1-pagination">
      <button
        type="button"
        class="n1-btn n1-btn--outline"
        :disabled="page <= 1"
        @click="goToPage(page - 1)"
      >
        {{ getUiText(locale, 'previousPage') }}
      </button>
      <span>{{ page }} / {{ totalPages }}</span>
      <button
        type="button"
        class="n1-btn n1-btn--outline"
        :disabled="page >= totalPages"
        @click="goToPage(page + 1)"
      >
        {{ getUiText(locale, 'nextPage') }}
      </button>
    </div>

    <section class="n1-catalog__inquiry">
      <InquiryForm :title="getUiText(locale, 'submitInquiry')" />
    </section>
  </main>
</template>

<style scoped>
.n1-catalog {
  padding-top: 36px;
  padding-bottom: 48px;
}

.n1-catalog__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}

.n1-catalog__title {
  margin: 0 0 6px;
  font-size: 30px;
}

.n1-catalog__sub {
  margin: 0;
  color: var(--n1-color-text-muted);
  font-size: 14px;
}

.n1-catalog__search {
  display: flex;
  gap: 8px;
}

.n1-catalog__input {
  min-width: 240px;
  padding: 9px 12px;
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
  background-color: var(--n1-color-surface);
  color: var(--n1-color-text);
}

.n1-catalog__cats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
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
  transition: all 0.15s ease;
}

.n1-cat-pill:hover,
.n1-cat-pill.is-active {
  border-color: var(--n1-color-primary);
  background-color: var(--n1-color-primary-soft);
  color: var(--n1-color-primary);
}

.n1-catalog__bulk {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  margin-bottom: 20px;
  border-radius: var(--n1-radius-md);
  background-color: var(--n1-color-primary-soft);
  color: var(--n1-color-primary);
  font-weight: 600;
}

.n1-catalog__empty {
  padding: 48px;
  text-align: center;
  color: var(--n1-color-text-muted);
  border: 1px dashed var(--n1-color-border);
  border-radius: var(--n1-radius-md);
}

.n1-catalog__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 20px;
}

.n1-catalog-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.n1-catalog-card__media {
  aspect-ratio: 4 / 3;
  background-color: var(--n1-color-surface-alt);
  overflow: hidden;
}

.n1-catalog-card__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.n1-catalog-card__placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  font-weight: 700;
  color: var(--n1-color-text-muted);
}

.n1-catalog-card__body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}

.n1-catalog-card__title {
  margin: 0;
  font-size: 16px;
}

.n1-catalog-card__desc {
  margin: 0;
  font-size: 13px;
  color: var(--n1-color-text-muted);
  flex: 1;
}

.n1-catalog-card__skus {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: var(--n1-radius-sm);
  background-color: var(--n1-color-surface-alt);
}

.n1-sku-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.n1-sku-check__code {
  flex: 1;
  font-family: monospace;
}

.n1-sku-check__qty {
  width: 58px;
  padding: 3px 6px;
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
}

.n1-catalog-card__foot {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.n1-btn--xs {
  padding: 6px 12px;
  font-size: 12px;
}

.n1-pagination {
  margin-top: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
}

.n1-catalog__inquiry {
  margin-top: 48px;
}
</style>
