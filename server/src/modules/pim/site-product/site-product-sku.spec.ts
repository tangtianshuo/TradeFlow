import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { PimProductEntity } from '../entities/pim-product.entity'
import type { PimSiteProductSkuEntity } from '../entities/pim-site-product-sku.entity'
import type { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import type { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_SKU_STATUS } from '../pim.constants'
import { PimSiteProductService } from './site-product.service'

describe('PimSiteProductService.syncEnabledSkus', () => {
  const siteProduct = {
    id: 'sp-1',
    siteId: 'site-1',
    productId: 'prod-1',
  } as PimSiteProductEntity

  function createService(skus: Partial<PimSkuEntity>[], existingRows: Partial<PimSiteProductSkuEntity>[] = []) {
    const saved: PimSiteProductSkuEntity[] = []
    const removed: PimSiteProductSkuEntity[] = []

    const skuRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue(skus),
    } as unknown as Repository<PimSkuEntity>

    const siteProductSkuRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue(existingRows),
      create: jest.fn((data: unknown) => data),
      save: jest.fn((rows: PimSiteProductSkuEntity[]) => {
        saved.push(...rows)
        return Promise.resolve(rows)
      }),
      softRemove: jest.fn((rows: PimSiteProductSkuEntity[]) => {
        removed.push(...rows)
        return Promise.resolve(rows)
      }),
    } as unknown as Repository<PimSiteProductSkuEntity>

    const service = new PimSiteProductService(
      {} as Repository<PimSiteProductEntity>,
      {} as Repository<PimProductEntity>,
      skuRepo,
      {} as SiteScopeService,
      siteProductSkuRepo,
    )

    return { service, saved, removed }
  }

  it('拒绝不属于当前产品或已停用的 SKU 进入白名单', async () => {
    const { service } = createService([
      { id: 'sku-other', productId: 'prod-2', status: PIM_SKU_STATUS.ACTIVE },
      { id: 'sku-disabled', productId: 'prod-1', status: PIM_SKU_STATUS.DISABLED },
    ])

    await expect(service.syncEnabledSkus(siteProduct, ['sku-other']))
      .rejects.toThrow(PimErrorCode.SITE_PRODUCT_SKU_INVALID.message)

    await expect(service.syncEnabledSkus(siteProduct, ['sku-disabled']))
      .rejects.toThrow(PimErrorCode.SITE_PRODUCT_SKU_INVALID.message)
  })

  it('按数组顺序保存白名单并软删移出的旧 SKU', async () => {
    const { service, saved, removed } = createService(
      [
        { id: 'sku-1', productId: 'prod-1', status: PIM_SKU_STATUS.ACTIVE },
        { id: 'sku-2', productId: 'prod-1', status: PIM_SKU_STATUS.ACTIVE },
      ],
      [{ id: 'row-old', siteProductId: 'sp-1', skuId: 'sku-old', sort: 0 }],
    )

    const ids = await service.syncEnabledSkus(siteProduct, ['sku-2', 'sku-1'])
    expect(ids).toEqual(['sku-2', 'sku-1'])
    expect(removed.map(r => r.skuId)).toEqual(['sku-old'])
    expect(saved.map(r => ({ skuId: r.skuId, sort: r.sort }))).toEqual([
      { skuId: 'sku-2', sort: 0 },
      { skuId: 'sku-1', sort: 1 },
    ])
  })
})
