import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { Not } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SystemErrorCode } from '../../system/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { PimProductEntity } from '../entities/pim-product.entity'
import { PimSiteProductEntity } from '../entities/pim-site-product.entity'
import { PimSkuEntity } from '../entities/pim-sku.entity'
import { PimErrorCode } from '../error-codes'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../pim.constants'
import { PimSiteProductService } from './site-product.service'

interface MockRepo<T extends object> {
  repo: Repository<T>
  create: jest.Mock<(data: Partial<T>) => T>
  save: jest.Mock<(entity: T) => Promise<T>>
  find: jest.Mock<(...args: unknown[]) => Promise<T[]>>
  findOne: jest.Mock<(...args: unknown[]) => Promise<T | null>>
}

function createRepoMock<T extends object>(): MockRepo<T> {
  const create = jest.fn((data: Partial<T>) => ({ ...data }) as T)
  const save = jest.fn((entity: T) => Promise.resolve(entity))
  const find = jest.fn(() => Promise.resolve([] as T[]))
  const findOne = jest.fn(() => Promise.resolve(null as T | null))
  return {
    repo: { create, save, find, findOne } as unknown as Repository<T>,
    create,
    save,
    find,
    findOne,
  }
}

describe('PimSiteProductService', () => {
  let service: PimSiteProductService
  let siteProductRepo: MockRepo<PimSiteProductEntity>
  let productRepo: MockRepo<PimProductEntity>
  let skuRepo: MockRepo<PimSkuEntity>
  let assertSiteAccessMock: jest.Mock<(userId: string, siteId: string) => Promise<void>>

  beforeEach(() => {
    siteProductRepo = createRepoMock<PimSiteProductEntity>()
    productRepo = createRepoMock<PimProductEntity>()
    skuRepo = createRepoMock<PimSkuEntity>()
    assertSiteAccessMock = jest.fn(() => Promise.resolve())

    const siteScopeService = {
      assertSiteAccess: assertSiteAccessMock,
      getScopeContext: jest.fn(() =>
        Promise.resolve({
          userId: 'user-1',
          isAllScope: true,
          hasValidScope: true,
          effectiveScope: 1,
          allowedSiteIds: 'ALL' as const,
          teamUserIds: 'ALL' as const,
          hasExplicitSiteRestriction: false,
        }),
      ),
    } as unknown as SiteScopeService

    service = new PimSiteProductService(
      siteProductRepo.repo,
      productRepo.repo,
      skuRepo.repo,
      siteScopeService,
    )
  })

  it('越权访问未授权站点时应抛出 403 越权错误', async () => {
    assertSiteAccessMock.mockRejectedValueOnce(
      businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      }),
    )

    await expect(
      service.batchAssign({ siteId: 'site-forbidden', productIds: ['prod-1'] }, 'user-1'),
    ).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
    expect(productRepo.find).not.toHaveBeenCalled()
  })

  it('已停用产品或下属全部 SKU 均停用的产品应被阻断分配与上架', async () => {
    productRepo.find.mockResolvedValueOnce([
      {
        id: 'prod-disabled',
        spuCode: 'SPU-D',
        status: PIM_PRODUCT_STATUS.DISABLED,
      } as unknown as PimProductEntity,
    ])
    skuRepo.find.mockResolvedValueOnce([])

    await expect(
      service.batchAssign({ siteId: 'site-1', productIds: ['prod-disabled'] }, 'user-1'),
    ).rejects.toMatchObject({
      code: PimErrorCode.SKU_DISABLED_FORBIDDEN.code,
    })

    productRepo.find.mockResolvedValueOnce([
      {
        id: 'prod-all-sku-disabled',
        spuCode: 'SPU-2',
        status: PIM_PRODUCT_STATUS.ACTIVE,
      } as unknown as PimProductEntity,
    ])
    skuRepo.find.mockResolvedValueOnce([
      {
        id: 'sku-1',
        productId: 'prod-all-sku-disabled',
        status: PIM_SKU_STATUS.DISABLED,
      } as unknown as PimSkuEntity,
      {
        id: 'sku-2',
        productId: 'prod-all-sku-disabled',
        status: PIM_SKU_STATUS.DISABLED,
      } as unknown as PimSkuEntity,
    ])

    await expect(
      service.batchAssign(
        { siteId: 'site-1', productIds: ['prod-all-sku-disabled'], isPublished: true },
        'user-1',
      ),
    ).rejects.toMatchObject({
      code: PimErrorCode.SKU_DISABLED_FORBIDDEN.code,
    })
  })

  it('同站点内重复 siteSlug 应拦截并抛出 SITE_PRODUCT_SLUG_DUPLICATE', async () => {
    const existingRecord = {
      id: 'sp-1',
      siteId: 'site-1',
      productId: 'prod-1',
      isPublished: false,
      siteSlug: null,
      sort: 0,
    } as unknown as PimSiteProductEntity

    siteProductRepo.findOne
      .mockResolvedValueOnce(existingRecord)
      .mockResolvedValueOnce({
        id: 'sp-other',
        siteId: 'site-1',
        siteSlug: 'led-floodlight-100w',
      } as unknown as PimSiteProductEntity)

    productRepo.findOne.mockResolvedValueOnce({
      id: 'prod-1',
      spuCode: 'SPU-1',
      nameI18n: { en: 'Floodlight', 'zh-CN': '投光灯' },
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity)

    await expect(
      service.update('sp-1', { siteSlug: 'led-floodlight-100w' }, 'user-1'),
    ).rejects.toMatchObject({
      code: PimErrorCode.SITE_PRODUCT_SLUG_DUPLICATE.code,
    })

    expect(siteProductRepo.findOne).toHaveBeenLastCalledWith({
      where: {
        siteId: 'site-1',
        siteSlug: 'led-floodlight-100w',
        id: Not('sp-1'),
      },
    })
  })

  it('未设置站内覆写标题时 resolvedTitleI18n 应自动回退至产品主档名称', async () => {
    const record = {
      id: 'sp-1',
      siteId: 'site-1',
      productId: 'prod-1',
      isPublished: false,
      publishedAt: null,
      overrideTitleI18n: null,
      overrideSummaryI18n: null,
      overrideDescriptionI18n: null,
      overrideSeoI18n: null,
      siteSlug: null,
      sort: 0,
      createTime: new Date(),
      updateTime: new Date(),
    } as unknown as PimSiteProductEntity

    const product = {
      id: 'prod-1',
      spuCode: 'SPU-1',
      nameI18n: { en: 'LED High Bay', 'zh-CN': 'LED 工矿灯' },
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity

    siteProductRepo.findOne
      .mockResolvedValueOnce(record)
      .mockResolvedValueOnce(null)
    productRepo.findOne.mockResolvedValueOnce(product)
    skuRepo.find.mockResolvedValueOnce([
      {
        id: 'sku-1',
        productId: 'prod-1',
        status: PIM_SKU_STATUS.ACTIVE,
      } as unknown as PimSkuEntity,
    ])
    siteProductRepo.save.mockImplementation((entity: PimSiteProductEntity) =>
      Promise.resolve(entity),
    )

    const result = await service.update(
      'sp-1',
      { isPublished: true, siteSlug: 'led-high-bay' },
      'user-1',
    )

    expect(result.isPublished).toBe(true)
    expect(result.siteSlug).toBe('led-high-bay')
    expect(result.resolvedTitleI18n).toEqual({ en: 'LED High Bay', 'zh-CN': 'LED 工矿灯' })
  })

  it('overrideTitleI18n 为空对象 {} 时不应抹除主档名称，且主档已软删的遗留记录允许强制下架解除死锁', async () => {
    const recordWithEmptyOverride = {
      id: 'sp-empty-ov',
      siteId: 'site-1',
      productId: 'prod-1',
      isPublished: true,
      publishedAt: new Date(),
      overrideTitleI18n: {},
      overrideSummaryI18n: null,
      overrideDescriptionI18n: null,
      overrideSeoI18n: null,
      siteSlug: 'cup-01',
      sort: 0,
      createTime: new Date(),
      updateTime: new Date(),
    } as unknown as PimSiteProductEntity

    siteProductRepo.findOne.mockResolvedValueOnce(recordWithEmptyOverride)
    productRepo.findOne.mockResolvedValueOnce({
      id: 'prod-1',
      spuCode: 'CUP-01',
      nameI18n: { en: 'Vacuum Cup', 'zh-CN': '真空保温杯' },
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity)

    const updated = await service.update(
      'sp-empty-ov',
      { overrideTitleI18n: { en: 'Custom EN Only' } },
      'user-1',
    )
    expect(updated.resolvedTitleI18n).toEqual({
      en: 'Custom EN Only',
      'zh-CN': '真空保温杯',
    })

    // 主档已删时执行 isPublished: false 强制下架不抛 PRODUCT_NOT_EXISTS
    siteProductRepo.findOne.mockResolvedValueOnce({
      ...recordWithEmptyOverride,
      productId: 'prod-deleted',
      isPublished: true,
    })
    productRepo.findOne.mockResolvedValueOnce(null)

    const unpublished = await service.update('sp-empty-ov', { isPublished: false }, 'user-1')
    expect(unpublished.isPublished).toBe(false)
  })
})
