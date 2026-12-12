/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站多 SKU 询盘清单 Composable：跨目录页与详情页共享已勾选 SKU 与数量
 */

import { computed, useState } from '#imports'
import type { InquiryCartItem } from '~/types/storefront'

export function useInquiryCart() {
  const items = useState<InquiryCartItem[]>('storefront-inquiry-cart', () => [])
  const drawerOpen = useState<boolean>('storefront-inquiry-drawer', () => false)

  const totalCount = computed(() => items.value.length)
  const totalQuantity = computed(() => items.value.reduce((acc, item) => acc + item.quantity, 0))

  function hasSku(skuId: string): boolean {
    return items.value.some((item) => item.skuId === skuId)
  }

  function addItem(entry: InquiryCartItem) {
    const qty = Number.isFinite(entry.quantity) && entry.quantity > 0 ? entry.quantity : 1
    const existingIndex = items.value.findIndex((item) => item.skuId === entry.skuId)
    if (existingIndex >= 0) {
      const current = items.value[existingIndex]
      items.value[existingIndex] = {
        ...current,
        quantity: current.quantity + qty,
        customRequirement: entry.customRequirement || current.customRequirement,
      }
      return
    }

    items.value.push({
      ...entry,
      quantity: qty,
      unit: entry.unit || 'PCS',
    })
  }

  function addMany(entries: InquiryCartItem[]) {
    for (const entry of entries) {
      addItem(entry)
    }
  }

  function updateQuantity(skuId: string, quantity: number) {
    const target = items.value.find((item) => item.skuId === skuId)
    if (!target)
      return
    target.quantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 1
  }

  function updateRequirement(skuId: string, requirement: string) {
    const target = items.value.find((item) => item.skuId === skuId)
    if (!target)
      return
    target.customRequirement = requirement
  }

  function removeItem(skuId: string) {
    items.value = items.value.filter((item) => item.skuId !== skuId)
  }

  function clearCart() {
    items.value = []
  }

  function openDrawer() {
    drawerOpen.value = true
  }

  function closeDrawer() {
    drawerOpen.value = false
  }

  return {
    items,
    drawerOpen,
    totalCount,
    totalQuantity,
    hasSku,
    addItem,
    addMany,
    updateQuantity,
    updateRequirement,
    removeItem,
    clearCart,
    openDrawer,
    closeDrawer,
  }
}
