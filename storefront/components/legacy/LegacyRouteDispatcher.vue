<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站全路由分发与 SEO Metadata 引擎 1:1 移植（[[...segments]]/page.tsx + generateMetadata）
-->
<script setup lang="ts">
import { computed, createError, navigateTo, useHead, useRoute } from '#imports'
import LegacyBreadcrumbs from '~/components/legacy/LegacyBreadcrumbs.vue'
import LegacyBusinessContact from '~/components/legacy/LegacyBusinessContact.vue'
import LegacyCatalogView from '~/components/legacy/LegacyCatalogView.vue'
import LegacyEditorialViews from '~/components/legacy/LegacyEditorialViews.vue'
import LegacyEnquiryForm from '~/components/legacy/LegacyEnquiryForm.vue'
import LegacyEnquiryReceived from '~/components/legacy/LegacyEnquiryReceived.vue'
import LegacyHomeView from '~/components/legacy/LegacyHomeView.vue'
import LegacyProductView from '~/components/legacy/LegacyProductView.vue'
import LegacyStructuredData from '~/components/legacy/LegacyStructuredData.vue'
import { useLegacyProductsAsync } from '~/composables/useLegacyStorefrontData'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { storefrontFailure } from '~/utils/api'
import {
  brandLogo,
  brandName,
  capMaterials,
  catalogPage,
  companyName,
  editorialPageCopy,
  equipmentPhotoAlt,
  filterLegacyProducts,
  hasJoinGoalEditorial,
  homepageSharePhoto,
  isJoinGoalSite,
  isPoenyhomeSite,
  projectLegacyCategories,
  publicBrand,
  publicEditorialPaths,
  relatedLegacyProducts,
  resolveLegacySafetyRedirect,
  siteBusinessEmail,
} from '~/utils/legacy/brand-and-catalog'
import { legacyDictionary } from '~/utils/legacy/dictionary'
import { equipmentFaqCopy, findEquipmentFaq } from '~/utils/legacy/equipment-faqs'
import { guideCopy, procurementGuides } from '~/utils/legacy/procurement-guides'

const props = defineProps<{
  localeParam: string
  segments: string[]
}>()

const route = useRoute()
const { site, isPreview, primaryHost, supportedLocales } = useStorefrontContext()

// 1. Validate locale strictly against site.publicLocales (matching [[...segments]]/page.tsx context())
if (!site.value || !supportedLocales.value.includes(props.localeParam as 'en' | 'zh-CN')) {
  throw createError({ statusCode: 404, statusMessage: 'Not Found' })
}

const activeLocale = computed(() => props.localeParam)
const origin = computed(() => {
  const host = primaryHost.value || 'localhost'
  const protocol = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https'
  return `${protocol}://${host}`
})

// 2. Check legacy sentra-* -> safetybackpack-* product slug 301/308 redirect
if (
  isJoinGoalSite(site.value)
  && props.segments[0] === 'products'
  && props.segments.length === 2
  && props.segments[1]
) {
  const redirectedSlug = resolveLegacySafetyRedirect(props.segments[1])
  if (redirectedSlug) {
    await navigateTo(`/${props.localeParam}/products/${redirectedSlug}`, { redirectCode: 308 })
  }
}

const {
  asyncProducts,
  rawCategories,
  rawProducts,
  productsError,
  categories,
  products,
  content,
} = useLegacyProductsAsync()

const drinkware = computed(() => isPoenyhomeSite(site.value))
const t = computed(() => legacyDictionary(activeLocale.value))
const pathJoined = computed(() => props.segments.join('/'))
const pathWithSlash = computed(() => (props.segments.length > 0 ? `/${pathJoined.value}` : ''))
const section = computed(() => props.segments[0] ?? '')
const slug = computed(() => props.segments[1] ?? '')

const isHome = computed(() => props.segments.length === 0)
const isCatalog = computed(() => section.value === 'products' && props.segments.length === 1)
const isCategory = computed(() => section.value === 'categories' && props.segments.length === 2)
const isProduct = computed(() => section.value === 'products' && props.segments.length === 2)
const isOem = computed(() => drinkware.value && pathJoined.value === 'oem-odm')

// Build URLSearchParams from route.query (excluding preview_token)
const rawQueryParams = computed(() => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(route.query)) {
    if (key === 'preview_token' || key === 'previewToken')
      continue
    const list = Array.isArray(value) ? value : value != null ? [value] : []
    for (const entry of list) {
      if (typeof entry === 'string' && entry.length > 0)
        params.append(key, entry)
    }
  }
  return params
})

