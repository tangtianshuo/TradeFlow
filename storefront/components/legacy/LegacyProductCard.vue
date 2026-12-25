<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站商品卡片与加入询价清单按钮组件 1:1 移植（Products.tsx + AddToEnquiry）
-->
<script setup lang="ts">
import { computed, ref } from '#imports'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import type { LegacyProjectedProduct } from '~/utils/legacy/brand-and-catalog'
import { readLegacyCart, writeLegacyCart } from '~/utils/legacy/cart'
import type { LegacyDictionary } from '~/utils/legacy/dictionary'

const props = withDefaults(defineProps<{
  product: LegacyProjectedProduct
  locale: string
  siteId: string
  t: LegacyDictionary
  enquiryEnabled?: boolean
  drinkware?: boolean
}>(), {
  enquiryEnabled: true,
  drinkware: false,
})

const added = ref(false)
const error = ref('')

const highlights = computed(() => (
  props.product.parameters
    .filter(row => row.label.trim() && row.value.trim())
    .slice(0, 2)
    .map(row => `${row.label} ${[row.value.trim(), row.unit.trim()].filter(Boolean).join(' ')}`)
))

const codeDisplay = computed(() => (
  props.drinkware
    ? (props.product.manufacturerModel || props.product.model)
    : (props.product.skus[0]?.code ?? '')
))

const firstSku = computed(() => props.product.skus[0])

function handleAddCompact() {
  if (!firstSku.value)
    return
  try {
    const items = readLegacyCart(props.siteId)
    if (!items.some(i => i.skuId === firstSku.value!.id)) {
      if (items.length >= 20) {
        error.value = props.locale === 'zh-CN' ? '最多20种SKU' : 'At most 20 SKUs'
        return
      }
      items.push({
        skuId: firstSku.value.id,
        quantity: 1,
        title: props.product.title,
        code: firstSku.value.code,
      })
      writeLegacyCart(props.siteId, items)
    }
    added.value = true
  }
  catch {
    error.value = props.locale === 'zh-CN'
      ? '无法保存本地清单，请允许浏览器存储。'
      : 'Unable to save locally. Please allow browser storage.'
  }
}
</script>

<template>
  <article class="product-card">
    <div class="product-img">
      <span class="product-code">{{ codeDisplay }}</span>
      <button
        v-if="enquiryEnabled && firstSku && (!drinkware || product.skus.length === 1)"
        type="button"
        class="add-small"
        :aria-label="`${t.add}: ${product.title}`"
        @click="handleAddCompact"
      >
        <LegacyIcon :name="added ? 'check' : 'plus'" :size="17" />
      </button>
      <span v-if="error" role="alert">{{ error }}</span>
      <NuxtLink :to="`/${locale}/products/${product.slug}`" class="product-image-link">
        <img
          v-if="product.images[0]"
          loading="lazy"
          :src="product.images[0].url"
          :alt="product.images[0].alt || product.title"
          width="300"
          height="260"
        >
      </NuxtLink>
    </div>
    <div class="product-info">
      <NuxtLink :to="`/${locale}/products/${product.slug}`">
        <div v-if="product.material" class="eyebrow">
          {{ product.material }}
        </div>
        <h3>{{ product.title }}</h3>
        <p v-if="highlights.length > 0">
          {{ highlights.join(' · ') }}
        </p>
      </NuxtLink>
      <NuxtLink class="product-bottom" :to="`/${locale}/products/${product.slug}`">
        {{ locale === 'zh-CN' ? '查看产品' : 'View product' }}
        <LegacyIcon :size="15" />
      </NuxtLink>
    </div>
  </article>
</template>
