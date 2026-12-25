<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站编辑页、应用场景、资料中心、采购指南、8 个双语设备 FAQ 与隐私条款页组件 1:1 移植（EditorialPages.tsx + [[...segments]]/page.tsx）
-->
<script setup lang="ts">
import { computed } from '#imports'
import LegacyBreadcrumbs from '~/components/legacy/LegacyBreadcrumbs.vue'
import LegacyBusinessContact from '~/components/legacy/LegacyBusinessContact.vue'
import LegacyCta from '~/components/legacy/LegacyCta.vue'
import LegacyStructuredData from '~/components/legacy/LegacyStructuredData.vue'
import type { StorefrontSiteInfo } from '~/types/storefront'
import { sanitizeSafeUrl } from '~/utils/api'
import {
  companyName,
  editorialPageCopy,
  hasJoinGoalEditorial,
  publicBrand,
  siteBusinessEmail,
} from '~/utils/legacy/brand-and-catalog'
import type {
  LegacyProjectedCategory,
  LegacyProjectedContent,
  LegacyProjectedProduct,
} from '~/utils/legacy/brand-and-catalog'
import { legacyDictionary } from '~/utils/legacy/dictionary'
import { equipmentFaqCopy, equipmentFaqs } from '~/utils/legacy/equipment-faqs'
import type { EquipmentFaq } from '~/utils/legacy/equipment-faqs'
import { backpackCategorySlug, guideCopy, procurementGuides } from '~/utils/legacy/procurement-guides'
import type { ProcurementGuide } from '~/utils/legacy/procurement-guides'

const props = defineProps<{
  pageKind: 'about' | 'solutions' | 'resources' | 'guide' | 'equipment-faq' | 'privacy' | 'terms'
  site: StorefrontSiteInfo
  locale: string
  origin: string
  content: LegacyProjectedContent
  categories: LegacyProjectedCategory[]
  products: LegacyProjectedProduct[]
  guide?: ProcurementGuide
  faq?: EquipmentFaq
}>()

const zh = computed(() => props.locale === 'zh-CN')
const t = computed(() => legacyDictionary(props.locale))
const joinGoalEditorial = computed(() => hasJoinGoalEditorial(props.site, props.locale))
const brand = computed(() => publicBrand(props.site, props.locale))
const orgName = computed(() => companyName(props.site, props.locale))
const businessEmail = computed(() => siteBusinessEmail(props.site))
const editorialCopy = computed(() => editorialPageCopy(props.locale))

const applications = [
  {
    id: 'wildland-readiness',
    categories: [backpackCategorySlug, 'wildland-tools'],
    en: {
      title: 'Wildland firefighting readiness',
      description: 'For a forestry or site-response equipment list, compare backpack sprayer capacity, loaded weight and storage dimensions. Record the cap and hose types so replacements can be ordered against the original model.',
    },
    'zh-CN': {
      title: '森林消防备勤',
      description: '编制林场或现场应急装备清单时，可对比背负式喷雾器的容量、满载重量和收纳尺寸，并记录盖口与软管接口，便于按原型号采购备件。',
    },
  },
  {
    id: 'waterfront-rescue',
    categories: ['water-rescue', 'lighting'],
    en: {
      title: 'Waterfront and facility rescue kits',
      description: 'For a site near water, list equipment by location and intended use. Record the model, quantity and the applicable project standard for each line, and confirm storage requirements with the site team.',
    },
    'zh-CN': {
      title: '临水场所与设施救援装备',
      description: '为临水场所编制采购清单时，按布置位置和用途列出设备，逐项记录型号、数量及项目适用标准，并与现场团队确认储存要求。',
    },
  },
  {
    id: 'industrial-ppe',
    categories: ['protective-clothing', 'head-eye-protection', 'hand-foot-protection'],
    en: {
      title: 'Industrial PPE replenishment',
      description: 'Prepare a size and quantity breakdown by role. For protective clothing, eyewear and gloves, request the documentation for the exact model and confirm suitability against your workplace risk assessment.',
    },
    'zh-CN': {
      title: '工业场所个人防护用品补货',
      description: '按岗位统计防护服、护目镜和手套的尺码与数量。索取对应型号的技术资料，并依据工作场所的风险评估核对适用性。',
    },
  },
]

