<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站商品详情页完整组件 1:1 移植（ProductView + ProductGallery + ProductConversion + ProductDetails + RelatedProducts）
-->
<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import LegacyBreadcrumbs from '~/components/legacy/LegacyBreadcrumbs.vue'
import LegacyCta from '~/components/legacy/LegacyCta.vue'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import LegacyProductCard from '~/components/legacy/LegacyProductCard.vue'
import LegacyStructuredData from '~/components/legacy/LegacyStructuredData.vue'
import type { StorefrontSiteInfo } from '~/types/storefront'
import { sanitizeSafeUrl } from '~/utils/api'
import {
  hasJoinGoalEditorial,
  isJoinGoalSite,
  isPoenyhomeSite,
  productDetails,
} from '~/utils/legacy/brand-and-catalog'
import type { LegacyProjectedCategory, LegacyProjectedProduct } from '~/utils/legacy/brand-and-catalog'
import { readLegacyCart, writeLegacyCart } from '~/utils/legacy/cart'
import { legacyDictionary } from '~/utils/legacy/dictionary'
import { backpackCategorySlug, backpackRfqGuideSlug } from '~/utils/legacy/procurement-guides'

const props = withDefaults(defineProps<{
  site: StorefrontSiteInfo
  locale: string
  product: LegacyProjectedProduct
  origin: string
  category?: Pick<LegacyProjectedCategory, 'slug' | 'name'>
  relatedProducts?: LegacyProjectedProduct[]
  preview?: boolean
}>(), {
  category: undefined,
  relatedProducts: () => [],
  preview: false,
})

const t = computed(() => legacyDictionary(props.locale))
const drinkware = computed(() => isPoenyhomeSite(props.site))

// Gallery state
const selectedImageIndex = ref(0)
const activeImageIndex = computed(() => (
  props.product.images[selectedImageIndex.value] ? selectedImageIndex.value : 0
))
const activeImage = computed(() => props.product.images[activeImageIndex.value])
const galleryLabel = computed(() => (props.locale === 'zh-CN' ? '产品图片' : 'Product images'))
function thumbAriaLabel(idx: number, alt: string): string {
  return props.locale === 'zh-CN'
    ? `查看图片 ${idx + 1}：${alt}`
    : `View image ${idx + 1}: ${alt}`
}

// SKU & conversion state
const selectedSkuId = ref(props.product.skus[0]?.id ?? '')
const added = ref(false)
const cartError = ref('')
const copied = ref(false)

watch(
  () => props.product.slug,
  () => {
    selectedImageIndex.value = 0
    selectedSkuId.value = props.product.skus[0]?.id ?? ''
    added.value = false
    cartError.value = ''
    copied.value = false
  },
)

watch(selectedSkuId, () => {
  added.value = false
  cartError.value = ''
})

const selectedSku = computed(() => (
  props.product.skus.find(s => s.id === selectedSkuId.value) ?? props.product.skus[0]
))

const activeDestination = computed(() => {
  const raw = props.product.external.find(d => d.skuId === selectedSkuId.value)
    ?? props.product.external.find(d => !d.skuId)
  if (!raw)
    return undefined
  const safeUrl = sanitizeSafeUrl(raw.url)
  return safeUrl ? { ...raw, url: safeUrl } : undefined
})

const safeDocuments = computed(() => (
  props.product.documents
    .map(doc => ({
      ...doc,
      url: sanitizeSafeUrl(doc.url, { allowRelative: true }),
    }))
    .filter(doc => Boolean(doc.url))
))

const productUrl = computed(() => `${props.origin}/${props.locale}/products/${props.product.slug}`)
const whatsappDigits = computed(() => (props.product.whatsapp || '').replace(/[^\d]/g, ''))

const whatsappHref = computed(() => {
  if (!whatsappDigits.value || !selectedSku.value)
    return ''
  const msg = props.locale === 'zh-CN'
    ? `您好，我想了解 ${props.product.title}（SKU: ${selectedSku.value.code}）。${productUrl.value}`
    : `Hello, I would like to know more about ${props.product.title} (SKU: ${selectedSku.value.code}). ${productUrl.value}`
  return `https://wa.me/${whatsappDigits.value}?text=${encodeURIComponent(msg)}`
})

function handleAddToEnquiry() {
  if (!selectedSku.value)
    return
  try {
    const items = readLegacyCart(props.site.id)
    if (!items.some(i => i.skuId === selectedSku.value!.id)) {
      if (items.length >= 20) {
        cartError.value = props.locale === 'zh-CN' ? '最多20种SKU' : 'At most 20 SKUs'
        return
      }
      items.push({
        skuId: selectedSku.value.id,
        quantity: 1,
        title: props.product.title,
        code: selectedSku.value.code,
      })
      writeLegacyCart(props.site.id, items)
    }
    added.value = true
  }
  catch {
    cartError.value = props.locale === 'zh-CN'
      ? '无法保存本地清单，请允许浏览器存储。'
      : 'Unable to save locally. Please allow browser storage.'
  }
}

