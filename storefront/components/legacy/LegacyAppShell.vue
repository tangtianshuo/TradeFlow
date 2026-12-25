<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站全局根壳层组件 1:1 移植（[locale]/layout.tsx：.poenyhome 主题包裹、跳至正文、Header、main#main、Footer、ShopFloat 与 Cookie 弹窗）
-->
<script setup lang="ts">
import { computed } from '#imports'
import LegacyAnalyticsConsent from '~/components/legacy/LegacyAnalyticsConsent.vue'
import LegacyShell from '~/components/legacy/LegacyShell.vue'
import { useLegacyCategoriesData } from '~/composables/useLegacyStorefrontData'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import {
  defaultShopLabel,
  isPoenyhomeSite,
  navigationCategories,
  poenyhomeShopUrl,
  publicBrand,
} from '~/utils/legacy/brand-and-catalog'
import { legacyDictionary } from '~/utils/legacy/dictionary'

const { site, locale, supportedLocales } = useStorefrontContext()
const { categories, content } = await useLegacyCategoriesData()

const drinkware = computed(() => isPoenyhomeSite(site.value))
const t = computed(() => legacyDictionary(locale.value))
const brand = computed(() => publicBrand(site.value, locale.value))
const navCategories = computed(() => navigationCategories(categories.value))
const rootCategories = computed(() => (
  categories.value
    .filter(c => !c.parentId)
    .map(c => ({ slug: c.slug, name: c.name }))
))
const shopUrl = computed(() => poenyhomeShopUrl(site.value, content.value))
const shopLabel = computed(() => content.value.shopLabel || defaultShopLabel)
</script>

<template>
  <div v-if="drinkware" class="poenyhome">
    <LegacyAnalyticsConsent :locale="locale">
      <template #header>
        <a class="skip" href="#main">{{ locale === 'zh-CN' ? '跳转至正文' : 'Skip to content' }}</a>
        <LegacyShell
          mode="header"
          drinkware
          :brand="brand"
          :locale="locale"
          :locales="supportedLocales"
          :site-id="site?.id || ''"
          :t="t"
          :categories="navCategories"
        />
      </template>
      <main id="main" tabindex="-1">
        <slot />
      </main>
      <LegacyShell
        mode="footer"
        drinkware
        :brand="brand"
        :locale="locale"
        :t="t"
        :root-categories="rootCategories"
      />
      <LegacyShell
        v-if="shopUrl"
        mode="shop-float"
        :locale="locale"
        :t="t"
        :shop-url="shopUrl"
        :shop-label="shopLabel"
      />
    </LegacyAnalyticsConsent>
  </div>

  <LegacyAnalyticsConsent v-else :locale="locale">
    <template #header>
      <a class="skip" href="#main">{{ locale === 'zh-CN' ? '跳转至正文' : 'Skip to content' }}</a>
      <LegacyShell
        mode="header"
        :brand="brand"
        :locale="locale"
        :locales="supportedLocales"
        :site-id="site?.id || ''"
        :t="t"
        :categories="navCategories"
      />
    </template>
    <main id="main" tabindex="-1">
      <slot />
    </main>
    <LegacyShell
      mode="footer"
      :brand="brand"
      :locale="locale"
      :t="t"
      :root-categories="rootCategories"
    />
  </LegacyAnalyticsConsent>
</template>