// Product lookup (distinguishes exists in site vs available in current locale)
const rawMatchedProduct = computed(() => {
  if (!isProduct.value)
    return null
  return (rawProducts.value ?? []).find(p => p.siteSlug === slug.value || p.spuCode === slug.value) ?? null
})
const currentProduct = computed(() => {
  if (!isProduct.value)
    return null
  return products.value.find(p => p.slug === slug.value) ?? null
})

if (isProduct.value && rawProducts.value && !rawMatchedProduct.value) {
  throw createError({ statusCode: 404, statusMessage: 'Product Not Found' })
}

const currentCategory = computed(() => {
  if (!isCategory.value)
    return undefined
  return categories.value.find(c => c.slug === slug.value)
})

if (isCategory.value && !currentCategory.value) {
  throw createError({ statusCode: 404, statusMessage: 'Category Not Found' })
}

const productCategory = computed(() => {
  if (!currentProduct.value)
    return undefined
  for (const cid of currentProduct.value.categories) {
    const found = categories.value.find(c => c.id === cid)
    if (found)
      return found
  }
  return undefined
})

const relatedProducts = computed(() => (
  currentProduct.value ? relatedLegacyProducts(products.value, currentProduct.value) : []
))

// Catalog filtering & facet options
const effectiveCatalogParams = computed(() => {
  const next = new URLSearchParams(rawQueryParams.value)
  if (!drinkware.value)
    next.delete('cap')
  if (currentCategory.value)
    next.set('category', currentCategory.value.slug)
  return next
})

const rawCatalogParamSize = computed(() => [...rawQueryParams.value.keys()].length)

const categoryScopedProducts = computed(() => {
  const scope = effectiveCatalogParams.value.get('category') || ''
  return filterLegacyProducts(
    products.value,
    categories.value,
    new URLSearchParams(scope ? { category: scope } : {}),
  )
})

const filteredCatalogProducts = computed(() => (
  filterLegacyProducts(products.value, categories.value, effectiveCatalogParams.value)
))

const filterOptions = computed(() => ({
  material: [...new Set(categoryScopedProducts.value.map(p => p.material.trim()).filter(Boolean))].sort(),
  application: [...new Set(categoryScopedProducts.value.flatMap(p => p.applications.map(v => v.trim())).filter(Boolean))].sort(),
  cap: drinkware.value
    ? [...new Set(categoryScopedProducts.value.flatMap(capMaterials).filter(Boolean))].sort()
    : [],
}))

// Editorial / static route resolution
const editorialAllowed = computed(() => publicEditorialPaths(site.value, activeLocale.value).includes(pathJoined.value))
const activeGuide = computed(() => (
  editorialAllowed.value && section.value === 'resources' && props.segments.length === 2
    ? procurementGuides.find(item => item.slug === slug.value)
    : undefined
))
const activeEquipmentFaq = computed(() => (
  editorialAllowed.value && section.value === 'resources' && props.segments.length === 2
    ? findEquipmentFaq(slug.value)
    : undefined
))

// Validate route existence (matching final notFound() in [[...segments]]/page.tsx)
const resolvedRouteKind = computed(() => {
  if (isHome.value)
    return 'home' as const
  if (isProduct.value)
    return 'product' as const
  if (isCatalog.value || isCategory.value)
    return 'catalog' as const
  if (isOem.value)
    return 'oem' as const
  if (hasJoinGoalEditorial(site.value, activeLocale.value)) {
    if (pathJoined.value === 'about')
      return 'editorial-about' as const
    if (pathJoined.value === 'solutions')
      return 'editorial-solutions' as const
    if (pathJoined.value === 'resources')
      return 'editorial-resources' as const
    if (section.value === 'resources' && props.segments.length === 2) {
      if (activeGuide.value)
        return 'editorial-guide' as const
      if (activeEquipmentFaq.value)
        return 'editorial-faq' as const
    }
  }
  if (pathJoined.value === 'enquiry/received')
    return 'enquiry-received' as const
  if (pathJoined.value === 'contact')
    return 'contact' as const
  if (pathJoined.value === 'enquiry')
    return 'enquiry' as const
  if (pathJoined.value === 'solutions')
    return 'generic-solutions' as const
  if (pathJoined.value === 'resources')
    return 'generic-resources' as const
  if (pathJoined.value === 'about' || pathJoined.value === 'privacy' || pathJoined.value === 'terms')
    return pathJoined.value as 'about' | 'privacy' | 'terms'
  return null
})

