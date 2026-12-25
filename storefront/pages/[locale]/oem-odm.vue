<!--
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: Poenyhome 专属 OEM/ODM 定制说明与定制询盘表单页（/{locale}/oem-odm）
-->
<script setup lang="ts">
import { computed, useAsyncData, useHead, useRoute } from '#imports'
import BlockRenderer from '~/components/BlockRenderer.vue'
import InquiryForm from '~/components/InquiryForm.vue'
import LegacyRouteDispatcher from '~/components/legacy/LegacyRouteDispatcher.vue'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type { ApiEnvelope, StorefrontPageResponse } from '~/types/storefront'
import { unwrapApiResponse } from '~/utils/api'
import { getUiText } from '~/utils/i18n'
import { isLegacyBrandSite } from '~/utils/legacy/brand-and-catalog'
import { buildLocalizedCanonicalUrl, buildLocalizedHreflangLinks } from '~/utils/seo'

defineOptions({ name: 'StorefrontLocalizedOemOdmPage' })

const route = useRoute()
const {
  site,
  locale,
  isPreview,
  previewToken,
  primaryHost,
  isLocalePrefixMode,
  supportedLocales,
  resolveLink,
} = useStorefrontContext()

const localeParam = computed(() => String(route.params.locale || ''))
const useLegacy = computed(() => isLegacyBrandSite(site.value))

const { data: cmsPage } = await useAsyncData(
  () => `storefront-oem-odm-${site.value?.id}-${locale.value}-${previewToken.value || 'pub'}`,
  async () => {
    if (useLegacy.value || !site.value?.id)
      return null
    const apiBase = useStorefrontApiBase()
    const query: Record<string, string> = {
      siteId: site.value.id,
      locale: locale.value,
      slug: '/oem-odm',
    }
    if (previewToken.value)
      query.previewToken = previewToken.value
    const headers = useStorefrontFetchHeaders()
    try {
      const raw = await $fetch<ApiEnvelope<StorefrontPageResponse> | StorefrontPageResponse>(
        `${apiBase}/public/storefront/pages`,
        { query, headers },
      )
      return unwrapApiResponse(raw)
    }
    catch {
      return null
    }
  },
  { watch: [locale] },
)

const oemConfig = computed(() => site.value?.extendedConfig?.oemConfig)

const capabilities = computed(() => (
  locale.value === 'zh-CN'
    ? [
      {
        title: '品牌 Logo 与视觉贴牌',
        desc: '支持丝印、激光雕刻、金属铭牌、织标及热转印工艺，完整还原品牌 VI 视觉规范。',
      },
      {
        title: '材质、配色与结构定制',
        desc: '支持潘通专色开发、面料/材质升级、尺寸微调与功能附件选配，适配不同渠道定位。',
      },
      {
        title: '零售与跨境合规包装',
        desc: '提供彩盒、吊牌、多语言说明书、条码贴标及亚马逊 FBA 外箱规格定制。',
      },
      {
        title: '快速打样与品质保证',
        desc: '7–12 天输出定制产前样，严格执行来料检验与 AQL 2.5 出货终检标准。',
      },
    ]
    : [
      {
        title: 'Private Label & Logo Branding',
        desc: 'Silk-screen printing, laser engraving, metal badges, woven labels, and heat-transfer branding aligned with your VI.',
      },
      {
        title: 'Material, Color & Structural Customization',
        desc: 'Pantone color matching, material upgrades, dimensional adjustments, and custom hardware tailored to your target market.',
      },
      {
        title: 'Retail & Export-Ready Packaging',
        desc: 'Custom color boxes, hangtags, multilingual inserts, barcode labeling, and FBA-compliant master cartons.',
      },
      {
        title: 'Rapid Sampling & Quality Control',
        desc: '7–12 day custom pre-production sampling backed by incoming material checks and AQL 2.5 pre-shipment inspection.',
      },
    ]
))

const workflowSteps = computed(() => (
  locale.value === 'zh-CN'
    ? [
      { step: '01', title: '需求沟通与图稿确认', desc: '确认意向型号、Logo 文件、材质配色与目标采购量。' },
      { step: '02', title: '打样开发与评估确认', desc: '7–12 天完成定制产前样并寄送评估确认。' },
      { step: '03', title: '大货生产与全程品控', desc: '按确认样品排产，执行产线巡检与 AQL 2.5 终检。' },
      { step: '04', title: '出口单证与全球交付', desc: '支持 FOB / CIF / DDP 条款及海运、空运与快递交付。' },
    ]
    : [
      { step: '01', title: 'Specification & Artwork Review', desc: 'Share target models, logo artwork, Pantone codes, and estimated volume.' },
      { step: '02', title: 'Pre-Production Sampling', desc: 'Custom sample developed and shipped within 7–12 business days for approval.' },
      { step: '03', title: 'Mass Production & QC', desc: 'Scheduled manufacturing with in-line checks and AQL 2.5 final inspection.' },
      { step: '04', title: 'Export Logistics & Delivery', desc: 'Flexible EXW, FOB, CIF, and DDP shipping with complete export documentation.' },
    ]
))

const canonicalUrl = computed(() => (
  cmsPage.value?.canonical
  || buildLocalizedCanonicalUrl({
    host: primaryHost.value,
    path: '/oem-odm',
    locale: locale.value,
    usePrefix: isLocalePrefixMode.value,
  })
))

