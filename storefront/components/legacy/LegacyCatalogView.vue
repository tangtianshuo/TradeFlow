<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站产品目录与分类筛选列表组件 1:1 移植（PageViews.tsx CatalogView）
-->
<script setup lang="ts">
import { computed } from '#imports'
import LegacyBreadcrumbs from '~/components/legacy/LegacyBreadcrumbs.vue'
import LegacyCatalogFaq from '~/components/legacy/LegacyCatalogFaq.vue'
import LegacyCategoryBuyingGuide from '~/components/legacy/LegacyCategoryBuyingGuide.vue'
import LegacyCta from '~/components/legacy/LegacyCta.vue'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import LegacyProductCard from '~/components/legacy/LegacyProductCard.vue'
import type { StorefrontSiteInfo } from '~/types/storefront'
import {
  catalogPage,
  catalogPageSize,
  hasJoinGoalEditorial,
  isPoenyhomeSite,
  navigationCategories,
  publicBrand,
  siteBusinessEmail,
} from '~/utils/legacy/brand-and-catalog'
import type { LegacyProjectedCategory, LegacyProjectedProduct } from '~/utils/legacy/brand-and-catalog'
import { categoryTree, flattenCategories } from '~/utils/legacy/category-tree'
import { legacyDictionary } from '~/utils/legacy/dictionary'
import { backpackCategorySlug, guideCopy, procurementGuides } from '~/utils/legacy/procurement-guides'

const props = defineProps<{
  site: StorefrontSiteInfo
  locale: string
  origin: string
  categories: LegacyProjectedCategory[]
  products: LegacyProjectedProduct[]
  categoryProducts: LegacyProjectedProduct[]
  options: { material: string[], application: string[], cap: string[] }
  category?: LegacyProjectedCategory
  params: URLSearchParams
  rawParamSize: number
}>()

const t = computed(() => legacyDictionary(props.locale))
const drinkware = computed(() => isPoenyhomeSite(props.site))
const brand = computed(() => publicBrand(props.site, props.locale))
const businessEmail = computed(() => siteBusinessEmail(props.site))

const pagination = computed(() => catalogPage(props.params.get('page'), props.products.length))
const pages = computed(() => pagination.value.pages)
const displayPage = computed(() => pagination.value.displayPage)

const allHref = computed(() => `/${props.locale}/products`)
const targetHref = computed(() => (
  props.category ? `/${props.locale}/categories/${props.category.slug}` : allHref.value
))
const title = computed(() => props.category?.name || t.value.all)
const breadcrumbUrl = computed(() => `${props.origin}${targetHref.value}`)

const tree = computed(() => categoryTree(navigationCategories(props.categories)))
const flatCategoryOptions = computed(() => flattenCategories(tree.value))

const shownProducts = computed(() => (
  props.products.slice((displayPage.value - 1) * catalogPageSize, displayPage.value * catalogPageSize)
))

const hasFilters = computed(() => (
  (['q', 'material', 'application', 'cap'] as const).some(key =>
    props.params.getAll(key).some(val => val.trim().length > 0),
  )
))

function isChecked(key: 'material' | 'application' | 'cap', value: string): boolean {
  return props.params.getAll(key).map(v => v.trim()).includes(value)
}

function pageUrl(page: number): string {
  const next = new URLSearchParams(props.params)
  if (props.category)
    next.delete('category')
  if (page === 1)
    next.delete('page')
  else
    next.set('page', String(page))
  const qs = next.toString()
  return qs ? `${targetHref.value}?${qs}` : targetHref.value
}

const headingSubtitle = computed(() => {
  if (props.category?.description)
    return props.category.description
  if (drinkware.value)
    return 'Browse insulated bottles and tumblers by capacity, design or model.'
  return props.locale === 'zh-CN'
    ? '从日常防护到应急响应，为您的项目寻找合适的设备。'
    : 'From everyday prevention to emergency response, find the equipment your project needs.'
})
</script>

