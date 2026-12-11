<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多独立站 SSR 基础入口页：验证按 Host 解析站点上下文与双语能力就绪
-->
<script setup lang="ts">
import { useRequestHeaders, useRuntimeConfig } from '#imports'
import { normalizeSiteHost, resolveSupportedLocale } from '~/utils/site-host'

const headers = useRequestHeaders(['x-forwarded-host', 'host', 'accept-language'])
const config = useRuntimeConfig()

const resolvedHost = normalizeSiteHost(headers['x-forwarded-host'] || headers.host) ?? 'localhost'
const locale = resolveSupportedLocale(headers['accept-language'])
</script>

<template>
  <main style="max-width: 720px; margin: 64px auto; padding: 0 24px; font-family: system-ui, sans-serif;">
    <h1>TradeFlow Storefront</h1>
    <p>多独立站 SSR 渲染节点已就绪。</p>
    <ul>
      <li>Host: <code>{{ resolvedHost }}</code></li>
      <li>Locale: <code>{{ locale }}</code></li>
      <li>API Base: <code>{{ config.public.apiBase }}</code></li>
    </ul>
  </main>
</template>
