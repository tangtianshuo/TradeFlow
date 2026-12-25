<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原消防独立站底部咨询行动条（PageViews.tsx CTA 1:1 移植）
-->
<script setup lang="ts">
import LegacyIcon from '~/components/legacy/LegacyIcon.vue'

defineProps<{
  locale: string
}>()
</script>

<template>
  <section class="cta-band">
    <div class="wrap">
      <div>
        <h2>{{ locale === 'zh-CN' ? '专业守护，从正确选择开始。' : 'The right protection starts here.' }}</h2>
        <p>{{ locale === 'zh-CN' ? '告诉我们您的项目需求，帮助您匹配合适的产品。' : 'Tell us about your project. We’ll help you find the right equipment.' }}</p>
      </div>
      <NuxtLink class="btn" :to="`/${locale}/contact`">
        {{ locale === 'zh-CN' ? '联系专业团队' : 'Talk to our team' }}
        <LegacyIcon />
      </NuxtLink>
    </div>
  </section>
</template>
