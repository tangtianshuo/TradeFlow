<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站页头、页脚与悬浮商城按钮组件 1:1 移植（Shell.tsx + ShopFloat.tsx）
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useRoute, watch } from '#imports'
import LegacyCookieTrigger from '~/components/legacy/LegacyCookieTrigger.vue'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { sanitizeSafeUrl } from '~/utils/api'
import { brandLogo } from '~/utils/legacy/brand-and-catalog'
import { readLegacyCart } from '~/utils/legacy/cart'
import { categoryTree, flattenCategories } from '~/utils/legacy/category-tree'
import type { LegacyCatalogCategory } from '~/utils/legacy/category-tree'
import type { LegacyDictionary } from '~/utils/legacy/dictionary'
import { appendPreviewTokenToPath, extractPreviewToken } from '~/utils/site-host'

const props = withDefaults(defineProps<{
  mode: 'header' | 'footer' | 'shop-float'
  locale: string
  brand?: string
  locales?: string[]
  categories?: LegacyCatalogCategory[]
  rootCategories?: { slug: string, name: string }[]
  siteId?: string
  t: LegacyDictionary
  enquiryEnabled?: boolean
  drinkware?: boolean
  shopUrl?: string | null
  shopLabel?: string
}>(), {
  brand: '',
  locales: () => ['en'],
  categories: () => [],
  rootCategories: () => [],
  siteId: '',
  enquiryEnabled: true,
  drinkware: false,
  shopUrl: null,
  shopLabel: 'Click to Shop',
})

const route = useRoute()
const { previewToken } = useStorefrontContext()
const menuOpen = ref(false)
const searchOpen = ref(false)
const cartCount = ref(0)
const navigationEl = ref<HTMLElement | null>(null)
const menuButtonEl = ref<HTMLButtonElement | null>(null)
const productsMenuEl = ref<HTMLDetailsElement | null>(null)

const activePreviewToken = computed(() => (
  previewToken.value
  || extractPreviewToken(route.query as Record<string, string | string[] | undefined>)
))

function internalHref(path: string): string {
  return appendPreviewTokenToPath(path, activePreviewToken.value)
}

const safeShopUrl = computed(() => sanitizeSafeUrl(props.shopUrl))

const navItems = computed<[string, string][]>(() => (
  props.drinkware
    ? [
      ['', props.t.home],
      ['products', props.t.products],
      ['oem-odm', 'OEM / ODM'],
      ['contact', props.t.contact],
    ]
    : [
      ['', props.t.home],
      ['products', props.t.products],
      ['solutions', props.t.solutions],
      ['resources', props.t.resources],
      ['about', props.locale === 'en' ? 'About Us' : props.t.about],
      ['contact', props.t.contact],
    ]
))

const tree = computed(() => categoryTree(props.categories))
const otherLocales = computed(() => props.locales.filter(l => l !== props.locale))
const currentYear = new Date().getFullYear()

function switchLocaleHref(targetLocale: string): string {
  const prefix = `/${props.locale}`
  if (route.path === prefix || route.path.startsWith(`${prefix}/`)) {
    return internalHref(route.fullPath.replace(prefix, `/${targetLocale}`))
  }
  return internalHref(`/${targetLocale}`)
}

const showShopFloat = computed(() => {
  if (!safeShopUrl.value)
    return false
  const localPath = route.path.slice(props.locale.length + 1)
  if (localPath && !/^\/(products|categories)(\/|$)/.test(localPath))
    return false
  return true
})

function syncCartCount() {
  if (!props.siteId) {
    cartCount.value = 0
    return
  }
  cartCount.value = readLegacyCart(props.siteId).length
}

function closeOutsideMenus(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Node))
    return

  if (productsMenuEl.value?.open && !productsMenuEl.value.contains(target))
    productsMenuEl.value.open = false

  if (!navigationEl.value?.contains(target) && !menuButtonEl.value?.contains(target))
    menuOpen.value = false
}

onMounted(() => {
  if (props.mode !== 'header')
    return
  syncCartCount()
  document.addEventListener('click', closeOutsideMenus, true)
  window.addEventListener('cart-updated', syncCartCount)
  window.addEventListener('storage', syncCartCount)
})

onBeforeUnmount(() => {
  if (props.mode !== 'header')
    return
  document.removeEventListener('click', closeOutsideMenus, true)
  window.removeEventListener('cart-updated', syncCartCount)
  window.removeEventListener('storage', syncCartCount)
})

