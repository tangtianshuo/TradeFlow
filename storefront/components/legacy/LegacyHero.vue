<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站首页全屏轮播组件 1:1 移植（Hero.tsx）
-->
<script setup lang="ts">
import type { CSSProperties } from 'vue'

import { computed, onBeforeUnmount, onMounted, ref, watch } from '#imports'
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'
import { heroTitle, homeHeroCopy } from '~/utils/legacy/home-hero-copy'

export interface LegacyHeroSlide {
  image: string
  mobileImage?: string
  imageRatio?: number
  title: string
  description: string
  label: string
  href: string
}

const props = withDefaults(defineProps<{
  slides: LegacyHeroSlide[]
  locale: string
  drinkware?: boolean
}>(), {
  drinkware: false,
})

const WIDE_HERO_MEDIA = '(min-width: 2400px)'
const MOBILE_HERO_SOURCES = new Set([
  'safetybackpack-hero-forest-20261125.webp',
  'safetybackpack-hero-fire-20261125.webp',
  'safetybackpack-hero-rescue-20261125.webp',
  'safetybackpack-hero-protection-20261126.webp',
])

function mobileHeroSource(image: string): string | undefined {
  const name = /^(?:https:\/\/safetybackpack\.com)?\/api\/media\/file\/([^/?#]+)$/.exec(image)?.[1]
  if (!name || !MOBILE_HERO_SOURCES.has(name))
    return undefined
  const stem = `/assets/hero/${name.slice(0, -5)}`
  return `${stem}-640.webp 640w, ${stem}-1280.webp 1280w`
}

const labelsMap = {
  en: {
    carousel: 'Product highlights',
    explore: 'Explore products',
    solutions: 'Find your solution',
    slides: 'Select a slide',
    previous: 'Previous slide',
    next: 'Next slide',
    play: 'Start slideshow',
    pause: 'Pause slideshow',
  },
  'zh-CN': {
    carousel: '产品主题',
    explore: '探索产品',
    solutions: '按应用场景选型',
    slides: '选择轮播主题',
    previous: '上一张',
    next: '下一张',
    play: '开始自动轮播',
    pause: '暂停自动轮播',
  },
}

const rootEl = ref<HTMLElement | null>(null)
const index = ref(0)
const requested = ref<number | null>(null)
const previous = ref<number | null>(null)
const autoplay = ref(true)
const hovered = ref(false)
const inView = ref(false)
const pageVisible = ref(true)
const touchStart = ref<{ x: number, y: number } | null>(null)

let observer: IntersectionObserver | null = null
let timer: number | undefined
let motionMql: MediaQueryList | null = null

const count = computed(() => props.slides.length)
const activeIndex = computed(() => (count.value ? index.value % count.value : 0))
const pendingIndex = computed(() => (requested.value === null || !count.value ? null : requested.value % count.value))
const rotating = computed(() => count.value > 1 && autoplay.value && !hovered.value && inView.value && pageVisible.value)

const language = computed<'en' | 'zh-CN'>(() => (props.locale === 'zh-CN' ? 'zh-CN' : 'en'))
const t = computed(() => labelsMap[props.locale as keyof typeof labelsMap] ?? labelsMap.en)

const content = computed(() => props.slides.map(slide => ({
  ...slide,
  campaign: props.drinkware
    ? undefined
    : homeHeroCopy.find(copy => heroTitle(copy[language.value], language.value) === slide.title),
})))

const active = computed(() => content.value[activeIndex.value])
const activeWideImage = computed(() => active.value?.campaign?.wideImage)
const rotationLabel = computed(() => (autoplay.value ? t.value.pause : t.value.play))

const frameStyle = computed<CSSProperties>(() => {
  if (!active.value)
    return {}
  const wide = activeWideImage.value
  return {
    '--hero-regular-edge-image': `url(${JSON.stringify(active.value.image)})`,
    '--hero-regular-image-ratio': active.value.imageRatio,
    ...(wide
      ? {
        '--hero-wide-edge-image': `url(${JSON.stringify(wide.src)})`,
        '--hero-wide-image-ratio': wide.width / wide.height,
      }
      : {}),
  } as CSSProperties
})

function clearTimer() {
  if (timer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(timer)
    timer = undefined
  }
}

function scheduleAutoRotate() {
  clearTimer()
  if (!rotating.value || pendingIndex.value !== null || typeof window === 'undefined')
    return
  timer = window.setTimeout(() => {
    requested.value = (activeIndex.value + 1) % count.value
  }, props.drinkware ? 3000 : 5500)
}

watch([rotating, pendingIndex, activeIndex, count, () => props.drinkware], scheduleAutoRotate)

function respectMotion() {
  if (motionMql?.matches)
    autoplay.value = false
}

function updateVisibility() {
  if (typeof document !== 'undefined')
    pageVisible.value = !document.hidden
}

onMounted(() => {
  motionMql = window.matchMedia('(prefers-reduced-motion: reduce)')
  respectMotion()
  updateVisibility()
  motionMql.addEventListener('change', respectMotion)
  document.addEventListener('visibilitychange', updateVisibility)

  if (rootEl.value && count.value >= 2) {
    observer = new IntersectionObserver(([entry]) => {
      inView.value = Boolean(entry?.isIntersecting)
    })
    observer.observe(rootEl.value)
  }
  scheduleAutoRotate()
})

onBeforeUnmount(() => {
  clearTimer()
  observer?.disconnect()
  motionMql?.removeEventListener('change', respectMotion)
  if (typeof document !== 'undefined')
    document.removeEventListener('visibilitychange', updateVisibility)
})

function select(target: number) {
  autoplay.value = false
  const next = ((target % count.value) + count.value) % count.value
  if (props.drinkware && next === previous.value) {
    previous.value = activeIndex.value
    index.value = next
    requested.value = null
    return
  }
  requested.value = next === activeIndex.value ? null : next
}

function handleFrameLoad(position: number, isActive: boolean) {
  if (position === pendingIndex.value && !isActive) {
    if (props.drinkware)
      previous.value = activeIndex.value
    index.value = position
    requested.value = null
  }
}

function handleFrameError(position: number, isActive: boolean) {
  if (position === pendingIndex.value && !isActive) {
    requested.value = null
    autoplay.value = false
  }
}

function handleKeyDown(event: KeyboardEvent) {
  if (count.value < 2 || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft'))
    return
  event.preventDefault()
  select(activeIndex.value + (event.key === 'ArrowRight' ? 1 : -1))
}

function handleTouchStart(event: TouchEvent) {
  const touch = event.touches[0]
  touchStart.value = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null
}

function handleTouchEnd(event: TouchEvent) {
  const start = touchStart.value
  touchStart.value = null
  const changed = event.changedTouches[0]
  if (count.value < 2 || !start || !changed)
    return
  const dx = changed.clientX - start.x
  const dy = changed.clientY - start.y
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
    select(activeIndex.value + (dx < 0 ? 1 : -1))
  }
}
</script>

<template>
  <section
    v-if="count > 0 && active"
    ref="rootEl"
    :class="drinkware
      ? 'hero-carousel hero-carousel--drinkware'
      : content.some(s => s.campaign)
        ? 'hero-carousel hero-carousel--campaign'
        : 'hero-carousel'"
    :data-hero-theme="active.campaign?.image"
    aria-roledescription="carousel"
    :aria-label="t.carousel"
    @pointerenter="(ev) => { if (ev.pointerType === 'mouse') hovered = true }"
    @pointerleave="(ev) => { if (ev.pointerType === 'mouse') hovered = false }"
    @focusin="(ev) => { if ((ev.target as Element | null)?.matches?.(':focus-visible')) autoplay = false }"
    @keydown="handleKeyDown"
    @touchstart="handleTouchStart"
    @touchcancel="touchStart = null"
    @touchend="handleTouchEnd"
  >
    <div v-if="count > 1" class="hero-bottom">
      <button
        type="button"
        class="hero-rotation"
        data-hero-action="play"
        :aria-label="rotationLabel"
        :title="rotationLabel"
        @click="autoplay = !autoplay"
      >
        <LegacyIcon :name="autoplay ? 'pause' : 'play'" :size="18" />
      </button>
      <div class="hero-pagination" role="group" :aria-label="t.slides">
        <button
          v-for="(slide, pos) in slides"
          :key="pos"
          type="button"
          :aria-label="`${pos + 1}: ${slide.label}`"
          :aria-current="pos === activeIndex"
          @click="select(pos)"
        />
      </div>
    </div>

    <div
      class="hero-frames"
      aria-hidden="true"
      :data-hero-wide-image="activeWideImage ? true : undefined"
      :style="frameStyle"
    >
      <template v-for="(slide, pos) in content" :key="pos">
        <picture
          v-if="pos === activeIndex || (drinkware && pos === previous && pos !== activeIndex) || pos === pendingIndex"
        >
          <source
            v-if="slide.campaign?.wideImage"
            :media="WIDE_HERO_MEDIA"
            :srcset="slide.campaign.wideImage.src"
            :width="slide.campaign.wideImage.width"
            :height="slide.campaign.wideImage.height"
          >
          <source
            v-if="slide.mobileImage"
            media="(max-width: 650px)"
            :srcset="slide.mobileImage"
          >
          <source
            v-if="slide.campaign && mobileHeroSource(slide.image)"
            media="(max-width: 900px)"
            :srcset="mobileHeroSource(slide.image)"
            sizes="100vw"
          >
          <img
            :class="[
              'hero-frame',
              slide.campaign?.wideImage ? 'hero-frame--wide' : '',
              pos === activeIndex ? 'is-active' : (drinkware && pos === previous ? 'is-previous' : ''),
              pos === activeIndex && drinkware && previous !== null ? 'is-transitioning' : '',
            ]"
            :src="slide.image"
            alt=""
            width="1900"
            height="900"
            :fetchpriority="pos === activeIndex && pos === 0 ? 'high' : 'auto'"
            @load="handleFrameLoad(pos, pos === activeIndex)"
            @animationend="() => { if (pos === activeIndex && drinkware) previous = null }"
            @error="handleFrameError(pos, pos === activeIndex)"
          >
        </picture>
      </template>
    </div>

    <div class="hero-shade" />

    <div class="wrap hero-overlay">
      <div class="hero-copy-stack">
        <div
          v-for="(slide, pos) in content"
          :key="pos"
          class="hero-intro"
          :class="{ 'is-active': pos === activeIndex }"
          :data-hero-theme="slide.campaign?.image"
          :aria-hidden="pos !== activeIndex"
        >
          <div v-if="!drinkware" class="hero-kicker">
            {{ slide.label }}
          </div>
          <h1 v-if="pos === activeIndex" class="hero-title">
            <template v-if="slide.campaign?.[language]">
              {{ slide.campaign[language][0] }}{{ language === 'en' ? ' ' : '' }}<span>{{ slide.campaign[language][1] }}</span>
            </template>
            <template v-else>
              {{ slide.title }}
            </template>
          </h1>
          <div v-else class="hero-title">
            <template v-if="slide.campaign?.[language]">
              {{ slide.campaign[language][0] }}{{ language === 'en' ? ' ' : '' }}<span>{{ slide.campaign[language][1] }}</span>
            </template>
            <template v-else>
              {{ slide.title }}
            </template>
          </div>
          <p v-if="slide.description.trim() || slide.campaign?.description?.[language]">
            {{ slide.description.trim() || slide.campaign?.description?.[language] }}
          </p>
        </div>
      </div>

      <div
        class="hero-cta-row"
        @pointerdown="(ev) => { if (ev.pointerType === 'touch') autoplay = false }"
      >
        <NuxtLink class="btn btn-red" :to="active.href">
          {{ t.explore }}<LegacyIcon />
        </NuxtLink>
        <NuxtLink v-if="!drinkware" class="hero-all-solutions" :to="`/${locale}/solutions`">
          {{ t.solutions }}<LegacyIcon />
        </NuxtLink>
      </div>
    </div>

    <div v-if="count > 1" class="hero-playback">
      <button type="button" data-hero-action="previous" :aria-label="t.previous" @click="select(activeIndex - 1)">
        <LegacyIcon />
      </button>
      <button type="button" data-hero-action="next" :aria-label="t.next" @click="select(activeIndex + 1)">
        <LegacyIcon />
      </button>
    </div>

    <span class="hero-status" :aria-live="rotating ? 'off' : 'polite'">
      {{ activeIndex + 1 }} / {{ count }} · {{ active.label }}
    </span>
  </section>
</template>
