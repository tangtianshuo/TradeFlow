/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 商品列表、首页区块及详情共享的公开查询、展示和询盘行转换
 */
import { pickI18nText } from './i18n'

import type { InquiryCartItem, StorefrontLocale, StorefrontProductSummary, StorefrontSku } from '~/types/storefront'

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