<template>
  <LegacyBreadcrumbs :locale="locale" :title="title" :url="breadcrumbUrl" />

  <div class="page-heading wrap">
    <div class="eyebrow">
      {{ brand }} / {{ t.products }}
    </div>
    <h1>{{ title }}</h1>
    <p>{{ headingSubtitle }}</p>
  </div>

  <div class="wrap catalog-tabs">
    <NuxtLink :to="allHref">
      {{ t.all }}
    </NuxtLink>
    <NuxtLink
      v-for="item in tree"
      :key="item.id"
      :to="`/${locale}/categories/${item.slug}`"
      :class="{ active: params.get('category') === item.slug }"
    >
      {{ item.name }}
    </NuxtLink>
  </div>

  <div class="wrap catalog-layout">
    <aside class="catalog-sidebar">
      <form :action="targetHref" class="filter-form">
        <h2>{{ t.filter }}</h2>

        <label for="catalog-q">{{ t.search }}</label>
        <input id="catalog-q" name="q" :value="params.get('q') || ''" maxlength="100">

        <template v-if="!category">
          <label for="category-filter">{{ t.products }}</label>
          <select id="category-filter" name="category" :value="params.get('category') || ''">
            <option value="">
              {{ t.all }}
            </option>
            <option
              v-for="{ category: item, depth } in flatCategoryOptions"
              :key="item.id"
              :value="item.slug"
            >
              {{ `${'— '.repeat(depth)}${item.name}` }}
            </option>
          </select>
        </template>

        <template v-for="key in (['material', 'application', 'cap'] as const)" :key="key">
          <fieldset v-if="options[key].length > 0" class="side-group">
            <legend>{{ key === 'cap' ? 'Cap material' : t[key] }}</legend>
            <label v-for="val in options[key]" :key="val" class="filter-check">
              <input
                type="checkbox"
                :name="key"
                :value="val"
                :checked="isChecked(key, val)"
              >
              {{ val }}
            </label>
          </fieldset>
        </template>

        <button class="btn" type="submit">
          {{ t.filter }}<LegacyIcon name="search" :size="16" />
        </button>
        <NuxtLink class="text-link" :to="targetHref">
          {{ t.reset }}
        </NuxtLink>
      </form>
    </aside>

    <div class="catalog-main">
      <div class="catalog-toolbar">
        <p><strong>{{ products.length }}</strong> {{ t.results }}</p>
        <span>{{ displayPage }} / {{ pages }}</span>
      </div>

      <div v-if="shownProducts.length > 0" class="product-grid">
        <LegacyProductCard
          v-for="prod in shownProducts"
          :key="prod.id"
          :drinkware="drinkware"
          :product="prod"
          :locale="locale"
          :site-id="site.id"
          :t="t"
        />
      </div>
      <div v-else class="empty-state">
        <h2>{{ t.noResults }}</h2>
        <NuxtLink class="btn" :to="targetHref">
          {{ t.reset }}
        </NuxtLink>
      </div>

      <nav v-if="pages > 1" class="pagination" :aria-label="locale === 'zh-CN' ? '分页' : 'Pagination'">
        <NuxtLink v-if="displayPage > 1" :to="pageUrl(displayPage - 1)">
          {{ t.previous }}
        </NuxtLink>
        <NuxtLink
          v-for="p in pages"
          :key="p"
          :aria-current="p === displayPage ? 'page' : undefined"
          :to="pageUrl(p)"
        >
          {{ p }}
        </NuxtLink>
        <NuxtLink v-if="displayPage < pages" :to="pageUrl(displayPage + 1)">
          {{ t.next }}
        </NuxtLink>
      </nav>
    </div>
  </div>

  <LegacyCategoryBuyingGuide
    v-if="category && displayPage === 1 && !hasFilters"
    :category="category"
    :products="categoryProducts"
    :locale="locale"
  />

  <section
    v-if="category?.slug === backpackCategorySlug && displayPage === 1 && !hasFilters && hasJoinGoalEditorial(site, locale)"
    class="section wrap editorial-index"
  >
    <h2>{{ locale === 'zh-CN' ? '森林消防背包采购指南' : 'Firefighting Backpack Buying Guides' }}</h2>
    <ul>
      <li v-for="guide in procurementGuides" :key="guide.slug">
        <NuxtLink class="text-link" :to="`/${locale}/resources/${guide.slug}`">
          {{ guideCopy(guide, locale).title }} →
        </NuxtLink>
      </li>
    </ul>
  </section>

  <LegacyCatalogFaq
    v-if="!drinkware && !category && rawParamSize === 0 && (locale === 'en' || locale === 'zh-CN')"
    :locale="locale"
    :business-email="businessEmail"
  />

  <LegacyCta v-if="!drinkware" :locale="locale" />
</template>