async function copyPhone() {
  if (!whatsappDigits.value || typeof navigator === 'undefined')
    return
  try {
    await navigator.clipboard.writeText(`+${whatsappDigits.value}`)
    copied.value = true
  }
  catch {
    copied.value = false
  }
}

const parsedDetails = computed(() => productDetails(props.product, t.value))
const showBackpackGuides = computed(() => (
  !props.product.mock
  && props.category?.slug === backpackCategorySlug
  && hasJoinGoalEditorial(props.site, props.locale)
))

const productJsonLd = computed<Record<string, unknown> | null>(() => {
  if (props.preview || props.product.mock)
    return null
  const model = props.product.manufacturerModel || (isJoinGoalSite(props.site) ? undefined : props.product.model)
  const imageUrls = props.product.images
    .map((img) => {
      try {
        return new URL(img.url, props.origin).href
      }
      catch {
        return ''
      }
    })
    .filter(Boolean)
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: props.product.title,
    description: props.product.summary,
    url: productUrl.value,
    ...(imageUrls.length > 0 ? { image: imageUrls } : {}),
    ...(props.product.skus.length === 1 && props.product.skus[0] ? { sku: props.product.skus[0].code } : {}),
    ...(model ? { model } : {}),
    ...(props.product.productBrand ? { brand: { '@type': 'Brand', name: props.product.productBrand } } : {}),
    ...(props.product.material ? { material: props.product.material } : {}),
  }
})
</script>

