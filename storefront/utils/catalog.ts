/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 商品列表、首页区块及详情共享的公开查询、展示和询盘行转换
 */
import { pickI18nText } from './i18n'

import type {
  InquiryCartItem,
  StorefrontCategory,
  StorefrontLocale,
  StorefrontProductSummary,
  StorefrontSku,
} from '~/types/storefront'

export function catalogQuery(siteId: string, locale: StorefrontLocale, pageNo: number, pageSize: number): Record<string, string | number> {
  return { siteId, locale, pageNo, pageSize: Math.min(100, Math.max(1, Math.floor(pageSize))) }
}

export function productTitleFor(product: StorefrontProductSummary, locale: StorefrontLocale) {
  return pickI18nText(product.titleI18n, locale, product.spuCode || product.siteSlug)
}

export function galleryFor(product: StorefrontProductSummary): string[] {
  const galleryUrls = product.gallery?.map(item => item.url) ?? []
  const skuImages = product.skus?.flatMap(sku => sku.images ?? []) ?? []
  const images = [...galleryUrls, ...skuImages]
  if (product.coverImageUrl)
    images.unshift(product.coverImageUrl)
  return [...new Set(images.filter(Boolean))]
}

export function inquiryItem(product: StorefrontProductSummary, sku: StorefrontSku, locale: StorefrontLocale, quantity?: number): InquiryCartItem {
  return {
    productId: product.productId,
    skuId: sku.id,
    skuCode: sku.skuCode,
    productName: productTitleFor(product, locale),
    specSummary: pickI18nText(sku.nameI18n, locale, ''),
    quantity: quantity && quantity > 0 ? quantity : (sku.moq || 1),
    unit: sku.unit || 'PCS',
  }
}

/**
 * 严格筛选归属于当前分类（及其所有子孙分类）的商品列表：
 * - 当分类下无匹配商品时返回 `[]`，绝不回退全站不相关商品
 * - 内置已访问集合防环，避免异常父子分类数据死循环
 */
export function filterCategoryProducts(
  list: StorefrontProductSummary[],
  currentCategory: StorefrontCategory | null | undefined,
  allCategories: StorefrontCategory[],
): StorefrontProductSummary[] {
  if (!currentCategory)
    return []
  const targetIds = new Set<string>([currentCategory.id])
  let changed = true
  while (changed) {
    changed = false
    for (const cat of allCategories) {
      if (cat.parentId && targetIds.has(cat.parentId) && !targetIds.has(cat.id)) {
        targetIds.add(cat.id)
        changed = true
      }
    }
  }
  return list.filter(item => item.categoryIds?.some(id => targetIds.has(id)))
}
