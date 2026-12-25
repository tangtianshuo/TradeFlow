/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站（SafetyBackpack / Poenyhome）SSR 全量分类与目录商品共享数据加载器
 */

import { computed, createError, useAsyncData } from '#imports'
import {
  useStorefrontApiBase,
  useStorefrontContext,
  useStorefrontFetchHeaders,
} from '~/composables/useStorefrontContext'
import type {
  ApiEnvelope,
  StorefrontCategory,
  StorefrontProductListResponse,
  StorefrontProductSummary,
} from '~/types/storefront'
import { storefrontFailure, unwrapApiResponse } from '~/utils/api'
import {
  projectLegacyCategories,
  projectLegacyContent,
  projectLegacyProducts,
} from '~/utils/legacy/brand-and-catalog'

export async function useLegacyCategoriesData() {
  const { site, locale, previewToken } = useStorefrontContext()

  const { data: rawCategories, error } = await useAsyncData(
    () => `legacy-categories-${site.value?.id || 'none'}-${previewToken.value || 'pub'}`,
    async () => {
      if (!site.value?.id)
        return [] as StorefrontCategory[]
      const apiBase = useStorefrontApiBase()
      const query: Record<string, string> = { siteId: site.value.id }
      if (previewToken.value)
        query.previewToken = previewToken.value
      const headers = useStorefrontFetchHeaders()
      const raw = await $fetch<ApiEnvelope<StorefrontCategory[]> | StorefrontCategory[]>(
        `${apiBase}/public/storefront/categories`,
        { query, headers },
      )
      const unwrapped = unwrapApiResponse(raw)
      return Array.isArray(unwrapped) ? unwrapped : []
    },
  )

  if (error.value)
    throw createError(storefrontFailure(error.value))

  const categories = computed(() => (
    projectLegacyCategories(rawCategories.value ?? [], locale.value)
  ))

  const content = computed(() => projectLegacyContent(site.value, locale.value))

  return {
    rawCategories,
    categories,
    content,
  }
}

export async function useLegacyCatalogData() {
  const { site, locale, previewToken } = useStorefrontContext()
  const { rawCategories, categories, content } = await useLegacyCategoriesData()

  const { data: rawProducts, error } = await useAsyncData(
    () => `legacy-products-${site.value?.id || 'none'}-${previewToken.value || 'pub'}`,
    async () => {
      if (!site.value?.id)
        return [] as StorefrontProductSummary[]
      const apiBase = useStorefrontApiBase()
      const query: Record<string, string | number> = {
        siteId: site.value.id,
        pageNo: 1,
        pageSize: 500,
      }
      if (previewToken.value)
        query.previewToken = previewToken.value
      const headers = useStorefrontFetchHeaders()
      const raw = await $fetch<ApiEnvelope<StorefrontProductListResponse> | StorefrontProductListResponse>(
        `${apiBase}/public/storefront/products`,
        { query, headers },
      )
      const unwrapped = unwrapApiResponse(raw)
      return Array.isArray(unwrapped?.list) ? unwrapped.list : []
    },
  )

  if (error.value)
    throw createError(storefrontFailure(error.value))

  const products = computed(() => (
    projectLegacyProducts(rawProducts.value ?? [], categories.value, site.value, locale.value)
  ))

  return {
    rawCategories,
    rawProducts,
    categories,
    products,
    content,
  }
}