if (!resolvedRouteKind.value) {
  throw createError({ statusCode: 404, statusMessage: 'Page Not Found' })
}

// Organization JSON-LD on SafetyBackpack homepage
const companyJsonLd = computed<Record<string, unknown> | null>(() => {
  if (drinkware.value || !isHome.value || isPreview.value)
    return null
  const name = companyName(site.value, activeLocale.value)
  if (!name)
    return null
  const email = siteBusinessEmail(site.value)
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${origin.value}/#organization`,
    name,
    legalName: name,
    alternateName: isJoinGoalSite(site.value)
      ? [publicBrand(site.value, activeLocale.value), brandName(activeLocale.value === 'zh-CN' ? 'en' : 'zh-CN')]
      : publicBrand(site.value, activeLocale.value),
    url: origin.value,
    logo: `${origin.value}${brandLogo}`,
    ...(email ? { email } : {}),
  }
})

// 1:1 generateMetadata implementation
const metadata = computed(() => {
  const brand = publicBrand(site.value, activeLocale.value)
  const homepageTitle = drinkware.value
    ? 'Insulated Bottles & Tumblers'
    : activeLocale.value === 'zh-CN'
      ? '森林消防装备、背负式喷雾器与个人防护'
      : 'Wildland Firefighting Equipment, Backpack Sprayers & PPE'

  const fallbackDescription = drinkware.value
    ? 'Explore poenyhome insulated bottles, tumblers and custom drinkware.'
    : activeLocale.value === 'zh-CN'
      ? '浏览消防、救援与个人防护装备，查看产品图片、用途和规格。'
      : 'Explore firefighting, rescue and personal protective equipment. Browse product images, applications and specifications.'

  const editorialMeta = activeGuide.value
    ? guideCopy(activeGuide.value, activeLocale.value)
    : activeEquipmentFaq.value
      ? equipmentFaqCopy(activeEquipmentFaq.value, activeLocale.value)
      : editorialAllowed.value
        ? editorialPageCopy(activeLocale.value)[section.value as 'about' | 'solutions' | 'resources']
        : undefined

  const dictRecord = t.value as Record<string, string>
  const baseTitle = currentProduct.value?.seoTitle
    || currentCategory.value?.seoTitle
    || currentCategory.value?.name
    || (isOem.value
      ? 'OEM / ODM Drinkware'
      : isHome.value
        ? content.value.homeSeoTitle || homepageTitle
        : editorialMeta
          ? editorialMeta.title
          : section.value === 'enquiry'
            ? t.value.quote
            : dictRecord[section.value] || homepageTitle)

  const description = currentProduct.value?.seoDescription
    || currentCategory.value?.seoDescription
    || currentCategory.value?.description
    || (isHome.value && content.value.homeSeoDescription)
    || editorialMeta?.description
    || fallbackDescription

  const searchCheckParams = isCatalog.value || isCategory.value ? rawQueryParams.value : new URLSearchParams()
  const filterKeys = ['q', 'material', 'application', ...(drinkware.value ? ['cap'] : []), ...(isCatalog.value ? ['category'] : [])]
  const filtered = filterKeys.some(k => searchCheckParams.getAll(k).some(v => v.trim().length > 0))

  const requestedPage = searchCheckParams.get('page')
  let canonicalPage = ''
  let validPage = true
  if (!filtered && requestedPage && requestedPage !== '1') {
    const scope = currentCategory.value ? new URLSearchParams({ category: currentCategory.value.slug }) : new URLSearchParams()
    const publishedInScope = filterLegacyProducts(products.value, categories.value, scope)
    const { displayPage } = catalogPage(requestedPage, publishedInScope.length)
    validPage = requestedPage === String(displayPage)
    if (validPage && displayPage > 1)
      canonicalPage = `?page=${displayPage}`
  }

  const filteredCategory = isCatalog.value
    ? categories.value.find(item => item.slug === searchCheckParams.get('category'))
    : undefined
  const canonicalPath = filteredCategory ? `/categories/${filteredCategory.slug}` : pathWithSlash.value
  const canonical = `${origin.value}/${activeLocale.value}${canonicalPath}${canonicalPage}`

  const languages: { hreflang: string, href: string }[] = []
  if (!filtered && validPage && !canonicalPage && (!isProduct.value || currentProduct.value) && (!isCategory.value || currentCategory.value)) {
    const candidateLocales = currentProduct.value?.locales ?? supportedLocales.value
    let enUrl = ''
    for (const lang of candidateLocales) {
      if (!supportedLocales.value.includes(lang as 'en' | 'zh-CN'))
        continue
      if (currentCategory.value && lang !== activeLocale.value) {
        const langCats = projectLegacyCategories(rawCategories.value ?? [], lang)
        if (!langCats.some(item => item.id === currentCategory.value!.id))
          continue
      }
      if (editorialAllowed.value && !hasJoinGoalEditorial(site.value, lang))
        continue
      const url = `${origin.value}/${lang}${pathWithSlash.value}`
      languages.push({ hreflang: lang, href: url })
      if (lang === 'en')
        enUrl = url
    }
    if (enUrl)
      languages.push({ hreflang: 'x-default', href: enUrl })
  }

  const catalogPublic = isHome.value || isCatalog.value || Boolean(currentCategory.value) || Boolean(currentProduct.value && !currentProduct.value.mock)
  const indexable = !isPreview.value && !filtered && validPage && (catalogPublic || editorialAllowed.value || isOem.value)
  const followable = !isPreview.value && (indexable || filtered || !validPage)
  const robots = `${indexable ? 'index' : 'noindex'}, ${followable ? 'follow' : 'nofollow'}`

  const primaryImage = currentProduct.value?.images[0]?.url
    || currentCategory.value?.imageUrl
    || null
  const imageAlt = isHome.value && !drinkware.value ? equipmentPhotoAlt(activeLocale.value) : baseTitle
  let ogImageUrl = isHome.value && !drinkware.value ? `${origin.value}${homepageSharePhoto}` : ''
  if (primaryImage) {
    try {
      ogImageUrl = new URL(primaryImage, origin.value).href
    }
    catch {
      // ignore malformed primaryImage URL so SSR never throws 500
    }
  }

  const pageSuffix = canonicalPage
    ? (activeLocale.value === 'zh-CN' ? ` · 第 ${requestedPage} 页` : ` · Page ${requestedPage}`)
    : ''
  const fullTitle = `${baseTitle}${pageSuffix} | ${brand}`

  return {
    fullTitle,
    description,
    robots,
    canonical,
    languages,
    brand,
    ogType: activeGuide.value || activeEquipmentFaq.value ? 'article' : 'website',
    ogImageUrl,
    imageAlt,
  }
})

