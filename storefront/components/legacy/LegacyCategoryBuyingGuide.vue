<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站分类选购指南与型号规格横向对比表组件（CategoryBuyingGuide.tsx 1:1 移植）
-->
<script setup lang="ts">
import { computed } from '#imports'
import { productDetails } from '~/utils/legacy/brand-and-catalog'
import type { LegacyProjectedCategory, LegacyProjectedProduct } from '~/utils/legacy/brand-and-catalog'
import { legacyDictionary } from '~/utils/legacy/dictionary'

const props = defineProps<{
  category: LegacyProjectedCategory
  products: LegacyProjectedProduct[]
  locale: string
}>()

const chinese = computed(() => props.locale === 'zh-CN')

const paragraphs = computed(() => (
  props.category.buyingGuide
    ? props.category.buyingGuide.trim().split(/\r?\n\s*\r?\n/).filter(Boolean)
    : []
))

const fields = computed(() => (
  [...new Set(
    (props.category.comparisonParameters || '')
      .split(/\r?\n/)
      .map(label => label.trim())
      .filter(Boolean),
  )].slice(0, 8)
))

const comparable = computed(() => {
  const dict = legacyDictionary(props.locale)
  return props.products
    .filter(p => !p.mock)
    .slice(0, 4)
    .map((product) => {
      const { rows } = productDetails(product, dict)
      const values = new Map(
        rows.map(row => [
          row.label.trim().toLowerCase(),
          [row.value.trim(), row.unit.trim()].filter(Boolean).join(' '),
        ]),
      )
      return { ...product, values }
    })
})

const parameterNames = computed(() => (
  fields.value.filter(field =>
    comparable.value.filter(item => item.values.has(field.toLowerCase())).length >= 2,
  )
))

const tableRows = computed(() => (
  comparable.value.filter(item =>
    parameterNames.value.some(field => item.values.has(field.toLowerCase())),
  )
))

const visible = computed(() => paragraphs.value.length > 0 || parameterNames.value.length > 0)
</script>

<template>
  <section v-if="visible" class="section wrap category-buying-guide">
    <div v-if="paragraphs.length > 0" class="category-guide-copy">
      <h2>{{ chinese ? '选购指南' : 'Buying guide' }}</h2>
      <p v-for="(para, idx) in paragraphs" :key="idx">
        {{ para }}
      </p>
    </div>

    <div v-if="parameterNames.length > 0">
      <h2 id="compare-models">
        {{ chinese ? '型号规格对比' : 'Compare model specifications' }}
      </h2>
      <div class="category-table-scroll" tabindex="0" role="region" aria-labelledby="compare-models">
        <table class="spec-table category-comparison">
          <thead>
            <tr>
              <th scope="col">
                {{ chinese ? '产品 / SKU' : 'Product / SKU' }}
              </th>
              <th v-for="field in parameterNames" :key="field" scope="col">
                {{ field }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="product in tableRows" :key="product.id">
              <th scope="row">
                <NuxtLink class="text-link" :to="`/${locale}/products/${product.slug}`">
                  {{ product.title }}
                </NuxtLink>
                <small>{{ product.skus.map(s => s.code).join(', ') }}</small>
              </th>
              <td v-for="field in parameterNames" :key="field">
                {{ product.values.get(field.toLowerCase()) || (chinese ? '请咨询' : 'Ask for details') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
