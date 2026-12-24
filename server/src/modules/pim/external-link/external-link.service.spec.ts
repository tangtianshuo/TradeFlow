import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { PimSiteExternalLinkEntity } from '../entities/pim-site-external-link.entity'
import type { PimSiteProductSkuEntity } from '../entities/pim-site-product-sku.entity'
import type { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import { PimErrorCode } from '../error-codes'
import { PimExternalLinkService, validateTrustedExternalUrl } from './external-link.service'

describe('validateTrustedExternalUrl', () => {
  it('允许 HTTPS 且精确或子域命中白名单的地址', () => {
    expect(validateTrustedExternalUrl('https://alibaba.com/product/1', ['alibaba.com']))
      .toBe('https://alibaba.com/product/1')
    expect(validateTrustedExternalUrl('https://shop.alibaba.com/p/2', ['alibaba.com']))
      .toBe('https://shop.alibaba.com/p/2')
  })

  it('拒绝 HTTP、含凭据、非白名单与仿冒后缀域名', () => {
    for (const bad of [
      'http://alibaba.com/product/1',
      'https://user:pass@alibaba.com/product/1',
      'https://evil-alibaba.com/product/1',
      'https://example.org/p',
      'not-a-url',
    ]) {
      expect(() => validateTrustedExternalUrl(bad, ['alibaba.com'])).toThrow(
        PimErrorCode.EXTERNAL_LINK_DOMAIN_UNTRUSTED.message,
      )
    }
  })
})

describe('PimExternalLinkService', () => {
  const siteId = '11111111-1111-4111-8111-111111111111'
  const productId = '22222222-2222-4222-8222-222222222222'
  const skuId = '33333333-3333-4333-8333-333333333333'

  it('外链关联 SKU 不在站点白名单时拒绝创建', async () => {
    const linkRepo = { create: jest.fn(), save: jest.fn() } as unknown as Repository<PimSiteExternalLinkEntity>
    const siteProductRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: 'sp-1', siteId, productId }),
    } as unknown as Repository<PimSiteProductEntity>
    const siteProductSkuRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue(null),
    } as unknown as Repository<PimSiteProductSkuEntity>
    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const service = new PimExternalLinkService(linkRepo, siteProductRepo, siteProductSkuRepo, siteScope)

    await expect(
      service.create(
        {
          siteId,
          productId,
          skuId,
          platform: 'alibaba',
          kind: 'product',
          url: 'https://www.alibaba.com/product-detail/test.html',
        },
        ['alibaba.com'],
        'u-1',
      ),
    ).rejects.toThrow(PimErrorCode.SITE_PRODUCT_SKU_INVALID.message)
  })
})