watch(
  () => route.path,
  () => {
    menuOpen.value = false
    searchOpen.value = false
    if (productsMenuEl.value)
      productsMenuEl.value.open = false
  },
)

watch(() => props.siteId, syncCartCount)
</script>

<template>
  <header v-if="mode === 'header'" id="header">
    <div v-if="!drinkware" class="topbar">
      <div class="wrap">
        <span>{{ locale === 'zh-CN' ? '守护安全，不止于此。' : 'SAFETY, WITHOUT COMPROMISE.' }}</span>
        <span>
          <NuxtLink :to="internalHref(`/${locale}/resources`)">{{ t.resources }}</NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/contact`)">{{ t.contact }}</NuxtLink>
          <span>GLOBAL / {{ locale.toUpperCase() }}</span>
        </span>
      </div>
    </div>

    <div class="wrap header-main">
      <NuxtLink v-if="drinkware" class="logo poeny-wordmark" :to="internalHref(`/${locale}`)" :aria-label="brand">
        {{ brand }}
      </NuxtLink>
      <NuxtLink v-else class="logo" :to="internalHref(`/${locale}`)" :aria-label="brand">
        <img
          :src="brandLogo"
          :alt="brand"
          width="59"
          height="55"
          style="object-fit: contain"
        >
        <small>{{ locale === 'zh-CN' ? '消防 · 救援 · 防护' : 'FIRE · RESCUE · PPE' }}</small>
      </NuxtLink>

      <nav
        ref="navigationEl"
        class="nav"
        :class="{ open: menuOpen }"
        :aria-label="locale === 'zh-CN' ? '主导航' : 'Main navigation'"
      >
        <template v-for="[slug, label] in navItems" :key="slug">
          <details v-if="slug === 'products'" ref="productsMenuEl" class="nav-drop">
            <summary>
              {{ label }}
              <LegacyIcon name="down" :size="12" />
            </summary>
            <div class="dropdown">
              <div v-for="c in tree" :key="c.id">
                <strong>
                  <NuxtLink :to="internalHref(`/${locale}/categories/${c.slug}`)">
                    {{ c.name }} <LegacyIcon :size="12" />
                  </NuxtLink>
                </strong>
                <NuxtLink
                  v-for="{ category: child } in flattenCategories(c.children)"
                  :key="child.id"
                  :to="internalHref(`/${locale}/categories/${child.slug}`)"
                >
                  {{ child.name }}
                </NuxtLink>
              </div>
              <NuxtLink :to="internalHref(`/${locale}/products`)">
                {{ t.all }} →
              </NuxtLink>
            </div>
          </details>
          <NuxtLink
            v-else
            :to="internalHref(`/${locale}${slug ? `/${slug}` : ''}`)"
            :aria-current="route.path === `/${locale}${slug ? `/${slug}` : ''}` ? 'page' : undefined"
          >
            {{ label }}
          </NuxtLink>
        </template>
      </nav>

      <div class="header-actions">
        <button
          type="button"
          class="icon-btn"
          :aria-label="t.search"
          :aria-expanded="searchOpen"
          @click="searchOpen = !searchOpen"
        >
          <LegacyIcon name="search" />
        </button>

        <NuxtLink v-if="enquiryEnabled" class="quote-link" :to="internalHref(`/${locale}/enquiry`)">
          <LegacyIcon name="mail" />
          <span class="quote-label">{{ t.quote }}</span>
          <span class="quote-count">{{ cartCount }}</span>
        </NuxtLink>

        <NuxtLink
          v-for="l in otherLocales"
          :key="l"
          class="lang-btn"
          :to="switchLocaleHref(l)"
          :lang="l"
        >
          {{ l === 'zh-CN' ? '中文' : l === 'en' ? 'EN' : l.toUpperCase() }}
        </NuxtLink>

        <button
          ref="menuButtonEl"
          type="button"
          class="icon-btn menu-btn"
          :aria-label="locale === 'zh-CN' ? '展开导航' : 'Toggle navigation'"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          <LegacyIcon name="menu" />
        </button>
      </div>
    </div>

    <div v-if="searchOpen" class="search-panel">
      <form class="wrap" :action="`/${locale}/products`">
        <input
          v-if="activePreviewToken"
          type="hidden"
          name="preview_token"
          :value="activePreviewToken"
        >
        <label class="visually-hidden" for="global-query">{{ t.search }}</label>
        <input id="global-query" autofocus name="q" :placeholder="t.search">
        <button class="btn" type="submit">
          {{ t.search }}<LegacyIcon :size="16" />
        </button>
      </form>
    </div>
  </header>

  <footer v-else-if="mode === 'footer' && drinkware" id="footer" class="poeny-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <NuxtLink class="logo poeny-wordmark" :to="internalHref(`/${locale}`)" :aria-label="brand">
            {{ brand }}
          </NuxtLink>
          <p>Insulated bottles and tumblers.</p>
        </div>
        <div class="footer-col">
          <strong>{{ t.products }}</strong>
          <NuxtLink v-for="c in rootCategories" :key="c.slug" :to="internalHref(`/${locale}/categories/${c.slug}`)">
            {{ c.name }}
          </NuxtLink>
        </div>
        <div class="footer-col">
          <strong>Work with us</strong>
          <NuxtLink :to="internalHref(`/${locale}/oem-odm`)">
            OEM / ODM
          </NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/contact`)">
            {{ t.contact }}
          </NuxtLink>
          <NuxtLink v-if="enquiryEnabled" :to="internalHref(`/${locale}/enquiry`)">
            {{ t.quote }}
          </NuxtLink>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© {{ currentYear }} {{ brand }}</span>
        <span>
          <NuxtLink :to="internalHref(`/${locale}/privacy`)">{{ t.privacy }}</NuxtLink>
          · <LegacyCookieTrigger />
        </span>
      </div>
    </div>
  </footer>

  <footer v-else-if="mode === 'footer'" id="footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <NuxtLink class="logo" :to="internalHref(`/${locale}`)" :aria-label="brand">
            <img
              :src="brandLogo"
              :alt="brand"
              width="59"
              height="55"
              style="object-fit: contain"
            >
            <small>{{ locale === 'zh-CN' ? '消防 · 救援 · 防护' : 'FIRE · RESCUE · PPE' }}</small>
          </NuxtLink>
          <p>
            {{ locale === 'zh-CN'
              ? '浏览消防、救援与个人防护装备，按用途选择产品。'
              : 'Thoughtfully selected equipment. Connected protection for people, places and the moments that matter.' }}
          </p>
        </div>
        <div class="footer-col">
          <strong>{{ t.products }}</strong>
          <NuxtLink v-for="c in rootCategories" :key="c.slug" :to="internalHref(`/${locale}/categories/${c.slug}`)">
            {{ c.name }}
          </NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/products`)">
            {{ t.all }}
          </NuxtLink>
        </div>
        <div class="footer-col">
          <strong>{{ locale === 'zh-CN' ? '了解更多' : 'Explore' }}</strong>
          <NuxtLink :to="internalHref(`/${locale}/solutions`)">
            {{ t.solutions }}
          </NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/resources`)">
            {{ t.resources }}
          </NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/about`)">
            {{ t.about }}
          </NuxtLink>
          <NuxtLink :to="internalHref(`/${locale}/contact`)">
            {{ t.contact }}
          </NuxtLink>
        </div>
        <div class="footer-col">
          <strong>{{ locale === 'zh-CN' ? '一起构建安全' : 'Let’s talk safety' }}</strong>
          <p>{{ locale === 'zh-CN' ? '为您的下一个项目选择合适的设备。' : 'Find the right equipment for your next project.' }}</p>
          <NuxtLink :to="internalHref(`/${locale}/contact`)">
            {{ t.send }} →
          </NuxtLink>
          <NuxtLink v-if="enquiryEnabled" :to="internalHref(`/${locale}/enquiry`)">
            {{ t.quote }}
          </NuxtLink>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© {{ currentYear }} {{ brand }}</span>
        <span>
          <NuxtLink :to="internalHref(`/${locale}/privacy`)">{{ t.privacy }}</NuxtLink>
          · <NuxtLink :to="internalHref(`/${locale}/terms`)">{{ t.terms }}</NuxtLink>
          · <LegacyCookieTrigger />
        </span>
      </div>
    </div>
  </footer>

  <a
    v-else-if="mode === 'shop-float' && showShopFloat && safeShopUrl"
    class="poeny-shop-float"
    :href="safeShopUrl"
    target="_blank"
    rel="noopener noreferrer"
  >
    <span>{{ shopLabel }}</span>
    <LegacyIcon name="external" :size="16" />
  </a>
</template>
