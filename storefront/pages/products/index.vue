<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站产品目录页：请求 /api/public/storefront/products，支持搜索、分页与多 SKU 勾选加入询盘清单
-->
<script setup lang="ts">
import { computed, reactive, ref, useAsyncData, useHead } from '#imports'
import InquiryForm from '~/components/InquiryForm.vue'
import { useInquiryCart } from '~/composables/useInquiryCart'
import { useStorefrontApiBase, useStorefrontContext } from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  InquiryCartItem,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { unwrapApiResponse } from '~/utils/api'
import { getUiText, pickI18nText } from '~/utils/i18n'

defineOptions({ name: 'StorefrontProductsIndexPage' })

const { site, locale, isPreview, previewToken, resolveLink } = useStorefrontContext()
const { addItem, addMany, hasSku, openDrawer } = useInquiryCart()

const page = ref(1)
const pageSize = 12
const keywordInput = ref('')
const activeKeyword = ref('')

const checkedSkuIds = reactive<Record<string, boolean>>({})
const skuQuantities = reactive<Record<string, number>>({})

const { data: listData, pending } = await useAsyncData(
  () => `storefront-products-${site.value?.id}-${locale.value}-${page.value}-${activeKeyword.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (!site.value?.id)
      return { items: [], total: 0, page: 1, pageSize }
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string | number> = {
      siteId: site.value.id,
      locale: locale.value,
      page: page.value,
      pageSize,
    }
    if (activeKeyword.value)
      query.keyword = activeKeyword.value
    if (previewToken.value)
      query.previewToken = previewToken.value

    const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
      `${apiBase}/public/storefront/products`,
      { query },
    )
    return unwrapApiResponse(raw)
  },
  { watch: [locale, page, activeKeyword] },
)

const products = computed<StorefrontProductSummary[]>(() => (
  listData.value?.items ?? listData.value?.list ?? listData.value?.records ?? []
))
const total = computed(() => listData.value?.total ?? products.value.length)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

function productName(product: StorefrontProductSummary): string {
  return pickI18nText(product.nameI18n, locale.value, product.name || product.slug)
}

function productSummary(product: StorefrontProductSummary): string {
  return pickI18nText(product.summaryI18n, locale.value, product.summary || '')
}

function productImage(product: StorefrontProductSummary): string {
  return product.coverImage || product.images?.[0] || ''
}

function getSkuQty(skuId: string, moq?: number): number {
  const q = skuQuantities[skuId]
  return q && q > 0 ? q : (moq && moq > 0 ? moq : 1)
}

function addSingleProductSku(product: StorefrontProductSummary) {
  const firstSku = product.skus?.[0]
  const skuId = firstSku?.id || product.id
  addItem({
    productId: product.id,
    skuId,
    skuCode: firstSku?.skuCode || product.code || product.slug,
    productName: productName(product),
    quantity: getSkuQty(skuId, firstSku?.moq),
    unit: firstSku?.unit || 'PCS',
  })
}

const selectedCount = computed(() => Object.values(checkedSkuIds).filter(Boolean).length)

function addCheckedSkusToCart() {
  const entries: InquiryCartItem[] = []
  for (const product of products.value) {
    const skus = product.skus?.length
      ? product.skus
      : [{ id: product.id, skuCode: product.code || product.slug, unit: 'PCS' }]
    for (const sku of skus) {
      if (!checkedSkuIds[sku.id])
        continue
      entries.push({
        productId: product.id,
        skuId: sku.id,
        skuCode: sku.skuCode,
        productName: productName(product),
        specSummary: pickI18nText(sku.nameI18n, locale.value, sku.name || ''),
        quantity: getSkuQty(sku.id, sku.moq),
        unit: sku.unit || 'PCS',
      })
      checkedSkuIds[sku.id] = false
    }
  }
  if (entries.length > 0) {
    addMany(entries)
    openDrawer()
  }
}

function submitSearch() {
  page.value = 1
  activeKeyword.value = keywordInput.value.trim()
}

useHead({
  title: () => `${getUiText(locale.value, 'products')} - ${site.value?.name || 'TradeFlow'}`,
  meta: () => (isPreview.value ? [{ name: 'robots', content: 'noindex, nofollow' }] : []),
})
</script>

<template>
  <main class="n1-container n1-catalog">
    <div class="n1-catalog__head">
      <div>
        <h1 class="n1-catalog__title">
          {{ getUiText(locale, 'products') }}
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

    <div v-if="selectedCount > 0" class="n1-catalog__bulk">
      <span>{{ selectedCount }} SKU(s)</span>
      <button type="button" class="n1-btn n1-btn--accent" @click="addCheckedSkusToCart">
        {{ getUiText(locale, 'addSelectedToInquiry') }}
      </button>
    </div>

    <div v-if="pending" class="n1-catalog__empty">
      ...
    </div>

    <div v-else-if="products.length === 0" class="n1-catalog__empty">
      {{ getUiText(locale, 'noProducts') }}
    </div>

    <div v-else class="n1-catalog__grid">
      <article v-for="product in products" :key="product.id" class="n1-card n1-catalog-card">
        <NuxtLink :to="resolveLink(`/products/${product.slug}`)" class="n1-catalog-card__media">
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
            <NuxtLink :to="resolveLink(`/products/${product.slug}`)">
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
            <NuxtLink :to="resolveLink(`/products/${product.slug}`)" class="n1-btn n1-btn--outline n1-btn--xs">
              {{ getUiText(locale, 'viewDetails') }}
            </NuxtLink>
            <button
              type="button"
              class="n1-btn n1-btn--primary n1-btn--xs"
              @click="addSingleProductSku(product)"
            >
              {{ hasSku(product.skus?.[0]?.id || product.id) ? getUiText(locale, 'addedToInquiry') : getUiText(locale, 'addToInquiry') }}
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
        @click="page -= 1"
      >
        {{ getUiText(locale, 'previousPage') }}
      </button>
      <span>{{ page }} / {{ totalPages }}</span>
      <button
        type="button"
        class="n1-btn n1-btn--outline"
        :disabled="page >= totalPages"
        @click="page += 1"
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
  margin-bottom: 24px;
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
