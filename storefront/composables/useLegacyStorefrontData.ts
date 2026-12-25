/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站（SafetyBackpack / Poenyhome）SSR 全量分类与目录商品同步上下文共享加载器
 *       （所有 Nuxt Composable 均在同步阶段捕获，避免跨 await 丢失 Nuxt 实例上下文）
 */

import { computed, useAsyncData } from '#imports'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { unwrapApiResponse } from '~/utils/api'
import {
  projectLegacyCategories,
  projectLegacyContent,
  projectLegacyProducts,
} from '~/utils/legacy/brand-and-catalog'

export function useLegacyCategoriesSync() {
  const { context, site, locale } = useStorefrontContext()

  const rawCategories = computed(() => context.value?.rawCategories ?? [])
  const categories = computed(() => (
    projectLegacyCategories(rawCategories.value, locale.value)
  ))
  const content = computed(() => projectLegacyContent(site.value, locale.value))

  return {
    rawCategories,
    categories,
    content,
  }
}

export function useLegacyProductsAsync() {
  const { site, locale, previewToken } = useStorefrontContext()
  const { rawCategories, categories, content } = useLegacyCategoriesSync()
  const apiBase = useStorefrontApiBase()
  const headers = useStorefrontFetchHeaders()

  const asyncProducts = useAsyncData(
    () => `legacy-products-${site.value?.id || 'none'}-${previewToken.value || 'pub'}`,
    async () => {
      if (!site.value?.id)
        return [] as StorefrontProductSummary[]
      const query: Record<string, string | number> = {
        siteId: site.value.id,
        pageNo: 1,
        pageSize: 500,
      }
      if (previewToken.value)
        query.previewToken = previewToken.value
      const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
        `${apiBase}/public/storefront/products`,
        { query, headers },
      )
      const unwrapped = unwrapApiResponse(raw)
      return Array.isArray(unwrapped?.list) ? unwrapped.list : []
    },
  )

  const products = computed(() => (
    projectLegacyProducts(asyncProducts.data.value ?? [], categories.value, site.value, locale.value)
  ))

  return {
    asyncProducts,
    rawCategories,
    rawProducts: asyncProducts.data,
    productsError: asyncProducts.error,
    categories,
    products,
    content,
  }
}