<template>
  <LegacyStructuredData v-if="productJsonLd" :data="productJsonLd" />

  <LegacyBreadcrumbs
    :locale="locale"
    :title="product.title"
    :category="category"
    :url="preview ? undefined : productUrl"
  />

  <section class="detail-top">
    <div class="wrap detail-layout">
      <div class="product-gallery">
        <div class="detail-image">
          <img
            v-if="activeImage"
            :src="activeImage.url"
            :alt="activeImage.alt || product.title"
            width="650"
            height="550"
            fetchpriority="high"
          >
        </div>
        <div
          v-if="product.images.length > 1"
          class="gallery product-gallery-thumbnails"
          role="group"
          :aria-label="galleryLabel"
        >
          <button
            v-for="(image, idx) in product.images"
            :key="`${image.url}:${idx}`"
            type="button"
            class="product-gallery-thumbnail"
            :aria-pressed="activeImageIndex === idx"
            :aria-label="thumbAriaLabel(idx, image.alt || product.title)"
            @click="selectedImageIndex = idx"
          >
            <img
              :src="image.url"
              alt=""
              loading="lazy"
              width="120"
              height="100"
            >
          </button>
        </div>
      </div>

      <div class="detail-copy">
        <div class="eyebrow">
          {{ drinkware ? (product.manufacturerModel || product.model) : (product.skus[0]?.code ?? '') }}
        </div>
        <h1>{{ product.title }}</h1>
        <p class="product-summary">
          {{ product.summary }}
        </p>

        <ul v-if="product.features.length > 0" class="feature-list">
          <li v-for="(feat, idx) in product.features" :key="idx">
            <LegacyIcon name="check" :size="18" />{{ feat }}
          </li>
        </ul>

        <p v-if="preview" class="notice">
          {{ locale === 'zh-CN' ? '已保存草稿预览 · 转化入口在预览中停用' : 'Saved draft preview · Conversion links disabled' }}
        </p>

        <div v-else class="conversion">
          <label for="sku-select">SKU</label>
          <select id="sku-select" v-model="selectedSkuId">
            <option v-for="s in product.skus" :key="s.id" :value="s.id">
              {{ drinkware && s.parameters.length > 0
                ? `${s.parameters.map(row => row.value).join(' · ')} — ${s.code}`
                : s.code }}
            </option>
          </select>

          <div class="primary-conversion">
            <button
              type="button"
              class="btn btn-red"
              :aria-label="`${t.add}: ${product.title}`"
              @click="handleAddToEnquiry"
            >
              {{ added ? (locale === 'zh-CN' ? '已加入清单' : 'Added to list') : t.add }}
              <LegacyIcon :name="added ? 'check' : 'plus'" :size="17" />
            </button>
            <span v-if="added" role="status">
              <NuxtLink class="text-link" :to="`/${locale}/enquiry`">{{ t.quote }} →</NuxtLink>
            </span>
            <span v-if="cartError" role="alert">{{ cartError }}</span>
            <NuxtLink class="btn btn-outline" :to="`/${locale}/enquiry?sku=${selectedSkuId}`">
              {{ t.send }}<LegacyIcon name="mail" :size="17" />
            </NuxtLink>
          </div>

          <div v-if="drinkware" class="primary-conversion">
            <NuxtLink class="btn btn-outline" :to="`/${locale}/oem-odm?sku=${selectedSkuId}`">
              OEM / ODM
            </NuxtLink>
          </div>

          <div class="secondary-conversion">
            <div v-if="whatsappDigits">
              <a
                class="btn btn-outline"
                :href="whatsappHref"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ t.whatsapp }}<LegacyIcon name="external" :size="16" />
              </a>
              <div class="phone-copy">
                <span>
                  <template v-if="product.whatsappRegion">{{ product.whatsappRegion }} · </template>
                  {{ product.whatsappDisplay ?? `+${whatsappDigits}` }}
                </span>
                <button type="button" @click="copyPhone">
                  {{ copied ? t.copied : t.copy }}
                </button>
              </div>
              <small>{{ locale === 'zh-CN' ? '打开聊天后，请自行确认发送。' : 'Review and send the message in WhatsApp.' }}</small>
            </div>

            <a
              v-if="activeDestination"
              class="btn btn-outline"
              target="_blank"
              rel="noopener noreferrer"
              :href="activeDestination.url"
            >
              {{ activeDestination.kind === 'store' ? t.store : t.external }} · {{ activeDestination.platform }}
              <LegacyIcon name="external" :size="16" />
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section
    v-if="parsedDetails.overview.length > 0 || parsedDetails.lists.length > 0 || parsedDetails.rows.length > 0"
    class="section tint"
  >
    <div :class="parsedDetails.rows.length > 0 && (parsedDetails.overview.length > 0 || parsedDetails.lists.length > 0) ? 'wrap detail-panel' : 'wrap'">
      <div v-if="parsedDetails.overview.length > 0 || parsedDetails.lists.length > 0">
        <template v-if="parsedDetails.overview.length > 0">
          <h2>{{ t.productOverview }}</h2>
          <p v-for="(para, idx) in parsedDetails.overview" :key="idx" class="preserve-lines">
            {{ para }}
          </p>
        </template>
        <section v-for="(list, idx) in parsedDetails.lists" :key="idx">
          <h2>{{ list.title }}</h2>
          <ul>
            <li v-for="(item, itemIdx) in list.items" :key="itemIdx">
              {{ item }}
            </li>
          </ul>
        </section>
      </div>

      <div v-if="parsedDetails.rows.length > 0">
        <h2>{{ t.specs }}</h2>
        <table class="spec-table">
          <tbody>
            <tr v-for="(row, idx) in parsedDetails.rows" :key="idx">
              <th scope="row">
                {{ row.label }}
              </th>
              <td>{{ [row.value.trim(), row.unit.trim()].filter(Boolean).join(' ') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section v-if="showBackpackGuides" class="section wrap editorial-index">
    <h2>{{ locale === 'zh-CN' ? '比较规格与准备询价' : 'Compare specifications and prepare an RFQ' }}</h2>
    <ul>
      <li>
        <NuxtLink class="text-link" :to="`/${locale}/categories/${backpackCategorySlug}#compare-models`">
          {{ locale === 'zh-CN' ? '对比背包型号规格' : 'Compare backpack model specifications' }} →
        </NuxtLink>
      </li>
      <li>
        <NuxtLink class="text-link" :to="`/${locale}/resources/${backpackRfqGuideSlug}`">
          {{ locale === 'zh-CN' ? '批量采购询价清单' : 'Bulk order RFQ checklist' }} →
        </NuxtLink>
      </li>
    </ul>
  </section>

  <section v-if="safeDocuments.length > 0" class="section wrap">
    <h2>{{ t.downloads }}</h2>
    <div class="resource-grid">
      <a
        v-for="(doc, idx) in safeDocuments"
        :key="idx"
        class="resource-card"
        :href="doc.url"
        target="_blank"
        rel="noopener noreferrer"
      >
        <LegacyIcon name="download" />
        <h3>{{ doc.alt || product.title }}</h3>
      </a>
    </div>
  </section>

  <section v-if="product.faq.length > 0" class="section wrap faq-section">
    <h2>{{ t.faq }}</h2>
    <details v-for="(f, idx) in product.faq" :key="idx">
      <summary>{{ f.question }}</summary>
      <p>{{ f.answer }}</p>
    </details>
  </section>

  <section v-if="relatedProducts.length > 0" class="section wrap">
    <div class="section-head">
      <h2>{{ t.related }}</h2>
      <NuxtLink :to="`/${locale}/products`">
        {{ t.all }}
      </NuxtLink>
    </div>
    <div class="product-grid">
      <LegacyProductCard
        v-for="rel in relatedProducts"
        :key="rel.id"
        :drinkware="drinkware"
        :product="rel"
        :locale="locale"
        :site-id="site.id"
        :t="t"
      />
    </div>
  </section>

  <LegacyCta v-if="!drinkware" :locale="locale" />
</template>
