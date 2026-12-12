<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: RICH_TEXT 富文本区块组件：安全过滤 HTML 并以标准版式渲染长文内容
-->
<script setup lang="ts">
import { computed } from '#imports'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import type { StorefrontPageBlock } from '~/types/storefront'
import { sanitizeRichTextHtml } from '~/utils/api'
import { resolveBlockContent } from '~/utils/block'

const props = defineProps<{
  block: StorefrontPageBlock
}>()

const { locale } = useStorefrontContext()
const content = computed(() => resolveBlockContent(props.block, locale.value))
const title = computed(() => String(content.value.title || ''))
const safeHtml = computed(() => {
  const rawHtml = String(content.value.html || content.value.body || '')
  return sanitizeRichTextHtml(rawHtml)
})
</script>

<template>
  <section class="n1-block">
    <div class="n1-container n1-richtext">
      <h2 v-if="title" class="n1-richtext__title">
        {{ title }}
      </h2>
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div class="n1-richtext__body" v-html="safeHtml" />
    </div>
  </section>
</template>

<style scoped>
.n1-block {
  padding: 40px 0;
}

.n1-richtext {
  max-width: 860px;
}

.n1-richtext__title {
  margin: 0 0 16px;
  font-size: 26px;
}

.n1-richtext__body {
  font-size: 15px;
  color: var(--n1-color-text);
}
</style>
