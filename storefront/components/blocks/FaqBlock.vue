<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: FAQ 常见问题手风琴区块组件
-->
<script setup lang="ts">
import { computed, ref } from '#imports'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { StorefrontPageBlock } from '~/types/storefront'
import { resolveBlockContent } from '~/utils/block'

interface FaqItem {
  question: string
  answer: string
}

const props = defineProps<{
  block: StorefrontPageBlock
}>()

const { locale } = useStorefrontContext()
const content = computed(() => resolveBlockContent(props.block, locale.value))
const title = computed(() => String(content.value.title || 'FAQ'))
const items = computed<FaqItem[]>(() => (
  Array.isArray(content.value.items) ? (content.value.items as FaqItem[]) : []
))
const openIndex = ref<number | null>(0)

function toggle(index: number) {
  openIndex.value = openIndex.value === index ? null : index
}
</script>

<template>
  <section class="n1-block">
    <div class="n1-container n1-faq">
      <h2 class="n1-faq__title">
        {{ title }}
      </h2>
      <div class="n1-faq__list">
        <div v-for="(item, idx) in items" :key="idx" class="n1-card n1-faq__item">
          <button
            type="button"
            class="n1-faq__question"
            :aria-expanded="openIndex === idx"
            @click="toggle(idx)"
          >
            <span>{{ item.question }}</span>
            <span class="n1-faq__sign">{{ openIndex === idx ? '−' : '+' }}</span>
          </button>
          <div v-if="openIndex === idx" class="n1-faq__answer">
            {{ item.answer }}
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.n1-block {
  padding: 48px 0;
}

.n1-faq {
  max-width: 860px;
}

.n1-faq__title {
  margin: 0 0 20px;
  font-size: 26px;
  text-align: center;
}

.n1-faq__list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.n1-faq__question {
  width: 100%;
  border: none;
  background: transparent;
  padding: 16px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
  font-size: 15px;
  font-weight: 600;
  color: var(--n1-color-text);
  cursor: pointer;
}

.n1-faq__sign {
  font-size: 18px;
  color: var(--n1-color-primary);
}

.n1-faq__answer {
  padding: 0 20px 16px;
  font-size: 14px;
  color: var(--n1-color-text-muted);
}
</style>
