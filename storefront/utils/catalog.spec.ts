import { describe, expect, it } from 'vitest'

import { storefrontFailure } from './api'
import { catalogQuery, galleryFor, inquiryItem, productTitleFor } from './catalog'
import type { StorefrontProductSummary } from '../types/storefront'

const product: StorefrontProductSummary = {
  id: 'site-product',
  productId: 'master-product',
  spuCode: 'lamp',
  siteSlug: 'led-panel',
  titleI18n: { en: 'LED Panel', 'zh-CN': '面板灯' },
  coverImageUrl: '/public/cover.jpg',
  skus: [
    { id: 'warm', skuCode: 'A', unit: 'PCS', moq: 100, images: ['/public/cover.jpg'] },
    { id: 'cold', skuCode: 'B', unit: 'PCS', moq: 10, images: ['/public/second.jpg'] },
  ],
}

describe('商品目录与询盘', () => {
  it('列表和区块只使用后端支持的分页参数', () => {
    expect(catalogQuery('a', 'en', 2, 12)).toEqual({ siteId: 'a', locale: 'en', pageNo: 2, pageSize: 12 })
    expect(catalogQuery('b', 'zh-CN', 1, 500).pageSize).toBe(100)
  })

  it('使用站点标题和去重后的图片，询盘绑定主产品及真实 SKU', () => {
    expect(productTitleFor(product, 'zh-CN')).toBe('面板灯')
    expect(galleryFor(product)).toEqual(['/public/cover.jpg', '/public/second.jpg'])
    const items = product.skus.map((sku, i) => inquiryItem(product, sku, 'en', i ? 20 : undefined))
    expect(items).toMatchObject([
      { productId: 'master-product', skuId: 'warm', quantity: 100, productName: 'LED Panel' },
      { productId: 'master-product', skuId: 'cold', quantity: 20, productName: 'LED Panel' },
    ])
  })

  it('区分站点不存在、限流、服务故障和网络中断', () => {
    for (const status of [404, 429, 500])
      expect(storefrontFailure({ response: { status } }).statusCode).toBe(status)
    expect(storefrontFailure(new Error('network')).statusCode).toBe(503)
  })
})
