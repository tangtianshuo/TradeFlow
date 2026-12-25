<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: HERO 首屏横幅区块组件：展示主标题、副标题、行动按钮与主视觉图
-->
<script setup lang="ts">
import { computed } from '#imports'
import { useAttribution } from '~/composables/useAttribution'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { StorefrontPageBlock } from '~/types/storefront'
import { sanitizeSafeUrl } from '~/utils/api'
import { resolveBlockContent } from '~/utils/block'

const props = defineProps<{
  block: StorefrontPageBlock
}>()

const { locale, resolveLink } = useStorefrontContext()
const { trackLeadClick } = useAttribution()

const content = computed(() => resolveBlockContent(props.block, locale.value))
const eyebrow = computed(() => String(content.value.eyebrow || content.value.badge || ''))
const title = computed(() => String(content.value.title || content.value.headline || ''))
const subtitle = computed(() => String(content.value.subtitle || content.value.description || ''))
const ctaLabel = computed(() => String(content.value.ctaLabel || content.value.primaryCtaLabel || ''))
const ctaHref = computed(() => {
  const raw = String(content.value.ctaHref || content.value.primaryCtaHref || '/products')
  return sanitizeSafeUrl(raw, {
    allowRelative: true,
    allowMailto: true,
    allowTel: true,
    allowHash: true,
  }) || '/products'
})
const secondaryLabel = computed(() => String(content.value.secondaryCtaLabel || ''))
const secondaryHref = computed(() => {
  const raw = String(content.value.secondaryCtaHref || '#inquiry-form')
  return sanitizeSafeUrl(raw, {
    allowRelative: true,
    allowMailto: true,
    allowTel: true,
    allowHash: true,
  }) || '#inquiry-form'
})
const imageUrl = computed(() => (
  sanitizeSafeUrl(String(content.value.imageUrl || content.value.bannerUrl || ''), { allowRelative: true })
))

function handleActionClick(href: string) {
  if (href.startsWith('mailto:')) {
    trackLeadClick('mailto')
  }
  else if (href.includes('wa.me') || href.includes('whatsapp')) {
    trackLeadClick('whatsapp')
  }
}
</script>

<template>
  <section class="n1-hero">
    <div class="n1-container n1-hero__grid">
      <div class="n1-hero__copy">
        <span v-if="eyebrow" class="n1-badge">{{ eyebrow }}</span>
        <h1 class="n1-hero__title">
          {{ title }}
        </h1>
        <p v-if="subtitle" class="n1-hero__subtitle">
          {{ subtitle }}
        </p>
        <div class="n1-hero__actions">
          <template v-if="ctaLabel">
            <a
              v-if="ctaHref.startsWith('http') || ctaHref.startsWith('mailto:') || ctaHref.startsWith('tel:') || ctaHref.startsWith('#')"
              :href="ctaHref"
              :target="ctaHref.startsWith('http') ? '_blank' : undefined"
              :rel="ctaHref.startsWith('http') ? 'noopener noreferrer' : undefined"
              class="n1-btn n1-btn--primary"
              @click="handleActionClick(ctaHref)"
            >
              {{ ctaLabel }}
            </a>
            <NuxtLink v-else :to="resolveLink(ctaHref)" class="n1-btn n1-btn--primary">
              {{ ctaLabel }}
            </NuxtLink>
          </template>

          <template v-if="secondaryLabel">
            <a
              v-if="secondaryHref.startsWith('http') || secondaryHref.startsWith('mailto:') || secondaryHref.startsWith('tel:') || secondaryHref.startsWith('#')"
              :href="secondaryHref"
              :target="secondaryHref.startsWith('http') ? '_blank' : undefined"
              :rel="secondaryHref.startsWith('http') ? 'noopener noreferrer' : undefined"
              class="n1-btn n1-btn--outline"
              @click="handleActionClick(secondaryHref)"
            >
              {{ secondaryLabel }}
            </a>
            <NuxtLink v-else :to="resolveLink(secondaryHref)" class="n1-btn n1-btn--outline">
              {{ secondaryLabel }}
            </NuxtLink>
          </template>
        </div>
      </div>

      <div v-if="imageUrl" class="n1-hero__media">
        <img :src="imageUrl" :alt="title" class="n1-hero__img">
      </div>
    </div>
  </section>
</template>

<style scoped>
.n1-hero {
  padding: 56px 0;
  background-color: var(--n1-color-surface);
  border-bottom: 1px solid var(--n1-color-border);
}

.n1-hero__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  align-items: center;
  gap: 36px;
}

.n1-hero__copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 16px;
}

.n1-hero__title {
  margin: 0;
  font-size: clamp(28px, 4vw, 44px);
  line-height: 1.2;
}

.n1-hero__subtitle {
  margin: 0;
  font-size: 16px;
  color: var(--n1-color-text-muted);
}

.n1-hero__actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.n1-hero__img {
  width: 100%;
  border-radius: var(--n1-radius-lg);
  box-shadow: var(--n1-shadow-md);
  object-fit: cover;
  max-height: 420px;
}
</style>
