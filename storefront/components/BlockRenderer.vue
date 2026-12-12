<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 页面区块分发渲染器：支持 HERO / PRODUCT_GRID / FEATURE_LIST / FAQ / INQUIRY_FORM / RICH_TEXT
-->
<script setup lang="ts">
import { computed } from '#imports'
import FaqBlock from '~/components/blocks/FaqBlock.vue'
import FeatureListBlock from '~/components/blocks/FeatureListBlock.vue'
import HeroBlock from '~/components/blocks/HeroBlock.vue'
import InquiryFormBlock from '~/components/blocks/InquiryFormBlock.vue'
import ProductGridBlock from '~/components/blocks/ProductGridBlock.vue'
import RichTextBlock from '~/components/blocks/RichTextBlock.vue'
import type { StorefrontPageBlock, StorefrontProductSummary } from '~/types/storefront'

const props = defineProps<{
  blocks: StorefrontPageBlock[]
  inlineProducts?: StorefrontProductSummary[]
}>()

const visibleBlocks = computed(() => (
  [...(props.blocks || [])]
    .filter((block) => block.isVisible !== false)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))
))
</script>

<template>
  <div class="n1-blocks">
    <template v-for="block in visibleBlocks" :key="block.id || block.blockKey">
      <HeroBlock v-if="block.blockType === 'HERO'" :block="block" />
      <ProductGridBlock
        v-else-if="block.blockType === 'PRODUCT_GRID'"
        :block="block"
        :inline-products="inlineProducts"
      />
      <FeatureListBlock v-else-if="block.blockType === 'FEATURE_LIST'" :block="block" />
      <FaqBlock v-else-if="block.blockType === 'FAQ'" :block="block" />
      <InquiryFormBlock v-else-if="block.blockType === 'INQUIRY_FORM'" :block="block" />
      <RichTextBlock v-else-if="block.blockType === 'RICH_TEXT'" :block="block" />
    </template>
  </div>
</template>
