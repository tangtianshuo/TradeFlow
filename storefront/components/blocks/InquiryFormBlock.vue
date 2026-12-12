<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: INQUIRY_FORM 区块组件：包装多 SKU 询盘表单并渲染区块标题与引导文案
-->
<script setup lang="ts">
import { computed } from '#imports'
import InquiryForm from '~/components/InquiryForm.vue'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { StorefrontPageBlock } from '~/types/storefront'
import { resolveBlockContent } from '~/utils/block'

const props = defineProps<{
  block: StorefrontPageBlock
}>()

const { locale } = useStorefrontContext()
const content = computed(() => resolveBlockContent(props.block, locale.value))
const title = computed(() => String(content.value.title || ''))
const description = computed(() => String(content.value.description || content.value.subtitle || ''))
</script>

<template>
  <section class="n1-block">
    <div class="n1-container n1-inquiry-block">
      <InquiryForm :title="title" :description="description" />
    </div>
  </section>
</template>

<style scoped>
.n1-block {
  padding: 48px 0;
}

.n1-inquiry-block {
  max-width: 860px;
}
</style>
