/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Nuxt 3 SSR 配置文件：多独立站按请求 Host 渲染，内置服务端 API、公开接口配置与设计 Token 样式表
 */
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  telemetry: false,
  ssr: true,
  css: [
    '~/assets/css/tokens.css',
    '~/assets/css/legacy/base.css',
    '~/assets/css/legacy/modern.css',
    '~/assets/css/legacy/hero.css',
    '~/assets/css/legacy/platform.css',
    '~/assets/css/legacy/poenyhome.css',
  ],
  runtimeConfig: {
    apiInternalBase: process.env.NUXT_API_INTERNAL_BASE ?? 'http://localhost:3000/api',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE ?? '/api',
    },
  },
  routeRules: {
    '/**': {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
    },
  },
  app: {
    head: {
      title: 'TradeFlow Storefront',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      ],
    },
  },
})
