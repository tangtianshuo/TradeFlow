<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 商务邮箱自动识别与链接渲染组件（BusinessEmail.tsx 1:1 移植）
-->
<script setup lang="ts">
import { computed } from '#imports'

const props = withDefaults(defineProps<{
  copy?: string | null
  email?: string | null
  showEmail?: boolean
}>(), {
  copy: '',
  email: null,
  showEmail: false,
})

const EMAIL_RE = /(?:mailto:)?[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/i

const address = computed(() => props.email?.trim() || '')
const mailtoHref = computed(() => (
  address.value
    ? `mailto:${encodeURIComponent(address.value).replace('%40', '@')}`
    : ''
))

const text = computed(() => props.copy?.trim() ?? '')
const parts = computed(() => text.value.split(new RegExp(`(${EMAIL_RE.source})`, 'i')))

const inlineMode = computed(() => parts.value.length > 1 && Boolean(address.value))
const copyWithoutEmail = computed(() => (
  parts.value.length === 1
    ? text.value
    : text.value
      .split('\n')
      .filter(line => !EMAIL_RE.test(line))
      .join('\n')
      .trim()
))
</script>

<template>
  <p v-if="inlineMode" class="prose preserve-lines">
    <template v-for="(part, idx) in parts" :key="idx">
      <template v-if="idx % 2 === 0">
        {{ part }}
      </template>
      <a v-else class="text-link" :href="mailtoHref">{{ address }}</a>
    </template>
  </p>
  <template v-else>
    <p v-if="copyWithoutEmail" class="prose preserve-lines">
      {{ copyWithoutEmail }}
    </p>
    <p v-if="showEmail && address">
      <a class="text-link" :href="mailtoHref">{{ address }}</a>
    </p>
  </template>
</template>