const hreflangLinks = computed(() => (
  cmsPage.value?.hreflang?.length
    ? cmsPage.value.hreflang
    : buildLocalizedHreflangLinks({
      host: primaryHost.value,
      path: '/oem-odm',
      supportedLocales: supportedLocales.value,
      defaultLocale: site.value?.defaultLocale,
      usePrefix: isLocalePrefixMode.value,
    })
))

const pageTitle = computed(() => (
  `${oemConfig.value?.label || getUiText(locale.value, 'oemOdmTitle')} - ${site.value?.name || 'TradeFlow'}`
))

const pageDescription = computed(() => (
  oemConfig.value?.details || getUiText(locale.value, 'oemOdmSubtitle')
))

useHead(() => {
  if (useLegacy.value)
    return {}
  const tags: Array<{ name?: string, property?: string, content: string }> = [
    { name: 'description', content: pageDescription.value },
    { property: 'og:title', content: pageTitle.value },
    { property: 'og:description', content: pageDescription.value },
  ]
  if (isPreview.value) {
    tags.push({ name: 'robots', content: 'noindex, nofollow' })
  }
  const links: Array<{ rel: string, href: string, hreflang?: string }> = []
  if (canonicalUrl.value) {
    links.push({ rel: 'canonical', href: canonicalUrl.value })
  }
  for (const item of hreflangLinks.value) {
    const href = item.url ?? item.href
    const hreflang = item.locale ?? item.hreflang
    if (href && hreflang) {
      links.push({ rel: 'alternate', hreflang, href })
    }
  }
  return {
    title: pageTitle.value,
    meta: tags,
    link: links,
  }
})
</script>

<template>
  <LegacyRouteDispatcher
    v-if="useLegacy"
    :locale-param="localeParam"
    :segments="['oem-odm']"
  />
  <main v-else class="n1-container n1-oem">
    <section class="n1-card n1-oem__hero">
      <span class="n1-badge">OEM / ODM</span>
      <h1 class="n1-oem__title">
        {{ oemConfig?.label || getUiText(locale, 'oemOdmTitle') }}
      </h1>
      <p class="n1-oem__subtitle">
        {{ oemConfig?.details || getUiText(locale, 'oemOdmSubtitle') }}
      </p>
      <div class="n1-oem__actions">
        <a href="#inquiry-form" class="n1-btn n1-btn--primary">
          {{ getUiText(locale, 'oemOdmInquiryTitle') }}
        </a>
        <NuxtLink :to="resolveLink('/products')" class="n1-btn n1-btn--outline">
          {{ getUiText(locale, 'browseProducts') }}
        </NuxtLink>
      </div>
    </section>

    <BlockRenderer
      v-if="cmsPage?.blocks?.length"
      :blocks="cmsPage.blocks"
      :inline-products="cmsPage.products"
    />

    <section class="n1-oem__section">
      <h2 class="n1-oem__heading">
        {{ locale === 'zh-CN' ? '核心定制能力' : 'Customization Capabilities' }}
      </h2>
      <div class="n1-oem__grid">
        <article v-for="cap in capabilities" :key="cap.title" class="n1-card n1-oem-card">
          <h3 class="n1-oem-card__title">
            {{ cap.title }}
          </h3>
          <p class="n1-oem-card__desc">
            {{ cap.desc }}
          </p>
        </article>
      </div>
    </section>

    <section class="n1-oem__section">
      <h2 class="n1-oem__heading">
        {{ locale === 'zh-CN' ? '合作流程' : 'OEM / ODM Workflow' }}
      </h2>
      <div class="n1-oem__steps">
        <article v-for="item in workflowSteps" :key="item.step" class="n1-card n1-step-card">
          <span class="n1-step-card__num">{{ item.step }}</span>
          <h3 class="n1-step-card__title">
            {{ item.title }}
          </h3>
          <p class="n1-step-card__desc">
            {{ item.desc }}
          </p>
        </article>
      </div>
    </section>

    <section class="n1-oem__section">
      <InquiryForm
        :title="getUiText(locale, 'oemOdmInquiryTitle')"
        :description="getUiText(locale, 'oemOdmInquiryDesc')"
      />
    </section>
  </main>
</template>

<style scoped>
.n1-oem {
  padding-top: 32px;
  padding-bottom: 56px;
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.n1-oem__hero {
  padding: 36px 28px;
}

.n1-oem__title {
  margin: 12px 0 12px;
  font-size: 32px;
}

.n1-oem__subtitle {
  margin: 0 0 22px;
  color: var(--n1-color-text-muted);
  max-width: 720px;
  line-height: 1.65;
}

.n1-oem__actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.n1-oem__heading {
  margin: 0 0 18px;
  font-size: 24px;
}

.n1-oem__grid,
.n1-oem__steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 18px;
}

.n1-oem-card,
.n1-step-card {
  padding: 20px;
}

.n1-oem-card__title,
.n1-step-card__title {
  margin: 0 0 8px;
  font-size: 16px;
}

.n1-oem-card__desc,
.n1-step-card__desc {
  margin: 0;
  font-size: 14px;
  color: var(--n1-color-text-muted);
  line-height: 1.6;
}

.n1-step-card__num {
  display: inline-block;
  margin-bottom: 8px;
  font-family: monospace;
  font-size: 13px;
  font-weight: 700;
  color: var(--n1-color-primary);
}
</style>
