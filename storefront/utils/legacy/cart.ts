/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原双品牌独立站询价清单本地存储读写工具（兼容 UUID SKU 主键与 20 条上限）
 */

export interface LegacyCartItem {
  skuId: string
  quantity: number
  title: string
  code: string
}

function cartStorageKey(siteId: string): string {
  return `sentra-cart-${siteId}`
}

export function readLegacyCart(siteId: string): LegacyCartItem[] {
  if (typeof window === 'undefined' || !siteId)
    return []
  try {
    const raw = JSON.parse(window.localStorage.getItem(cartStorageKey(siteId)) || '[]')
    if (!Array.isArray(raw))
      return []
    return raw
      .filter((v): v is LegacyCartItem => (
        Boolean(v)
        && typeof v === 'object'
        && typeof (v as LegacyCartItem).skuId === 'string'
        && (v as LegacyCartItem).skuId.trim().length > 0
        && Number.isInteger((v as LegacyCartItem).quantity)
        && (v as LegacyCartItem).quantity > 0
        && (v as LegacyCartItem).quantity <= 9999
        && typeof (v as LegacyCartItem).title === 'string'
        && typeof (v as LegacyCartItem).code === 'string'
      ))
      .slice(0, 20)
  }
  catch {
    return []
  }
}

export function writeLegacyCart(siteId: string, items: LegacyCartItem[]): void {
  if (typeof window === 'undefined' || !siteId)
    return
  window.localStorage.setItem(cartStorageKey(siteId), JSON.stringify(items.slice(0, 20)))
  window.dispatchEvent(new Event('cart-updated'))
}
