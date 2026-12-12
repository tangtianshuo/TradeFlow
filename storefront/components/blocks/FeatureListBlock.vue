<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: FEATURE_LIST 卖点列表区块组件：以响应式卡片展示核心优势与服务能力
-->
<script setup lang="ts">
import { computed } from '#imports'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { StorefrontPageBlock } from '~/types/storefront'
import { resolveBlockContent } from '~/utils/block'

interface FeatureItem {
  title: string
  description?: string
  icon?: string
}

const props = defineProps<{
  block: StorefrontPageBlock
}>()

const { locale } = useStorefrontContext()
const content = computed(() => resolveBlockContent(props.block, locale.value))
const title = computed(() => String(content.value.title || ''))
const subtitle = computed(() => String(content.value.subtitle || ''))
const items = computed<FeatureItem[]>(() => (
  Array.isArray(content.value.items) ? (content.value.items as FeatureItem[]) : []
))
</script>

<template>
  <section class="n1-block">
    <div class="n1-container">
      <div v-if="title || subtitle" class="n1-feature__head">
        <h2 v-if="title" class="n1-feature__title">
          {{ title }}
        </h2>
        <p v-if="subtitle" class="n1-feature__subtitle">
          {{ subtitle }}
        </p>
      </div>

      <div class="n1-feature__grid">
        <article v-for="(item, idx) in items" :key="idx" class="n1-card n1-feature__card">
          <div v-if="item.icon" class="n1-feature__icon">
            {{ item.icon }}
          </div>
          <h3 class="n1-feature__item-title">
            {{ item.title }}
          </h3>
          <p v-if="item.description" class="n1-feature__item-desc">
            {{ item.description }}
          </p>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.n1-block {
  padding: 48px 0;
}

.n1-feature__head {
  text-align: center;
  max-width: 680px;
  margin: 0 auto 28px;
}

.n1-feature__title {
  margin: 0 0 8px;
  font-size: 26px;
}

.n1-feature__subtitle {
  margin: 0;
  color: var(--n1-color-text-muted);
}

.n1-feature__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 20px;
}

.n1-feature__card {
  padding: 22px;
}

.n1-feature__icon {
  font-size: 24px;
  margin-bottom: 10px;
}

.n1-feature__item-title {
  margin: 0 0 8px;
  font-size: 17px;
}

.n1-feature__item-desc {
  margin: 0;
  font-size: 14px;
  color: var(--n1-color-text-muted);
}
</style>
