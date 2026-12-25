<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站首页视图组件 1:1 移植（PageViews.tsx HomeView + HomeCatalog）
-->
<script setup lang="ts">
import { computed } from '#imports'
import LegacyAnalyticsNotice from '~/components/legacy/LegacyAnalyticsNotice.vue'
import LegacyCta from '~/components/legacy/LegacyCta.vue'
import LegacyHero from '~/components/legacy/LegacyHero.vue'
import type { LegacyHeroSlide } from '~/components/legacy/LegacyHero.vue'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import LegacyProductCard from '~/components/legacy/LegacyProductCard.vue'
import type { StorefrontSiteInfo } from '~/types/storefront'
import {
  applicationsPhoto,
  defaultOemLabel,
  equipmentPhotoAlt,
  filterLegacyProducts,
  isPoenyhomeSite,
  navigationCategories,
} from '~/utils/legacy/brand-and-catalog'
import type {
  LegacyProjectedCategory,
  LegacyProjectedContent,
  LegacyProjectedProduct,
} from '~/utils/legacy/brand-and-catalog'
import { categoryDescendants, categoryTree } from '~/utils/legacy/category-tree'
import { legacyDictionary } from '~/utils/legacy/dictionary'
import { backpackCategorySlug } from '~/utils/legacy/procurement-guides'

const props = defineProps<{
  site: StorefrontSiteInfo
  locale: string
  categories: LegacyProjectedCategory[]
  products: LegacyProjectedProduct[]
  content: LegacyProjectedContent
}>()

const t = computed(() => legacyDictionary(props.locale))
const drinkware = computed(() => isPoenyhomeSite(props.site))
const roots = computed(() => props.categories.filter(c => !c.parentId))

const slides = computed<LegacyHeroSlide[]>(() => (
  props.content.heroSlides.flatMap((slide) => {
    if (!slide.enabled || !slide.title || !slide.imageUrl)
      return []
    const crop = drinkware.value
      ? /^poenyhome-hero-wide-(dino|bunny|tumbler)\.jpg$/.exec(slide.imageFilename ?? '')?.[1]
      : undefined
    const matchedCat = slide.categorySlug
      ? props.categories.find(item => item.slug === slide.categorySlug)
      : undefined
    return [{
      image: slide.imageUrl,
      ...(crop ? { mobileImage: `/assets/poenyhome/poenyhome-hero-wide-${crop}-mobile.jpg` } : {}),
      imageRatio: slide.imageWidth && slide.imageHeight ? slide.imageWidth / slide.imageHeight : undefined,
      title: slide.title,
      description: slide.description || '',
      label: matchedCat?.name || slide.categoryName || slide.title,
      href: `/${props.locale}/${matchedCat ? `categories/${matchedCat.slug}` : 'products'}`,
    }]
  })
))

const backpackCategory = computed(() => (
  props.categories.find(c => c.slug === backpackCategorySlug && Boolean(c.buyingGuide.trim()))
))

const rootCatalogGroups = computed(() => (
  roots.value.map(category => ({
    category,
    featured: filterLegacyProducts(
      props.products,
      props.categories,
      new URLSearchParams({ category: category.slug }),
    ).slice(0, 4),
  }))
))

const familyCards = computed(() => {
  const coverProducts = [
    ...props.products.filter(p => p.homePromoted && !p.mock),
    ...props.products.filter(p => !p.homePromoted && !p.mock),
  ]
  const tree = categoryTree(navigationCategories(props.categories))

  return roots.value.map((category, idx) => {
    const categoryIds = new Set(categoryDescendants(tree, category.slug).map(item => item.id))
    let photo: LegacyProjectedProduct['images'][number] | undefined
    for (const product of coverProducts) {
      if (!product.categories.some(id => categoryIds.has(id)))
        continue
      photo = product.images.find(img => !/\/mock-/i.test(img.url))
      if (photo)
        break
    }
    const children = props.categories.filter(child => child.parentId === category.id).slice(0, 3)
    return {
      category,
      index: idx,
      photo,
      children,
      href: `/${props.locale}/categories/${category.slug}`,
      pictureClass: category.slug === 'fire-safety' ? 'fire' : category.slug,
    }
  })
})

const promotion = computed(() => (
  props.locale === 'zh-CN'
    ? {
      heading: 'SafetyBackpack 不只是背包，它是你的安全百宝箱。',
      description: '我们提供全系列消防、安防与安全设备，应对每一项安全挑战。',
    }
    : {
      heading: 'SafetyBackpack is not just a bag. It is your treasure chest of safety.',
      description: 'We supply a full range of fire protection, security and safety equipment to meet your every safety challenge.',
    }
))
</script>