const aboutFallback = computed(() => (
  zh.value
    ? '杰杰高为消防作业、应急救援和工业防护提供装备，产品范围包括森林消防工具、消防水带与水枪、水域救援装备及个人防护用品。'
    : 'JOIN GOAL supplies equipment for firefighting, emergency rescue and industrial protection, including wildland tools, fire hoses and nozzles, water rescue equipment and personal protective equipment.'
))

// Resources page projections
const backpacksCat = computed(() => props.categories.find(c => c.slug === backpackCategorySlug))
const backpackModels = computed(() => (
  backpacksCat.value
    ? props.products.filter(p => !p.mock && p.categories.includes(backpacksCat.value!.id))
    : []
))
const resourceDocs = computed(() => (
  props.products
    .filter(p => !p.mock)
    .flatMap(product => product.documents
      .map(doc => ({
        doc: { ...doc, url: sanitizeSafeUrl(doc.url, { allowRelative: true }) },
        product,
      }))
      .filter(entry => Boolean(entry.doc.url)))
))

// Guide page projections
const activeGuideCopy = computed(() => (props.guide ? guideCopy(props.guide, props.locale) : null))
const relatedGuide = computed(() => (
  props.guide ? procurementGuides.find(item => item.slug !== props.guide!.slug) : undefined
))
const guideArticleSchema = computed<Record<string, unknown> | null>(() => {
  if (!props.guide || !activeGuideCopy.value)
    return null
  const url = `${props.origin}/${props.locale}/resources/${props.guide.slug}`
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    mainEntityOfPage: url,
    headline: activeGuideCopy.value.title,
    description: activeGuideCopy.value.description,
    inLanguage: props.locale,
    author: { '@id': `${props.origin}/#organization` },
    publisher: { '@id': `${props.origin}/#organization` },
  }
})

// Equipment FAQ projections
const activeFaqCopy = computed(() => (props.faq ? equipmentFaqCopy(props.faq, props.locale) : null))
const faqQuestions = computed(() => {
  if (!props.faq)
    return []
  const productsBySku = new Map(
    props.products
      .filter(p => !p.mock)
      .flatMap(product => product.skus.map(sku => [sku.code, product] as const)),
  )
  return props.faq.questions.map(q => ({
    id: q.id,
    ...equipmentFaqCopy(q, props.locale),
    products: [
      ...new Set(
        q.products
          .map(code => productsBySku.get(`SAFETYBACKPACK-${code}`))
          .filter((p): p is LegacyProjectedProduct => Boolean(p)),
      ),
    ],
  }))
})
const faqRelatedCategories = computed(() => {
  if (!props.faq)
    return []
  const bySlug = new Map(props.categories.map(c => [c.slug, c]))
  return props.faq.categories
    .map(slug => bySlug.get(slug))
    .filter((c): c is LegacyProjectedCategory => Boolean(c))
})
const faqApplication = computed(() => (
  props.faq ? applications.find(item => item.id === props.faq!.application) : undefined
))
const faqArticleSchema = computed<Record<string, unknown> | null>(() => {
  if (!props.faq || !activeFaqCopy.value)
    return null
  const url = `${props.origin}/${props.locale}/resources/${props.faq.slug}`
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    mainEntityOfPage: url,
    headline: activeFaqCopy.value.title,
    description: activeFaqCopy.value.description,
    inLanguage: props.locale,
    author: { '@id': `${props.origin}/#organization` },
    publisher: { '@id': `${props.origin}/#organization` },
  }
})

const standardPolicyCopy = computed(() => {
  if (props.pageKind === 'about')
    return props.content.about
  if (props.pageKind === 'privacy')
    return props.content.privacy
  if (props.pageKind === 'terms')
    return props.content.terms
  return ''
})
</script>

