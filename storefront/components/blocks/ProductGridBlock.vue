<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: PRODUCT_GRID 区块组件：展示站点精选产品网格并支持快速加入询盘清单或跳转详情
-->
<script setup lang="ts">
import { computed, useAsyncData } from '#imports'
import { useInquiryCart } from '~/composables/useInquiryCart'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  StorefrontPageBlock,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { unwrapApiResponse } from '~/utils/api'
import { resolveBlockContent } from '~/utils/block'
import { catalogQuery, galleryFor, inquiryItem, productTitleFor } from '~/utils/catalog'
import { getUiText, pickI18nText } from '~/utils/i18n'

const props = defineProps<{
  block: StorefrontPageBlock
  inlineProducts?: StorefrontProductSummary[]
}>()

const { site, locale, previewToken, resolveLink } = useStorefrontContext()
const { addItem, hasSku } = useInquiryCart()

const content = computed(() => resolveBlockContent(props.block, locale.value))
const title = computed(() => String(content.value.title || getUiText(locale.value, 'products')))
const subtitle = computed(() => String(content.value.subtitle || ''))

const collectionId = computed(() => {
  const cfg = props.block.config
  return typeof cfg?.collectionId === 'string' ? cfg.collectionId : ''
})
const limit = computed(() => {
  const raw = props.block.config?.limit
  return typeof raw === 'number' && raw > 0 ? raw : 8
})

const hasInline = computed(() => {
  const contentProducts = Array.isArray(content.value.products)
    ? (content.value.products as StorefrontProductSummary[])
    : []
  return contentProducts.length > 0 || (props.inlineProducts?.length ?? 0) > 0
})

const { data: fetchedProducts, error } = await useAsyncData(
  () => `block-products-${site.value?.id}-${props.block.blockKey}-${locale.value}-${collectionId.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (hasInline.value || !site.value?.id)
      return []
    const apiBase = useStorefrontApiBase()
    const query = catalogQuery(site.value.id, locale.value, 1, limit.value)
    if (collectionId.value)
      query.collectionId = collectionId.value
    if (previewToken.value)
      query.previewToken = previewToken.value

    const headers = useStorefrontFetchHeaders()
    const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
      `${apiBase}/public/storefront/products`,
      { query, headers },
    )
    return unwrapApiResponse(raw).list
  },
  { watch: [locale] },
)

const products = computed<StorefrontProductSummary[]>(() => {
  const rows = Array.isArray(content.value.products) && content.value.products.length
    ? content.value.products as StorefrontProductSummary[]
    : props.inlineProducts?.length ? props.inlineProducts : fetchedProducts.value ?? []
  return rows.filter(row => row.productId && row.siteSlug && row.skus?.length)
})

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
</script>

<template>
  <section class="n1-block">
    <div class="n1-container">
      <div class="n1-block__head">
        <div>
          <h2 class="n1-block__title">
            {{ title }}
          </h2>
          <p v-if="subtitle" class="n1-block__subtitle">
            {{ subtitle }}
          </p>
        </div>
        <NuxtLink :to="resolveLink('/products')" class="n1-btn n1-btn--outline">
          {{ getUiText(locale, 'viewDetails') }} &rarr;
        </NuxtLink>
      </div>

      <div v-if="error" class="n1-empty-box" role="alert">
        {{ getUiText(locale, 'productLoadError') }}
      </div>
      <div v-else-if="products.length === 0" class="n1-empty-box">
        {{ getUiText(locale, 'noProducts') }}
      </div>

      <div v-else class="n1-product-grid">
        <article v-for="product in products" :key="product.id" class="n1-card n1-product-card">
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
            <h3 class="n1-product-card__title">
              <NuxtLink :to="resolveLink(`/products/${encodeURIComponent(product.siteSlug)}`)">
                {{ productName(product) }}
              </NuxtLink>
            </h3>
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
    </div>
  </section>
</template>

<style scoped>
.n1-block {
  padding: 48px 0;
}

.n1-block__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
  flex-wrap: wrap;
}

.n1-block__title {
  margin: 0 0 6px;
  font-size: 26px;
}

.n1-block__subtitle {
  margin: 0;
  color: var(--n1-color-text-muted);
}

.n1-empty-box {
  padding: 32px;
  text-align: center;
  border: 1px dashed var(--n1-color-border);
  border-radius: var(--n1-radius-md);
  color: var(--n1-color-text-muted);
}

.n1-product-grid {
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

.n1-btn--xs {
  padding: 6px 12px;
  font-size: 12px;
}
</style>