<template>
  <template v-if="drinkware">
    <LegacyHero v-if="slides.length > 0" :slides="slides" :locale="locale" drinkware />
    <div v-else class="wrap page-heading">
      <h1>Insulated bottles &amp; tumblers</h1>
    </div>

    <section class="poeny-oem-banner">
      <div class="wrap">
        <h2>Custom drinkware for your brand</h2>
        <NuxtLink class="btn" :to="`/${locale}/oem-odm`">
          {{ content.oemLabel || defaultOemLabel }}
        </NuxtLink>
      </div>
    </section>

    <LegacyAnalyticsNotice />

    <section class="section tint">
      <div class="wrap">
        <div class="section-head">
          <h2>{{ content.headline || 'Find your bottle' }}</h2>
          <NuxtLink class="text-link" :to="`/${locale}/products`">
            {{ t.all }}<LegacyIcon />
          </NuxtLink>
        </div>
        <p v-if="backpackCategory">
          <NuxtLink class="text-link" :to="`/${locale}/categories/${backpackCategory.slug}`">
            {{ backpackCategory.name }}<LegacyIcon :size="16" />
          </NuxtLink>
        </p>
        <section v-for="group in rootCatalogGroups" :key="group.category.id" class="home-catalog-group">
          <div class="section-head">
            <h3>{{ group.category.name }}</h3>
            <NuxtLink class="text-link" :to="`/${locale}/categories/${group.category.slug}`">
              {{ t.browse }}<LegacyIcon />
            </NuxtLink>
          </div>
          <div v-if="group.featured.length > 0" class="product-grid">
            <LegacyProductCard
              v-for="prod in group.featured"
              :key="prod.id"
              drinkware
              :product="prod"
              :site-id="site.id"
              :locale="locale"
              :t="t"
            />
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else>
    <LegacyHero :slides="slides" :locale="locale" />
    <LegacyAnalyticsNotice />

    <div class="sectors-strip">
      <div class="wrap">
        <NuxtLink
          v-for="(c, i) in roots"
          :key="c.id"
          class="sector-short"
          :to="`/${locale}/categories/${c.slug}`"
        >
          <span>0{{ i + 1 }}</span>
          <span>
            <strong>{{ c.name }}</strong>
            <small>{{ c.description }}</small>
          </span>
          <LegacyIcon :size="18" />
        </NuxtLink>
      </div>
    </div>

    <section v-if="roots.length > 0" class="section">
      <div class="wrap">
        <div class="section-head">
          <div>
            <div class="eyebrow">
              {{ t.family }}
            </div>
            <h2>{{ content.headline || (locale === 'zh-CN' ? '专业领域，同一份守护。' : 'Different fields. One purpose.') }}</h2>
          </div>
          <p>{{ content.intro }}</p>
        </div>

        <div class="category-grid">
          <article v-for="card in familyCards" :key="card.category.id" class="category-card">
            <NuxtLink
              v-if="card.photo"
              class="category-picture"
              :class="card.pictureClass"
              :to="card.href"
              :aria-label="card.category.name"
            >
              <span class="category-num">0{{ card.index + 1 }} / {{ t.products }}</span>
              <img
                :src="card.photo.url"
                :alt="card.photo.alt"
                width="400"
                height="300"
                loading="lazy"
              >
            </NuxtLink>
            <div class="category-content">
              <NuxtLink class="category-title" :to="card.href">
                <h3>{{ card.category.name }}</h3>
                <LegacyIcon />
              </NuxtLink>
              <p>{{ card.category.description }}</p>
              <div class="category-tags">
                <NuxtLink
                  v-for="child in card.children"
                  :key="child.id"
                  :to="`/${locale}/categories/${child.slug}`"
                >
                  {{ child.name }}
                </NuxtLink>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section class="section tint">
      <div class="wrap">
        <div class="section-head">
          <h2>{{ t.spotlight }}</h2>
          <NuxtLink class="text-link" :to="`/${locale}/products`">
            {{ t.all }}<LegacyIcon />
          </NuxtLink>
        </div>
        <p v-if="backpackCategory">
          <NuxtLink class="text-link" :to="`/${locale}/categories/${backpackCategory.slug}`">
            {{ backpackCategory.name }}<LegacyIcon :size="16" />
          </NuxtLink>
        </p>
        <section v-for="group in rootCatalogGroups" :key="group.category.id" class="home-catalog-group">
          <div class="section-head">
            <h3>{{ group.category.name }}</h3>
            <NuxtLink class="text-link" :to="`/${locale}/categories/${group.category.slug}`">
              {{ t.browse }}<LegacyIcon />
            </NuxtLink>
          </div>
          <div v-if="group.featured.length > 0" class="product-grid">
            <LegacyProductCard
              v-for="prod in group.featured"
              :key="prod.id"
              :product="prod"
              :site-id="site.id"
              :locale="locale"
              :t="t"
            />
          </div>
        </section>
      </div>
    </section>

    <section class="section">
      <div class="wrap home-solutions">
        <img
          class="solution-photo solution-photo--equipment"
          :src="applicationsPhoto"
          :alt="equipmentPhotoAlt(locale)"
          loading="lazy"
          width="1536"
          height="1024"
        >
        <div>
          <div class="eyebrow">
            {{ t.solutions }}
          </div>
          <h2>{{ promotion.heading }}</h2>
          <p>{{ promotion.description }}</p>
          <div class="application-links" />
          <NuxtLink class="text-link" :to="`/${locale}/solutions`">
            {{ t.solutions }}<LegacyIcon />
          </NuxtLink>
        </div>
      </div>
    </section>

    <LegacyCta :locale="locale" />
  </template>
</template>