useHead({
  title: () => metadata.value.fullTitle,
  meta: () => {
    const m = metadata.value
    const tags: Array<{ name?: string, property?: string, content: string }> = [
      { name: 'description', content: m.description },
      { name: 'robots', content: m.robots },
      { property: 'og:title', content: m.fullTitle },
      { property: 'og:description', content: m.description },
      { property: 'og:url', content: m.canonical },
      { property: 'og:site_name', content: m.brand },
      { property: 'og:type', content: m.ogType },
    ]
    if (m.ogImageUrl) {
      tags.push({ property: 'og:image', content: m.ogImageUrl })
      tags.push({ property: 'og:image:alt', content: m.imageAlt })
    }
    if (isHome.value && m.ogImageUrl) {
      tags.push({ name: 'twitter:card', content: 'summary_large_image' })
      tags.push({ name: 'twitter:title', content: m.fullTitle })
      tags.push({ name: 'twitter:description', content: m.description })
      tags.push({ name: 'twitter:image', content: m.ogImageUrl })
    }
    return tags
  },
  link: () => {
    const m = metadata.value
    const links: Array<{ rel: string, href: string, hreflang?: string }> = [
      { rel: 'canonical', href: m.canonical },
      ...m.languages.map(item => ({ rel: 'alternate', hreflang: item.hreflang, href: item.href })),
    ]
    if (!drinkware.value) {
      links.push({ rel: 'icon', href: '/assets/favicon.svg' })
    }
    return links
  },
})

const businessEmail = computed(() => siteBusinessEmail(site.value))
const oemDefaultCopy = 'Tell us about your bottle design, branding or packaging. We can review your requirements and confirm the minimum order, sample options and lead time for your project.'

await asyncProducts
if (productsError.value) {
  throw createError(storefrontFailure(productsError.value))
}
if (isProduct.value && !rawMatchedProduct.value) {
  throw createError({ statusCode: 404, statusMessage: 'Product Not Found' })
}
</script>