<template>
  <!-- 1. SafetyBackpack Company About Page -->
  <template v-if="pageKind === 'about' && joinGoalEditorial">
    <LegacyBreadcrumbs :locale="locale" :title="t.about" :url="`${origin}/${locale}/about`" />
    <section class="section wrap prose company-profile">
      <div class="eyebrow">
        {{ brand }}
      </div>
      <h1>{{ orgName }}</h1>
      <LegacyBusinessContact :copy="content.about || aboutFallback" :email="businessEmail" show-email />
      <h2>{{ zh ? '供货范围' : 'Equipment We Supply' }}</h2>
      <p>{{ zh ? '通过产品目录查看已公开的型号和规格，按使用场景查找对应类目。' : 'Use the product catalogue to check published models and specifications, or browse by application.' }}</p>
      <p>
        <NuxtLink class="text-link" :to="`/${locale}/products`">
          {{ t.products }} →
        </NuxtLink>
      </p>
      <h2>{{ zh ? '公司资质与型号资料' : 'Company Credentials and Product Documentation' }}</h2>
      <p>
        {{ zh
          ? '如项目需要企业资质、型号规格书或检测报告，请在咨询时注明所需文件、目标型号及项目适用标准。'
          : 'For supplier qualification documents, model specification sheets or test reports, tell us which documents, product models and standards your project requires.' }}
      </p>
      <p>
        <NuxtLink class="text-link" :to="`/${locale}/resources`">
          {{ t.resources }} →
        </NuxtLink>
      </p>
    </section>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 2. SafetyBackpack Applications / Solutions Page -->
  <template v-else-if="pageKind === 'solutions' && joinGoalEditorial">
    <LegacyBreadcrumbs :locale="locale" :title="t.solutions" :url="`${origin}/${locale}/solutions`" />
    <section class="section wrap">
      <div class="page-heading editorial-heading">
        <h1>{{ editorialCopy.solutions.title }}</h1>
        <p>{{ content.intro || editorialCopy.solutions.description }}</p>
      </div>
      <h2>{{ zh ? '采购场景示例' : 'Example Procurement Scenarios' }}</h2>
      <div class="resource-grid editorial-grid">
        <article v-for="item in applications" :id="item.id" :key="item.id" class="info-card">
          <h3>{{ item[zh ? 'zh-CN' : 'en'].title }}</h3>
          <p>{{ item[zh ? 'zh-CN' : 'en'].description }}</p>
          <ul>
            <template v-for="slug in item.categories" :key="slug">
              <li v-if="categories.find(r => r.slug === slug)">
                <NuxtLink class="text-link" :to="`/${locale}/categories/${slug}`">
                  {{ categories.find(r => r.slug === slug)!.name }} →
                </NuxtLink>
              </li>
            </template>
          </ul>
        </article>
      </div>
      <p>
        <NuxtLink class="text-link" :to="`/${locale}/resources`">
          {{ t.resources }} →
        </NuxtLink>
      </p>
    </section>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 3. SafetyBackpack Resources Index Page -->
  <template v-else-if="pageKind === 'resources' && joinGoalEditorial">
    <LegacyBreadcrumbs :locale="locale" :title="t.resources" :url="`${origin}/${locale}/resources`" />
    <section class="section wrap editorial-index">
      <div class="page-heading editorial-heading">
        <h1>{{ editorialCopy.resources.title }}</h1>
        <p>{{ editorialCopy.resources.description }}</p>
      </div>

      <section>
        <h2>{{ zh ? '装备采购问答' : 'Equipment Buying FAQs' }}</h2>
        <div class="resource-grid editorial-grid">
          <NuxtLink
            v-for="f in equipmentFaqs"
            :key="f.slug"
            class="resource-card"
            :to="`/${locale}/resources/${f.slug}`"
          >
            <h3>{{ equipmentFaqCopy(f, locale).title }}</h3>
            <p>{{ equipmentFaqCopy(f, locale).description }}</p>
          </NuxtLink>
        </div>
      </section>

      <section>
        <h2>{{ zh ? '采购指南' : 'Buying Guides' }}</h2>
        <div class="resource-grid editorial-grid">
          <NuxtLink
            v-for="g in procurementGuides"
            :key="g.slug"
            class="resource-card"
            :to="`/${locale}/resources/${g.slug}`"
          >
            <h3>{{ guideCopy(g, locale).title }}</h3>
            <p>{{ guideCopy(g, locale).description }}</p>
          </NuxtLink>
        </div>
      </section>

      <section>
        <h2>{{ zh ? '森林消防背包规格索引' : 'Firefighting Backpack Specifications' }}</h2>
        <ul v-if="backpackModels.length > 0" class="editorial-models">
          <li v-for="prod in backpackModels" :key="prod.id">
            <NuxtLink class="text-link" :to="`/${locale}/products/${prod.slug}`">
              {{ prod.title }} →
            </NuxtLink>
            <span v-if="prod.model">{{ zh ? '型号 ' : 'Model ' }}{{ prod.model }}</span>
          </li>
        </ul>
        <p>
          <NuxtLink
            class="text-link"
            :to="`/${locale}/${backpacksCat ? `categories/${backpacksCat.slug}` : 'products'}`"
          >
            {{ backpacksCat ? (zh ? '查看分类和型号对比' : 'Browse and compare models') : t.products }} →
          </NuxtLink>
        </p>
      </section>

      <section v-if="resourceDocs.length > 0">
        <h2>{{ zh ? '技术资料下载' : 'Technical Downloads' }}</h2>
        <div class="resource-grid editorial-grid">
          <article v-for="{ doc, product } in resourceDocs" :key="`${product.id}:${doc.url}`" class="info-card">
            <h3>
              <a
                class="text-link"
                :href="doc.url"
                target="_blank"
                rel="noopener noreferrer"
              >{{ doc.alt || product.title }} ↓</a>
            </h3>
            <p>
              <NuxtLink :to="`/${locale}/products/${product.slug}`">
                {{ product.title }}
              </NuxtLink>{{ product.model ? ` · ${product.model}` : '' }}
            </p>
          </article>
        </div>
      </section>
    </section>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 4. Procurement Guide Detail Page -->
  <template v-else-if="pageKind === 'guide' && guide && activeGuideCopy">
    <LegacyBreadcrumbs
      :locale="locale"
      :title="activeGuideCopy.title"
      :url="`${origin}/${locale}/resources/${guide.slug}`"
      :parent="{ href: `/${locale}/resources`, name: t.resources }"
    />
    <LegacyStructuredData v-if="guideArticleSchema" :data="guideArticleSchema" />
    <article class="section wrap prose procurement-guide">
      <h1>{{ activeGuideCopy.title }}</h1>
      <p>{{ activeGuideCopy.description }}</p>
      <section v-for="sec in activeGuideCopy.sections" :key="sec.title">
        <h2>{{ sec.title }}</h2>
        <p>{{ sec.body }}</p>
      </section>
      <ul>
        <li v-if="backpacksCat">
          <NuxtLink class="text-link" :to="`/${locale}/categories/${backpacksCat.slug}`">
            {{ zh ? '查看森林消防背包型号对比' : 'Compare firefighting backpack models' }} →
          </NuxtLink>
        </li>
        <li v-if="relatedGuide">
          <NuxtLink class="text-link" :to="`/${locale}/resources/${relatedGuide.slug}`">
            {{ guideCopy(relatedGuide, locale).title }} →
          </NuxtLink>
        </li>
      </ul>
    </article>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 5. Equipment FAQ Detail Page -->
  <template v-else-if="pageKind === 'equipment-faq' && faq && activeFaqCopy">
    <LegacyBreadcrumbs
      :locale="locale"
      :title="activeFaqCopy.title"
      :url="`${origin}/${locale}/resources/${faq.slug}`"
      :parent="{ href: `/${locale}/resources`, name: t.resources }"
    />
    <LegacyStructuredData v-if="faqArticleSchema" :data="faqArticleSchema" />
    <article class="section wrap prose procurement-guide">
      <h1>{{ activeFaqCopy.title }}</h1>
      <p>{{ activeFaqCopy.description }}</p>
      <nav :aria-label="zh ? '本页问题' : 'Questions on this page'">
        <ul>
          <li v-for="item in faqQuestions" :key="item.id">
            <a class="text-link" :href="`#${item.id}`">{{ item.question }}</a>
          </li>
        </ul>
      </nav>
      <section v-for="item in faqQuestions" :id="item.id" :key="item.id">
        <h2>{{ item.question }}</h2>
        <p>{{ item.answer }}</p>
        <ul v-if="item.products.length > 0" :aria-label="zh ? '相关产品' : 'Related products'">
          <li v-for="prod in item.products" :key="prod.id">
            <NuxtLink class="text-link" :to="`/${locale}/products/${prod.slug}`">
              {{ prod.title }} →
            </NuxtLink>
          </li>
        </ul>
      </section>
      <section>
        <h2>{{ zh ? '相关采购资料' : 'Related Procurement Resources' }}</h2>
        <ul>
          <li>
            <NuxtLink class="text-link" :to="`/${locale}/solutions${faqApplication ? `#${faqApplication.id}` : ''}`">
              {{ faqApplication ? equipmentFaqCopy(faqApplication, locale).title : t.solutions }} →
            </NuxtLink>
          </li>
          <template v-if="faq.categories.includes(backpackCategorySlug)">
            <li v-for="g in procurementGuides" :key="g.slug">
              <NuxtLink class="text-link" :to="`/${locale}/resources/${g.slug}`">
                {{ guideCopy(g, locale).title }} →
              </NuxtLink>
            </li>
          </template>
          <li v-for="cat in faqRelatedCategories" :key="cat.id">
            <NuxtLink class="text-link" :to="`/${locale}/categories/${cat.slug}`">
              {{ cat.name }} →
            </NuxtLink>
          </li>
          <template v-for="refItem in (faq.references ?? [])" :key="refItem.href">
            <li v-if="sanitizeSafeUrl(refItem.href, { allowRelative: true })">
              <a
                class="text-link"
                :href="sanitizeSafeUrl(refItem.href, { allowRelative: true })"
                target="_blank"
                rel="noopener noreferrer"
              >{{ equipmentFaqCopy(refItem, locale) }} ↗</a>
            </li>
          </template>
          <li>
            <NuxtLink class="text-link" :to="`/${locale}/resources`">
              {{ t.resources }} →
            </NuxtLink>
          </li>
        </ul>
      </section>
    </article>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 6. Generic Solutions Page (fallback when non-JoinGoal) -->
  <template v-else-if="pageKind === 'solutions'">
    <LegacyBreadcrumbs :locale="locale" :title="t.solutions" />
    <section class="section wrap">
      <div class="page-heading">
        <div class="eyebrow">
          {{ brand }} / {{ t.solutions }}
        </div>
        <h1>{{ zh ? '不同场景，同样安心。' : 'Different settings. The same peace of mind.' }}</h1>
        <p>{{ content.intro }}</p>
      </div>
      <div class="scene-grid">
        <article v-for="cat in categories.filter(c => !c.parentId)" :key="cat.id" class="scene-card">
          <div>
            <h2>{{ cat.name }}</h2>
            <p>{{ cat.description }}</p>
            <NuxtLink class="text-link" :to="`/${locale}/categories/${cat.slug}`">
              {{ t.browse }} →
            </NuxtLink>
          </div>
        </article>
      </div>
    </section>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 7. Generic Resources Page -->
  <template v-else-if="pageKind === 'resources'">
    <LegacyBreadcrumbs :locale="locale" :title="t.resources" />
    <section class="section wrap">
      <div class="page-heading">
        <div class="eyebrow">
          TECHNICAL RESOURCES
        </div>
        <h1>{{ t.resources }}</h1>
        <p>{{ zh ? '产品资料与技术参数。正式项目请与团队核对适用标准。' : 'Product documentation and technical information. Confirm applicable standards with our team for your project.' }}</p>
      </div>
      <div v-if="resourceDocs.length > 0" class="resource-grid">
        <a
          v-for="({ doc, product }, idx) in resourceDocs"
          :key="idx"
          class="resource-card"
          :href="doc.url"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>PDF ↗</span>
          <h2>{{ doc.alt || product.title }}</h2>
          <p>{{ product.title }}</p>
        </a>
      </div>
      <div v-else class="info-card">
        <h2>{{ zh ? '按产品查看技术参数' : 'Explore technical specifications by product' }}</h2>
        <p>{{ zh ? '暂未发布可下载的 PDF。请查看产品页公布的资料，或联系团队确认所需文件。' : 'No downloadable PDFs are currently available. Check product pages or contact the team to confirm what documentation is available.' }}</p>
        <NuxtLink class="btn" :to="`/${locale}/products`">
          {{ t.products }} →
        </NuxtLink>
      </div>
    </section>
    <LegacyCta :locale="locale" />
  </template>

  <!-- 8. Privacy / Terms / Generic About Page -->
  <template v-else>
    <LegacyBreadcrumbs :locale="locale" :title="t[pageKind as 'about' | 'privacy' | 'terms']" />
    <section class="section wrap prose">
      <h1>{{ t[pageKind as 'about' | 'privacy' | 'terms'] }}</h1>
      <LegacyBusinessContact :copy="standardPolicyCopy" :email="businessEmail" />
      <p v-if="pageKind === 'privacy'">
        {{ zh
          ? '我们使用您填写的联系信息、需求和所选产品来处理及回复本次询盘。提交前，浏览器会保留询价清单和表单草稿。'
          : 'We use your contact details, message and selected products to handle and respond to your enquiry. Your browser stores the enquiry list and form draft before submission.' }}
      </p>
    </section>
    <LegacyCta :locale="locale" />
  </template>
</template>
