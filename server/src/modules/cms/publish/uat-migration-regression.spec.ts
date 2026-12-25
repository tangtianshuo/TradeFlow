import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { CmsCatalogSnapshotBuilder } from './catalog-snapshot.builder'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { PimEntityMediaEntity } from '../../pim/entities/pim-entity-media.entity'
import type { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSiteExternalLinkEntity } from '../../pim/entities/pim-site-external-link.entity'
import type { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_MEDIA_ROLE, PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import type { DeptEntity } from '../../system/entities/dept.entity'
import type { RoleEntity } from '../../system/entities/role.entity'
import type { UserRoleEntity } from '../../system/entities/user-role.entity'
import type { UserSiteScopeEntity } from '../../system/entities/user-site-scope.entity'
import type { UserEntity } from '../../system/entities/user.entity'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SITE } from '../../system/system.constants'
import type { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import type { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import type { CmsSiteEntity } from '../entities/cms-site.entity'
import type { LegacyMigrationBundle } from '../migration/bundle-schema'
import { precheckMigrationBundle } from '../migration/bundle-schema'

describe('UAT A01 / A02 与迁移包预检回归', () => {
  it('UAT A01: 仅拥有保温杯站权限的员工无法访问消防站，撤权后原会话立即失权', async () => {
    let allowedSites = ['site-poeny']

    const siteScope = new SiteScopeService(
      {
        findOne: jest.fn(() => Promise.resolve({ id: 'emp-1', status: true, deptId: null })),
      } as unknown as Repository<UserEntity>,
      {
        find: jest.fn(() => Promise.resolve([{ userId: 'emp-1', roleId: 'role-ops' }])),
      } as unknown as Repository<UserRoleEntity>,
      {
        find: jest.fn(() => Promise.resolve([{ id: 'role-ops', code: 'site_ops', dataScope: DATA_SCOPE_SITE, status: true }])),
      } as unknown as Repository<RoleEntity>,
      { find: jest.fn(() => Promise.resolve([])) } as unknown as Repository<DeptEntity>,
      {
        find: jest.fn(() => Promise.resolve(allowedSites.map(siteId => ({ userId: 'emp-1', siteId })))),
      } as unknown as Repository<UserSiteScopeEntity>,
    )

    expect(await siteScope.canAccessSite('emp-1', 'site-poeny')).toBe(true)
    expect(await siteScope.canAccessSite('emp-1', 'site-safety')).toBe(false)
    await expect(siteScope.assertSiteAccess('emp-1', 'site-safety')).rejects.toThrow()

    // 撤销全部站点授权后实时生效（fail-closed）
    allowedSites = []
    expect(await siteScope.canAccessSite('emp-1', 'site-poeny')).toBe(false)
  })

  it('UAT A02: 同 SPU 跨站按白名单分别冻结各自 SKU 与授权素材，不泄露私有素材', async () => {
    const product = {
      id: 'prod-shared',
      spuCode: 'SPU-01',
      nameI18n: { en: 'Shared Item' },
      summaryI18n: {},
      descriptionI18n: {},
      brandName: 'Brand',
      coverImageKey: null,
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity

    const skus = [
      { id: 'sku-a', productId: 'prod-shared', skuCode: 'SKU-A', nameI18n: { en: 'Spec A' }, unit: 'PCS', moq: 10, referencePrice: null, currency: 'USD', specs: {}, images: [], status: PIM_SKU_STATUS.ACTIVE },
      { id: 'sku-b', productId: 'prod-shared', skuCode: 'SKU-B', nameI18n: { en: 'Spec B' }, unit: 'PCS', moq: 10, referencePrice: null, currency: 'USD', specs: {}, images: [], status: PIM_SKU_STATUS.ACTIVE },
    ] as unknown as PimSkuEntity[]

    const builder = new CmsCatalogSnapshotBuilder(
      {
        find: jest.fn(({ where }: { where: { siteId: string } }) =>
          Promise.resolve([
            {
              id: where.siteId === 'site-poeny' ? 'sp-poeny' : 'sp-safety',
              siteId: where.siteId,
              productId: 'prod-shared',
              isPublished: true,
              siteSlug: where.siteId === 'site-poeny' ? 'poeny-cup' : 'safety-gear',
              overrideTitleI18n: { en: where.siteId === 'site-poeny' ? 'Poeny Title' : 'Safety Title' },
              publicLocales: ['en'],
              sort: 0,
              updateTime: new Date('2026-12-24T00:00:00Z'),
            },
          ]),
        ),
      } as unknown as Repository<PimSiteProductEntity>,
      {
        find: jest.fn(({ where }: { where: { siteProductId: { _value?: string[] } } }) => {
          const ids = where.siteProductId?._value ?? []
          if (ids.includes('sp-poeny'))
            return Promise.resolve([{ siteProductId: 'sp-poeny', skuId: 'sku-a', sort: 0 }])
          return Promise.resolve([{ siteProductId: 'sp-safety', skuId: 'sku-b', sort: 0 }])
        }),
      } as unknown as Repository<PimSiteProductSkuEntity>,
      { find: jest.fn(() => Promise.resolve([product])) } as unknown as Repository<PimProductEntity>,
      { find: jest.fn(() => Promise.resolve(skus)) } as unknown as Repository<PimSkuEntity>,
      {
        find: jest.fn(() =>
          Promise.resolve([
            { id: 'img-pub', siteId: null, storageKey: 'public/ok.jpg', legacyPublicPath: '/api/media/file/ok.jpg', isPublic: true, altI18n: { en: 'OK' } },
            { id: 'img-priv', siteId: null, storageKey: 'private/secret.jpg', legacyPublicPath: null, isPublic: false, altI18n: { en: 'Secret' } },
          ]),
        ),
      } as unknown as Repository<PimMediaAssetEntity>,
      {
        find: jest.fn(() =>
          Promise.resolve([
            { entityId: 'prod-shared', assetId: 'img-pub', mediaRole: PIM_MEDIA_ROLE.GALLERY, sort: 0 },
            { entityId: 'prod-shared', assetId: 'img-priv', mediaRole: PIM_MEDIA_ROLE.GALLERY, sort: 1 },
          ]),
        ),
      } as unknown as Repository<PimEntityMediaEntity>,
      { find: jest.fn(() => Promise.resolve([])) } as unknown as Repository<PimSiteExternalLinkEntity>,
      { find: jest.fn(() => Promise.resolve([])) } as unknown as Repository<CmsSiteCategoryEntity>,
      { find: jest.fn(() => Promise.resolve([])) } as unknown as Repository<CmsSiteProductCategoryEntity>,
      { getPublicUrl: (k: string) => `https://cdn.example/${k}` } as unknown as StorageService,
    )

    const poenySnap = await builder.buildCatalogSnapshot({ id: 'site-poeny', locales: ['en'] } as CmsSiteEntity)
    const safetySnap = await builder.buildCatalogSnapshot({ id: 'site-safety', locales: ['en'] } as CmsSiteEntity)

    expect(poenySnap.payload.products[0].titleI18n.en).toBe('Poeny Title')
    expect(poenySnap.payload.products[0].skus.map(s => s.skuCode)).toEqual(['SKU-A'])
    expect(poenySnap.payload.products[0].gallery.map(g => g.url)).toEqual(['/api/media/file/ok.jpg'])

    expect(safetySnap.payload.products[0].titleI18n.en).toBe('Safety Title')
    expect(safetySnap.payload.products[0].skus.map(s => s.skuCode)).toEqual(['SKU-B'])
  })

  it('迁移包预检拦截重复 SKU 编码（禁止自动合并）与缺失哈希媒体', () => {
    const bundle: LegacyMigrationBundle = {
      schemaVersion: '2.0',
      exportedAt: '2026-12-24T00:00:00Z',
      legacyInstance: 'sentra-prod',
      sites: [{ legacyId: '1', slug: 'poenyhome', name: 'Poenyhome', host: 'poenyhome.com', enabled: true, publicLocales: ['en'], trustedDomains: [] }],
      categories: [],
      products: [
        { legacyId: 'p1', sourceKey: null, spuCode: 'P1', nameI18n: { en: 'P1' }, summaryI18n: {}, descriptionI18n: {}, model: null, manufacturerModel: null, productBrand: null, material: null, featuresI18n: [], applications: [], parameters: [], galleryMediaLegacyIds: [], documentMediaLegacyIds: [], published: true },
      ],
      skus: [
        { legacyId: 's1', productLegacyId: 'p1', code: 'DUP-01', enabled: true, parameters: {} },
        { legacyId: 's2', productLegacyId: 'p1', code: 'dup-01', enabled: true, parameters: {} },
      ],
      siteProducts: [],
      media: [
        { legacyId: 'm1', siteLegacyId: '1', filename: 'bad.jpg', legacyPublicPath: '/api/media/file/bad.jpg', mimeType: 'image/jpeg', fileSize: 10, sha256: '', altI18n: {}, isPublic: true },
      ],
      externalLinks: [],
      inquiries: [],
    }

    const report = precheckMigrationBundle(bundle)
    expect(report.passed).toBe(false)
    expect(report.errors.some(e => e.entityType === 'sku' && e.message.includes('禁止自动合并'))).toBe(true)
    expect(report.errors.some(e => e.entityType === 'media' && e.message.includes('SHA-256'))).toBe(true)
  })
})
