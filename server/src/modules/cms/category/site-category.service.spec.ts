import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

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
})
