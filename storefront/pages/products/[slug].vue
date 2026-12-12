<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站产品详情页：请求 /api/public/storefront/products/:slug，展示图集、公开规格与多 SKU 勾选加入询盘清单
-->
<script setup lang="ts">
import { computed, createError, reactive, ref, useAsyncData, useHead, useRoute } from '#imports'
import InquiryForm from '~/components/InquiryForm.vue'
import { useInquiryCart } from '~/composables/useInquiryCart'
import { useStorefrontApiBase, useStorefrontContext } from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  InquiryCartItem,
  StorefrontProductDetailResponse,
  StorefrontProductSummary,
  StorefrontSkuSpec,
} from '~/types/storefront'
import { sanitizeRichTextHtml, unwrapApiResponse } from '~/utils/api'
import { getUiText, pickI18nText } from '~/utils/i18n'

defineOptions({ name: 'StorefrontProductDetailPage' })

const route = useRoute()
const { site, locale, isPreview, previewToken } = useStorefrontContext()
const { addMany, addItem, hasSku, openDrawer } = useInquiryCart()

const productSlug = computed(() => String(route.params.slug || ''))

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

    const raw = await $fetch<ApiEnvelope<StorefrontProductDetailResponse | StorefrontProductSummary> | StorefrontProductDetailResponse | StorefrontProductSummary>(
      `${apiBase}/public/storefront/products/${encodeURIComponent(productSlug.value)}`,
      { query },
    )
    const unwrapped = unwrapApiResponse(raw)
    if (unwrapped && 'product' in unwrapped && unwrapped.product) {
      return unwrapped as StorefrontProductDetailResponse
    }
    return { product: unwrapped as StorefrontProductSummary } as StorefrontProductDetailResponse
  },
  { watch: [locale] },
)

if (error.value || !detailData.value?.product) {
  throw createError({ statusCode: 404, statusMessage: 'Product Not Found' })
}

const product = computed(() => detailData.value!.product!)
const productTitle = computed(() => pickI18nText(product.value.nameI18n, locale.value, product.value.name || product.value.slug))
const productSummary = computed(() => pickI18nText(product.value.summaryI18n, locale.value, product.value.summary || ''))
const productDescriptionHtml = computed(() => {
  const rawDesc = pickI18nText(product.value.descriptionI18n, locale.value, product.value.description || '')
  return sanitizeRichTextHtml(rawDesc)
})

const galleryImages = computed(() => {
  const list = [
    ...(product.value.coverImage ? [product.value.coverImage] : []),
    ...(product.value.images ?? []),
  ]
  return Array.from(new Set(list.filter(Boolean)))
})

const activeImageIndex = ref(0)
const activeImage = computed(() => galleryImages.value[activeImageIndex.value] || '')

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

const productSpecs = computed(() => normalizeSpecs(product.value.specs))
const skus = computed(() => (
  product.value.skus?.length
    ? product.value.skus
    : [{
      id: product.value.id,
      skuCode: product.value.code || product.value.slug,
      name: productTitle.value,
      unit: 'PCS',
      moq: 1,
    }]
))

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
    entries.push({
      productId: product.value.id,
      skuId: sku.id,
      skuCode: sku.skuCode,
      productName: productTitle.value,
      specSummary: specSummary || pickI18nText(sku.nameI18n, locale.value, sku.name || ''),
      quantity: getSkuQuantity(sku.id, sku.moq),
      unit: sku.unit || 'PCS',
    })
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
  addItem({
    productId: product.value.id,
    skuId: sku.id,
    skuCode: sku.skuCode,
    productName: productTitle.value,
    specSummary: specs.map((s) => `${s.label}: ${s.value}`).join(', '),
    quantity: getSkuQuantity(sku.id, sku.moq),
    unit: sku.unit || 'PCS',
  })
}

const hasAnyChecked = computed(() => Object.values(checkedSkus).some(Boolean))
const shouldNoIndex = computed(() => Boolean(isPreview.value || detailData.value?.isPreview))
const seoMeta = computed(() => detailData.value?.seo)
const canonicalUrl = computed(() => detailData.value?.canonical || seoMeta.value?.canonical || '')
const hreflangLinks = computed(() => detailData.value?.hreflang ?? seoMeta.value?.hreflang ?? [])

useHead({
  title: () => seoMeta.value?.title || `${productTitle.value} - ${site.value?.name || 'TradeFlow'}`,
  meta: () => {
    const tags: Array<{ name?: string; property?: string; content: string }> = []
    const desc = seoMeta.value?.description || productSummary.value
    if (desc) {
      tags.push({ name: 'description', content: desc })
      tags.push({ property: 'og:description', content: desc })
    }
    tags.push({ property: 'og:title', content: seoMeta.value?.title || productTitle.value })
    if (seoMeta.value?.ogImage || activeImage.value) {
      tags.push({ property: 'og:image', content: seoMeta.value?.ogImage || activeImage.value })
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
      if (item.href && item.hreflang) {
        links.push({ rel: 'alternate', hreflang: item.hreflang, href: item.href })
      }
    }
    return links
  },
})
</script>

<template>
  <main class="n1-container n1-detail">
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
        <span v-if="product.categoryName" class="n1-badge">{{ product.categoryName }}</span>
        <h1 class="n1-detail__title">
          {{ productTitle }}
        </h1>
        <p v-if="productSummary" class="n1-detail__summary">
          {{ productSummary }}
        </p>

        <div v-if="productSpecs.length > 0" class="n1-card n1-specs">
          <h2 class="n1-specs__title">
            {{ getUiText(locale, 'specifications') }}
          </h2>
          <dl class="n1-specs__list">
            <div v-for="spec in productSpecs" :key="spec.label" class="n1-specs__row">
              <dt>{{ spec.label }}</dt>
              <dd>{{ spec.value }}</dd>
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
              </td>
              <td>
                <div>{{ pickI18nText(sku.nameI18n, locale, sku.name || '-') }}</div>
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

    <section class="n1-detail__inquiry">
      <InquiryForm :title="getUiText(locale, 'submitInquiry')" />
    </section>
  </main>
</template>

<style scoped>
.n1-detail {
  padding-top: 36px;
  padding-bottom: 56px;
  display: flex;
  flex-direction: column;
  gap: 28px;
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
</style>
