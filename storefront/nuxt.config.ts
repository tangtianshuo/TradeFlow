/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Nuxt 3 SSR 配置文件：多独立站按请求 Host 渲染，内置服务端 API 与公开接口运行期配置
 */
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  ssr: true,
  runtimeConfig: {
    apiInternalBase: process.env.NUXT_API_INTERNAL_BASE ?? 'http://localhost:3000/api',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE ?? '/api',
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
