<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站页脚组件：展示品牌联系入口、页脚导航、社媒链接及 WhatsApp/Mailto 引导事件上报
-->
<script setup lang="ts">
import { computed } from '#imports'
import { useAttribution } from '~/composables/useAttribution'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { NavItem } from '~/types/storefront'
import { sanitizeSafeUrl } from '~/utils/api'
import { getUiText, pickI18nText } from '~/utils/i18n'

const { site, locale, footerNavItems, resolveLink } = useStorefrontContext()
const { trackLeadClick } = useAttribution()

const navItems = computed(() => {
  const rawItems: NavItem[] = footerNavItems.value.length > 0
    ? footerNavItems.value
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

const safeSocialLinks = computed(() => (
  (site.value?.contactConfig?.socialLinks ?? [])
    .map(social => ({
      label: social.label,
      url: sanitizeSafeUrl(social.url),
    }))
    .filter(social => Boolean(social.url))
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
  <footer class="n1-footer">
    <div class="n1-container n1-footer__grid">
      <div>
        <h3 class="n1-footer__brand">
          {{ site?.name || 'TradeFlow' }}
        </h3>
        <p v-if="site?.contactConfig?.address" class="n1-footer__meta">
          {{ site.contactConfig.address }}
        </p>
        <p v-if="site?.contactConfig?.phone" class="n1-footer__meta">
          {{ site.contactConfig.phone }}
        </p>
      </div>

      <div>
        <h4 class="n1-footer__heading">
          {{ getUiText(locale, 'products') }}
        </h4>
        <ul class="n1-footer__list">
          <li v-for="item in navItems" :key="item.safeHref">
            <a
              v-if="item.isExternal"
              :href="item.safeHref"
              target="_blank"
              rel="noopener noreferrer"
              class="n1-footer__link"
            >
              {{ resolveNavLabel(item) }}
            </a>
            <NuxtLink v-else :to="resolveLink(item.safeHref)" class="n1-footer__link">
              {{ resolveNavLabel(item) }}
            </NuxtLink>
          </li>
        </ul>
      </div>

      <div>
        <h4 class="n1-footer__heading">
          {{ getUiText(locale, 'contact') }}
        </h4>
        <ul class="n1-footer__list">
          <li v-if="mailtoHref">
            <a :href="mailtoHref" class="n1-footer__link" @click="trackLeadClick('mailto')">
              {{ site?.contactConfig?.email }}
            </a>
          </li>
          <li v-if="whatsappHref">
            <a
              :href="whatsappHref"
              target="_blank"
              rel="noopener noreferrer"
              class="n1-footer__link"
              @click="trackLeadClick('whatsapp')"
            >
              WhatsApp: {{ site?.contactConfig?.whatsapp || 'Chat Now' }}
            </a>
          </li>
          <li v-for="social in safeSocialLinks" :key="social.url">
            <a
              :href="social.url"
              target="_blank"
              rel="noopener noreferrer"
              class="n1-footer__link"
            >
              {{ social.label }}
            </a>
          </li>
        </ul>
      </div>
    </div>

    <div class="n1-container n1-footer__bottom">
      <span>&copy; {{ new Date().getFullYear() }} {{ site?.name || 'TradeFlow' }}. {{ getUiText(locale, 'allRightsReserved') }}</span>
    </div>
  </footer>
</template>

<style scoped>
.n1-footer {
  margin-top: 64px;
  background-color: var(--n1-color-surface);
  border-top: 1px solid var(--n1-color-border);
  padding: 40px 0 24px;
}

.n1-footer__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 28px;
}

.n1-footer__brand {
  margin: 0 0 10px;
  font-size: 18px;
}

.n1-footer__meta {
  margin: 4px 0;
  font-size: 13px;
  color: var(--n1-color-text-muted);
}

.n1-footer__heading {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 700;
}

.n1-footer__list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.n1-footer__link {
  font-size: 13px;
  color: var(--n1-color-text-muted);
}

.n1-footer__link:hover {
  color: var(--n1-color-primary);
}

.n1-footer__bottom {
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid var(--n1-color-border);
  font-size: 12px;
  color: var(--n1-color-text-muted);
}
</style>
