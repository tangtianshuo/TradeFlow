import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimErrorCode } from '../../pim/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import type { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsSiteCategoryService } from './site-category.service'

describe('CmsSiteCategoryService', () => {
  const siteA = '11111111-1111-4111-8111-111111111111'
  const siteB = '22222222-2222-4222-8222-222222222222'

  it('禁止跨站父级与成环父级', async () => {
    const categories = new Map<string, Partial<CmsSiteCategoryEntity>>([
      ['cat-a', { id: 'cat-a', siteId: siteA, parentId: null, slug: 'a', isEnabled: true }],
      ['cat-a-child', { id: 'cat-a-child', siteId: siteA, parentId: 'cat-a', slug: 'a-child', isEnabled: true }],
      ['cat-b', { id: 'cat-b', siteId: siteB, parentId: null, slug: 'b', isEnabled: true }],
    ])

    const catRepo = {
      findOne: jest.fn(({ where }: { where: { id?: string } }) =>
        Promise.resolve(where.id ? (categories.get(where.id) ?? null) : null),
      ),
      count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
      save: jest.fn(),
    } as unknown as Repository<CmsSiteCategoryEntity>

    const prodCatRepo = {
      count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    } as unknown as Repository<CmsSiteProductCategoryEntity>

    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const service = new CmsSiteCategoryService(catRepo, prodCatRepo, siteScope)

    await expect(service.update('cat-a', { parentId: 'cat-b' }, 'u-1'))
      .rejects.toThrow(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message)

    await expect(service.update('cat-a', { parentId: 'cat-a-child' }, 'u-1'))
      .rejects.toThrow(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message)
  })

  it('分类下存在关联商品时禁止删除或停用', async () => {
    const catRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        id: 'cat-1',
        siteId: siteA,
        parentId: null,
        slug: 'sprayers',
        isEnabled: true,
      }),
      count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
    } as unknown as Repository<CmsSiteCategoryEntity>

    const prodCatRepo = {
      count: jest.fn<() => Promise<number>>().mockResolvedValue(3),
    } as unknown as Repository<CmsSiteProductCategoryEntity>

    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const service = new CmsSiteCategoryService(catRepo, prodCatRepo, siteScope)

    await expect(service.remove('cat-1', 'u-1'))
      .rejects.toThrow(CmsErrorCode.SITE_CATEGORY_IN_USE.message)

    await expect(service.update('cat-1', { isEnabled: false }, 'u-1'))
      .rejects.toThrow(CmsErrorCode.SITE_CATEGORY_IN_USE.message)
  })

  it('禁止将启用中的子分类挂载于停用父分类下，且绑定商品分类强制校验 siteProductId 归属目标站点', async () => {
    const catRepo = {
      findOne: jest.fn(({ where }: { where: { id?: string, slug?: string } }) => {
        if (where.slug)
          return Promise.resolve(null)
        if (where.id === 'cat-disabled') {
          return Promise.resolve({
            id: 'cat-disabled',
            siteId: siteA,
            parentId: null,
            slug: 'disabled-parent',
            isEnabled: false,
          })
        }
        return Promise.resolve(null)
      }),
      find: jest.fn(() => Promise.resolve([])),
    } as unknown as Repository<CmsSiteCategoryEntity>

    const prodCatRepo = {
      find: jest.fn(() => Promise.resolve([])),
    } as unknown as Repository<CmsSiteProductCategoryEntity>

    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const siteProductRepo = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue(null),
    } as unknown as Repository<PimSiteProductEntity>

    const service = new CmsSiteCategoryService(catRepo, prodCatRepo, siteScope, siteProductRepo)

    await expect(
      service.create(
        {
          siteId: siteA,
          parentId: 'cat-disabled',
          slug: 'enabled-child',
          nameI18n: { en: 'Child' },
          isEnabled: true,
        },
        'u-1',
      ),
    ).rejects.toThrow(CmsErrorCode.SITE_CATEGORY_PARENT_INVALID.message)

    await expect(
      service.bindProductCategories(
        {
          siteId: siteA,
          siteProductId: 'sp-belongs-to-site-b',
          categoryIds: [],
        },
        'u-1',
      ),
    ).rejects.toThrow(PimErrorCode.SITE_PRODUCT_NOT_EXISTS.message)
  })
})
