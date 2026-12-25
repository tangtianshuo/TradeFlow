<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 独立站产品详情共享视图（支持 /products/:slug 与 /{locale}/products/:slug）：多图切换、Product JSON-LD、双语 FAQ、公开规格与多 SKU 勾选询盘
-->
<script setup lang="ts">
import { computed, createError, reactive, ref, useAsyncData, useHead, useRoute, watch } from '#imports'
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
  StorefrontProductDetailResponse,
  StorefrontSkuSpec,
} from '~/types/storefront'
import {
  safeDecodeURIComponent,
  sanitizeRichTextHtml,
  serializeJsonLd,
  storefrontFailure,
  unwrapApiResponse,
} from '~/utils/api'
import { galleryFor, inquiryItem, productTitleFor } from '~/utils/catalog'
import { getUiText, pickI18nText } from '~/utils/i18n'
import { buildFaqJsonLd, buildLocalizedCanonicalUrl, buildLocalizedHreflangLinks, buildProductJsonLd } from '~/utils/seo'

defineOptions({ name: 'StorefrontProductDetailView' })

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
const { addMany, addItem, hasSku, openDrawer } = useInquiryCart()

const productSlug = computed(() => safeDecodeURIComponent(String(route.params.slug || '')).trim())

const { data: detailData, error } = await useAsyncData(
  () => `storefront-product-${site.value?.id}-${productSlug.value}-${locale.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (!site.value?.id || !productSlug.value)
      return null
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string> = {
      siteId: site.value.id,
      locale: locale.value,
    }
    if (previewToken.value)
      query.previewToken = previewToken.value

    const headers = useStorefrontFetchHeaders()
    const raw = await $fetch<ApiEnvelope<StorefrontProductDetailResponse> | StorefrontProductDetailResponse>(
      `${apiBase}/public/storefront/products/${encodeURIComponent(productSlug.value)}`,
      { query, headers },
    )
    return unwrapApiResponse(raw)
  },
  { watch: [locale, productSlug] },
)

if (error.value)
  throw createError(storefrontFailure(error.value))
if (!detailData.value?.productId)
  throw createError({ statusCode: 404, statusMessage: 'Product Not Found' })

const product = computed(() => detailData.value!)
const productTitle = computed(() => productTitleFor(product.value, locale.value))
const productSummary = computed(() => pickI18nText(product.value.summaryI18n, locale.value, ''))
const productDescriptionHtml = computed(() => sanitizeRichTextHtml(pickI18nText(product.value.descriptionI18n, locale.value, '')))
const galleryImages = computed(() => galleryFor(product.value))

const activeImageIndex = ref(0)
watch(productSlug, () => {
  activeImageIndex.value = 0
})
const activeImage = computed(() => galleryImages.value[activeImageIndex.value] || '')

const productParameters = computed(() => (
  (product.value.parameters ?? [])
    .map(param => ({
      label: pickI18nText(param.name, locale.value, ''),
      value: pickI18nText(param.value, locale.value, ''),
    }))
    .filter(item => item.label && item.value)
))

const productFaqs = computed(() => (
  (product.value.faqI18n ?? [])
    .map(item => ({
      question: pickI18nText(item.question, locale.value, ''),
      answer: pickI18nText(item.answer, locale.value, ''),
    }))
    .filter(item => item.question && item.answer)
))
const openFaqIndex = ref<number | null>(0)

function toggleFaq(index: number) {
  openFaqIndex.value = openFaqIndex.value === index ? null : index
}

function normalizeSpecs(raw: Record<string, unknown> | StorefrontSkuSpec[] | undefined): StorefrontSkuSpec[] {
  if (!raw)
    return []
  if (Array.isArray(raw))
    return raw.filter((item) => item && item.label)
  return Object.entries(raw).map(([label, value]) => ({
    label,
    value: String(value ?? ''),
  }))
}

const skus = computed(() => product.value.skus)

const checkedSkus = reactive<Record<string, boolean>>({})
const skuQtyMap = reactive<Record<string, number>>({})

function getSkuQuantity(skuId: string, moq?: number): number {
  const val = skuQtyMap[skuId]
  return val && val > 0 ? val : (moq && moq > 0 ? moq : 1)
}

function addSelectedSkus() {
  const entries: InquiryCartItem[] = []
  for (const sku of skus.value) {
    if (!checkedSkus[sku.id])
      continue
    const specs = normalizeSpecs(sku.specs)
    const specSummary = specs.map((s) => `${s.label}: ${s.value}`).join(', ')
    const entry = inquiryItem(product.value, sku, locale.value, getSkuQuantity(sku.id, sku.moq))
    if (specSummary)
      entry.specSummary = specSummary
    entries.push(entry)
    checkedSkus[sku.id] = false
  }

  if (entries.length > 0) {
    addMany(entries)
    openDrawer()
  }
}

function addSingleSku(skuId: string) {
  const sku = skus.value.find((s) => s.id === skuId)
  if (!sku)
    return
  const specs = normalizeSpecs(sku.specs)
  const entry = inquiryItem(product.value, sku, locale.value, getSkuQuantity(sku.id, sku.moq))
  if (specs.length)
    entry.specSummary = specs.map(s => `${s.label}: ${s.value}`).join(', ')
  addItem(entry)
}

const hasAnyChecked = computed(() => Object.values(checkedSkus).some(Boolean))
const shouldNoIndex = computed(() => Boolean(isPreview.value))
const seoMeta = computed(() => detailData.value?.seoI18n?.[locale.value] ?? detailData.value?.seoI18n?.[site.value?.defaultLocale ?? 'en'])

const fallbackProductPath = computed(() => `/products/${encodeURIComponent(product.value.siteSlug || productSlug.value)}`)

const canonicalUrl = computed(() => (
  detailData.value?.canonical
  || seoMeta.value?.canonical
  || buildLocalizedCanonicalUrl({
    host: primaryHost.value,
    path: fallbackProductPath.value,
    locale: locale.value,
    usePrefix: isLocalePrefixMode.value,
  })
))

const hreflangLinks = computed(() => {
  const fromApi = detailData.value?.hreflang ?? seoMeta.value?.hreflang
  if (fromApi && fromApi.length > 0)
    return fromApi
  return buildLocalizedHreflangLinks({
    host: primaryHost.value,
    path: fallbackProductPath.value,
    supportedLocales: supportedLocales.value,
    defaultLocale: site.value?.defaultLocale,
    usePrefix: isLocalePrefixMode.value,
  })
})

const productJsonLd = computed(() => buildProductJsonLd({
  product: product.value,
  site: site.value,
  locale: locale.value,
  canonicalUrl: canonicalUrl.value,
}))

const faqJsonLd = computed(() => buildFaqJsonLd(productFaqs.value))

useHead({
  title: () => seoMeta.value?.title || `${productTitle.value} - ${site.value?.name || 'TradeFlow'}`,
  meta: () => {
    const tags: Array<{ name?: string, property?: string, content: string }> = []
    const desc = seoMeta.value?.description || productSummary.value
    if (desc) {
      tags.push({ name: 'description', content: desc })
      tags.push({ property: 'og:description', content: desc })
    }
    tags.push({ property: 'og:title', content: seoMeta.value?.title || productTitle.value })
    tags.push({ property: 'og:type', content: 'product' })
    if (seoMeta.value?.ogImage || activeImage.value) {
      tags.push({ property: 'og:image', content: seoMeta.value?.ogImage || activeImage.value })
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
  script: () => {
    const scripts: Array<{ key: string, type: string, innerHTML: string }> = [
      {
        key: 'product-jsonld',
        type: 'application/ld+json',
        innerHTML: serializeJsonLd(productJsonLd.value),
      },
    ]
    if (faqJsonLd.value) {
      scripts.push({
        key: 'product-faq-jsonld',
        type: 'application/ld+json',
        innerHTML: serializeJsonLd(faqJsonLd.value),
      })
    }
    return scripts
  },
})
</script>

<template>
  <main class="n1-container n1-detail">
    <nav class="n1-breadcrumb" aria-label="Breadcrumb">
      <NuxtLink :to="resolveLink('/')">
        {{ getUiText(locale, 'home') }}
      </NuxtLink>
      <span>/</span>
      <NuxtLink :to="resolveLink('/products')">
        {{ getUiText(locale, 'products') }}
      </NuxtLink>
      <span>/</span>
      <span aria-current="page">{{ productTitle }}</span>
    </nav>

    <div class="n1-detail__top">
      <div class="n1-gallery">
        <div class="n1-card n1-gallery__stage">
          <img
            v-if="activeImage"
            :src="activeImage"
            :alt="productTitle"
            class="n1-gallery__img"
          >
          <div v-else class="n1-gallery__placeholder">
            {{ productTitle.slice(0, 2) }}
          </div>
        </div>

        <div v-if="galleryImages.length > 1" class="n1-gallery__thumbs">
          <button
            v-for="(img, idx) in galleryImages"
            :key="img"
            type="button"
            class="n1-gallery__thumb"
            :class="{ 'is-active': idx === activeImageIndex }"
            @click="activeImageIndex = idx"
          >
            <img :src="img" :alt="`${productTitle} ${idx + 1}`">
          </button>
        </div>
      </div>

      <div class="n1-detail__info">
        <span v-if="product.brandName" class="n1-badge">{{ product.brandName }}</span>
        <h1 class="n1-detail__title">
          {{ productTitle }}
        </h1>
        <p v-if="productSummary" class="n1-detail__summary">
          {{ productSummary }}
        </p>

        <div v-if="productParameters.length > 0" class="n1-card n1-specs">
          <h2 class="n1-specs__title">
            {{ getUiText(locale, 'keyParameters') }}
          </h2>
          <dl class="n1-specs__list">
            <div v-for="param in productParameters" :key="param.label" class="n1-specs__row">
              <dt>{{ param.label }}</dt>
              <dd>{{ param.value }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>

    <section class="n1-card n1-sku-section">
      <div class="n1-sku-section__head">
        <div>
          <h2 class="n1-sku-section__title">
            {{ getUiText(locale, 'skuTable') }}
          </h2>
          <p class="n1-sku-section__tip">
            {{ getUiText(locale, 'selectSkuTip') }}
          </p>
        </div>
        <button
          type="button"
          class="n1-btn n1-btn--primary"
          :disabled="!hasAnyChecked"
          @click="addSelectedSkus"
        >
          {{ getUiText(locale, 'addSelectedToInquiry') }}
        </button>
      </div>

      <div class="n1-table-wrap">
        <table class="n1-sku-table">
          <thead>
            <tr>
              <th />
              <th>{{ getUiText(locale, 'skuCode') }}</th>
              <th>{{ getUiText(locale, 'skuName') }}</th>
              <th>{{ getUiText(locale, 'moq') }}</th>
              <th>{{ getUiText(locale, 'quantity') }}</th>
              <th>{{ getUiText(locale, 'unit') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="sku in skus" :key="sku.id">
              <td>
                <input v-model="checkedSkus[sku.id]" type="checkbox">
              </td>
              <td class="n1-mono">
                {{ sku.skuCode }}
                <div v-if="sku.referencePrice != null">
                  {{ sku.referencePrice }} {{ sku.currency }}
                </div>
              </td>
              <td>
                <div>{{ pickI18nText(sku.nameI18n, locale, '-') }}</div>
                <div v-if="normalizeSpecs(sku.specs).length > 0" class="n1-sku-specs-inline">
                  {{ normalizeSpecs(sku.specs).map((s) => `${s.label}: ${s.value}`).join(' · ') }}
                </div>
              </td>
              <td>{{ sku.moq || 1 }}</td>
              <td>
                <input
                  :value="getSkuQuantity(sku.id, sku.moq)"
                  type="number"
                  min="1"
                  class="n1-qty-input"
                  @input="skuQtyMap[sku.id] = Number(($event.target as HTMLInputElement).value)"
                >
              </td>
              <td>{{ sku.unit || 'PCS' }}</td>
              <td>
                <button
                  type="button"
                  class="n1-btn n1-btn--outline n1-btn--xs"
                  @click="addSingleSku(sku.id)"
                >
                  {{ hasSku(sku.id) ? getUiText(locale, 'addedToInquiry') : getUiText(locale, 'addToInquiry') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="productDescriptionHtml" class="n1-card n1-detail__desc">
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-html="productDescriptionHtml" />
    </section>

    <section v-if="productFaqs.length > 0" class="n1-detail__faq">
      <h2 class="n1-detail__section-title">
        {{ getUiText(locale, 'productFaq') }}
      </h2>
      <div class="n1-faq-list">
        <div v-for="(item, idx) in productFaqs" :key="idx" class="n1-card n1-faq-item">
          <button
            type="button"
            class="n1-faq-item__q"
            :aria-expanded="openFaqIndex === idx"
            @click="toggleFaq(idx)"
          >
            <span>{{ item.question }}</span>
            <span class="n1-faq-item__sign">{{ openFaqIndex === idx ? '−' : '+' }}</span>
          </button>
          <div v-if="openFaqIndex === idx" class="n1-faq-item__a">
            {{ item.answer }}
          </div>
        </div>
      </div>
    </section>

    <section class="n1-detail__inquiry">
      <InquiryForm :title="getUiText(locale, 'submitInquiry')" />
    </section>
  </main>
</template>

<style scoped>
.n1-detail {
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

.n1-breadcrumb a:hover {
  color: var(--n1-color-primary);
}

.n1-detail__top {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 28px;
}

.n1-gallery__stage {
  aspect-ratio: 4 / 3;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--n1-color-surface-alt);
}

.n1-gallery__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.n1-gallery__placeholder {
  font-size: 36px;
  font-weight: 700;
  color: var(--n1-color-text-muted);
}

.n1-gallery__thumbs {
  margin-top: 12px;
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.n1-gallery__thumb {
  width: 68px;
  height: 68px;
  padding: 0;
  border: 2px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
  overflow: hidden;
  cursor: pointer;
  background: transparent;
}

.n1-gallery__thumb.is-active {
  border-color: var(--n1-color-primary);
}

.n1-gallery__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.n1-detail__title {
  margin: 10px 0 12px;
  font-size: 30px;
}

.n1-detail__summary {
  margin: 0 0 20px;
  color: var(--n1-color-text-muted);
}

.n1-specs {
  padding: 18px;
}

.n1-specs__title {
  margin: 0 0 12px;
  font-size: 16px;
}

.n1-specs__list {
  margin: 0;
}

.n1-specs__row {
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--n1-color-border);
  font-size: 13px;
}

.n1-specs__row:last-child {
  border-bottom: none;
}

.n1-specs__row dt {
  color: var(--n1-color-text-muted);
  font-weight: 600;
}

.n1-specs__row dd {
  margin: 0;
}

.n1-sku-section {
  padding: 22px;
}

.n1-sku-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.n1-sku-section__title {
  margin: 0 0 4px;
  font-size: 20px;
}

.n1-sku-section__tip {
  margin: 0;
  font-size: 13px;
  color: var(--n1-color-text-muted);
}

.n1-table-wrap {
  overflow-x: auto;
}

.n1-sku-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.n1-sku-table th,
.n1-sku-table td {
  padding: 12px 10px;
  border-bottom: 1px solid var(--n1-color-border);
  text-align: left;
  vertical-align: middle;
}

.n1-mono {
  font-family: monospace;
  font-weight: 600;
}

.n1-sku-specs-inline {
  font-size: 12px;
  color: var(--n1-color-text-muted);
  margin-top: 2px;
}

.n1-qty-input {
  width: 72px;
  padding: 6px 8px;
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
}

.n1-btn--xs {
  padding: 6px 12px;
  font-size: 12px;
}

.n1-detail__desc {
  padding: 24px;
}

.n1-detail__section-title {
  margin: 0 0 16px;
  font-size: 22px;
}

.n1-faq-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.n1-faq-item__q {
  width: 100%;
  border: none;
  background: transparent;
  padding: 16px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-color-text);
  cursor: pointer;
}

.n1-faq-item__sign {
  font-size: 18px;
  color: var(--n1-color-primary);
}

.n1-faq-item__a {
  padding: 0 20px 16px;
  font-size: 14px;
  color: var(--n1-color-text-muted);
}
</style>
