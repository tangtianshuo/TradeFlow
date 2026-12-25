<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站顶部导航栏：品牌 Logo、双语导航、语言切换、WhatsApp/Mailto 引导上报与询盘清单入口
-->
<script setup lang="ts">
import { computed } from '#imports'
import { useAttribution } from '~/composables/useAttribution'
import { useInquiryCart } from '~/composables/useInquiryCart'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { NavItem } from '~/types/storefront'
import { sanitizeSafeUrl } from '~/utils/api'
import { getUiText, pickI18nText } from '~/utils/i18n'

const {
  site,
  locale,
  isPreview,
  supportedLocales,
  headerNavItems,
  switchLocale,
  resolveLink,
} = useStorefrontContext()

const { trackLeadClick } = useAttribution()
const { totalCount, openDrawer } = useInquiryCart()

const navItems = computed(() => {
  const rawItems: NavItem[] = headerNavItems.value.length > 0
    ? headerNavItems.value
    : [
      { label: getUiText(locale.value, 'home'), href: '/' },
      { label: getUiText(locale.value, 'products'), href: '/products' },
      { label: getUiText(locale.value, 'contact'), href: '/contact' },
    ]
  return rawItems
    .map((item) => {
      const isExternal = Boolean(item.external || /^https?:\/\//i.test(item.href.trim()))
      const safeHref = isExternal
        ? sanitizeSafeUrl(item.href)
        : sanitizeSafeUrl(item.href, {
          allowRelative: true,
          allowMailto: true,
          allowTel: true,
          allowHash: true,
        })
      return {
        ...item,
        safeHref,
        isExternal: isExternal || /^https?:\/\//i.test(safeHref),
      }
    })
    .filter(item => Boolean(item.safeHref))
})

const safeLogoUrl = computed(() => (
  sanitizeSafeUrl(site.value?.themeConfig?.logoUrl, { allowRelative: true })
))

const whatsappHref = computed(() => {
  const contact = site.value?.contactConfig
  if (!contact)
    return ''
  if (typeof contact.whatsappUrl === 'string' && contact.whatsappUrl.trim())
    return sanitizeSafeUrl(contact.whatsappUrl)
  if (typeof contact.whatsapp === 'string' && contact.whatsapp.trim()) {
    const digits = contact.whatsapp.replace(/[^\d]/g, '')
    return digits ? `https://wa.me/${digits}` : ''
  }
  return ''
})

const mailtoHref = computed(() => {
  const email = site.value?.contactConfig?.email
  if (typeof email !== 'string' || !email.trim())
    return ''
  return sanitizeSafeUrl(`mailto:${email.trim()}`, { allowMailto: true })
})

function resolveNavLabel(item: NavItem): string {
  return pickI18nText(item.labelI18n, locale.value, item.label || item.href)
}
</script>

<template>
  <header class="n1-header">
    <div v-if="isPreview" class="n1-preview-bar">
      <div class="n1-container">
        <span>{{ getUiText(locale, 'previewBanner') }}</span>
      </div>
    </div>

    <div class="n1-container n1-header__inner">
      <NuxtLink :to="resolveLink('/')" class="n1-header__brand">
        <img
          v-if="safeLogoUrl"
          :src="safeLogoUrl"
          :alt="site?.name || 'Brand'"
          class="n1-header__logo"
        >
        <span class="n1-header__title">{{ site?.name || 'TradeFlow' }}</span>
      </NuxtLink>

      <nav class="n1-header__nav" aria-label="Main navigation">
        <template v-for="item in navItems" :key="item.safeHref">
          <a
            v-if="item.isExternal"
            :href="item.safeHref"
            target="_blank"
            rel="noopener noreferrer"
            class="n1-header__link"
          >
            {{ resolveNavLabel(item) }}
          </a>
          <NuxtLink v-else :to="resolveLink(item.safeHref)" class="n1-header__link">
            {{ resolveNavLabel(item) }}
          </NuxtLink>
        </template>
      </nav>

      <div class="n1-header__actions">
        <a
          v-if="whatsappHref"
          :href="whatsappHref"
          target="_blank"
          rel="noopener noreferrer"
          class="n1-btn n1-btn--outline n1-btn--sm"
          @click="trackLeadClick('whatsapp')"
        >
          {{ getUiText(locale, 'whatsappChat') }}
        </a>

        <a
          v-if="mailtoHref"
          :href="mailtoHref"
          class="n1-btn n1-btn--outline n1-btn--sm"
          @click="trackLeadClick('mailto')"
        >
          {{ getUiText(locale, 'emailUs') }}
        </a>

        <button
          type="button"
          class="n1-btn n1-btn--primary n1-btn--sm"
          @click="openDrawer"
        >
          {{ getUiText(locale, 'inquiryCart') }}
          <span v-if="totalCount > 0" class="n1-header__count">{{ totalCount }}</span>
        </button>

        <div v-if="supportedLocales.length > 1" class="n1-lang-switch" role="group" aria-label="Language switch">
          <button
            v-for="loc in supportedLocales"
            :key="loc"
            type="button"
            class="n1-lang-switch__btn"
            :class="{ 'is-active': locale === loc }"
            @click="switchLocale(loc)"
          >
            {{ loc === 'zh-CN' ? '中文' : 'EN' }}
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.n1-preview-bar {
  background-color: var(--n1-color-warning-soft);
  color: var(--n1-color-warning);
  font-size: 13px;
  font-weight: 600;
  padding: 6px 0;
  text-align: center;
  border-bottom: 1px solid var(--n1-color-border);
}

.n1-header {
  background-color: var(--n1-color-surface);
  border-bottom: 1px solid var(--n1-color-border);
  position: sticky;
  top: 0;
  z-index: 40;
}

.n1-header__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 68px;
  flex-wrap: wrap;
  padding-top: 10px;
  padding-bottom: 10px;
}

.n1-header__brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 18px;
}

.n1-header__logo {
  height: 34px;
  width: auto;
  object-fit: contain;
}

.n1-header__nav {
  display: flex;
  align-items: center;
  gap: 22px;
  flex-wrap: wrap;
}

.n1-header__link {
  font-size: 14px;
  font-weight: 500;
  color: var(--n1-color-text-muted);
  transition: color 0.15s ease;
}

.n1-header__link:hover,
.n1-header__link.router-link-active {
  color: var(--n1-color-primary);
}

.n1-header__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.n1-btn--sm {
  padding: 7px 12px;
  font-size: 13px;
}

.n1-header__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background-color: var(--n1-color-surface);
  color: var(--n1-color-primary);
  font-size: 12px;
  font-weight: 700;
}

.n1-lang-switch {
  display: inline-flex;
  border: 1px solid var(--n1-color-border);
  border-radius: var(--n1-radius-sm);
  overflow: hidden;
}

.n1-lang-switch__btn {
  border: none;
  background-color: var(--n1-color-surface);
  color: var(--n1-color-text-muted);
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.n1-lang-switch__btn.is-active {
  background-color: var(--n1-color-primary);
  color: var(--n1-color-text-inverse);
}
</style>