<template>
  <!-- 1. Home -->
  <template v-if="resolvedRouteKind === 'home' && site">
    <LegacyStructuredData v-if="companyJsonLd" :data="companyJsonLd" />
    <LegacyHomeView
      :site="site"
      :locale="activeLocale"
      :categories="categories"
      :products="products"
      :content="content"
    />
  </template>

  <!-- 2. Product Detail -->
  <template v-else-if="resolvedRouteKind === 'product' && site">
    <div v-if="!currentProduct" class="wrap received">
      <h1>{{ t.unavailable }}</h1>
      <NuxtLink class="btn" :to="`/${activeLocale}/products`">
        {{ t.all }}
      </NuxtLink>
    </div>
    <LegacyProductView
      v-else
      :site="site"
      :locale="activeLocale"
      :product="currentProduct"
      :origin="origin"
      :category="productCategory"
      :related-products="relatedProducts"
      :preview="isPreview"
    />
  </template>

  <!-- 3. Catalog / Category -->
  <LegacyCatalogView
    v-else-if="resolvedRouteKind === 'catalog' && site"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :categories="categories"
    :products="filteredCatalogProducts"
    :category-products="categoryScopedProducts"
    :options="filterOptions"
    :category="currentCategory"
    :params="effectiveCatalogParams"
    :raw-param-size="rawCatalogParamSize"
  />

  <!-- 4. Poenyhome OEM / ODM -->
  <template v-else-if="resolvedRouteKind === 'oem' && site">
    <LegacyBreadcrumbs :locale="activeLocale" title="OEM / ODM" />
    <section class="section wrap poeny-oem-section">
      <div class="page-heading poeny-oem-heading">
        <h1>OEM / ODM drinkware</h1>
        <p class="preserve-lines">
          {{ content.oemDetails || oemDefaultCopy }}
        </p>
      </div>
      <LegacyEnquiryForm
        :site-id="site.id"
        :locale="activeLocale"
        :products="products"
        drinkware
        oem
      />
    </section>
  </template>

  <!-- 5. Enquiry Received -->
  <LegacyEnquiryReceived
    v-else-if="resolvedRouteKind === 'enquiry-received' && site"
    :locale="activeLocale"
    :site-id="site.id"
  />

  <!-- 6. Contact & Enquiry -->
  <template v-else-if="(resolvedRouteKind === 'contact' || resolvedRouteKind === 'enquiry') && site">
    <LegacyBreadcrumbs
      :locale="activeLocale"
      :title="resolvedRouteKind === 'contact' ? t.contact : t.quote"
    />
    <div class="wrap section">
      <h1>{{ resolvedRouteKind === 'contact' ? t.contact : t.quote }}</h1>
      <LegacyBusinessContact
        v-if="resolvedRouteKind === 'contact'"
        :copy="content.contact"
        :email="businessEmail"
        show-email
      />
      <LegacyEnquiryForm
        :site-id="site.id"
        :locale="activeLocale"
        :products="products"
        :drinkware="drinkware"
      />
    </div>
  </template>

  <!-- 7. Editorial / Policy Pages -->
  <LegacyEditorialViews
    v-else-if="site && resolvedRouteKind === 'editorial-about'"
    page-kind="about"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
  />
  <LegacyEditorialViews
    v-else-if="site && (resolvedRouteKind === 'editorial-solutions' || resolvedRouteKind === 'generic-solutions')"
    page-kind="solutions"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
  />
  <LegacyEditorialViews
    v-else-if="site && (resolvedRouteKind === 'editorial-resources' || resolvedRouteKind === 'generic-resources')"
    page-kind="resources"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
  />
  <LegacyEditorialViews
    v-else-if="site && resolvedRouteKind === 'editorial-guide' && activeGuide"
    page-kind="guide"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
    :guide="activeGuide"
  />
  <LegacyEditorialViews
    v-else-if="site && resolvedRouteKind === 'editorial-faq' && activeEquipmentFaq"
    page-kind="equipment-faq"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
    :faq="activeEquipmentFaq"
  />
  <LegacyEditorialViews
    v-else-if="site && (resolvedRouteKind === 'about' || resolvedRouteKind === 'privacy' || resolvedRouteKind === 'terms')"
    :page-kind="resolvedRouteKind"
    :site="site"
    :locale="activeLocale"
    :origin="origin"
    :content="content"
    :categories="categories"
    :products="products"
  />
</template>
