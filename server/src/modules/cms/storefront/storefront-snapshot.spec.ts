import { describe, expect, it, jest } from '@jest/globals'
import type { Request, Response } from 'express'
import type { Repository } from 'typeorm'

import { StorefrontPublicController } from './storefront-public.controller'
import { StorefrontPublicService } from './storefront-public.service'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { CMS_PAGE_TYPE, CMS_SITE_STATUS, CMS_URL_LOCALE_MODE } from '../cms.constants'
import type { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import type { CmsPageEntity } from '../entities/cms-page.entity'
import type { CmsPublishCatalogSnapshotEntity } from '../entities/cms-publish-catalog-snapshot.entity'
import type { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import type { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import type { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import type { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'
import type { CmsCatalogSnapshotBuilder } from '../publish/catalog-snapshot.builder'
import type { CmsPublishService } from '../publish/publish.service'
import type { CmsCollectionService } from '../template/collection.service'

describe('StorefrontPublicService P1-B 快照投影、Host 隔离与旧媒体兼容', () => {
  const siteA = {
    id: 'site-a',
    code: 'poenyhome',
    name: 'Poenyhome',
    locales: ['en', 'zh-CN'],
    defaultLocale: 'en',
    urlLocaleMode: CMS_URL_LOCALE_MODE.PREFIX,
    publishedReleaseId: 'rel-rollback-v3',
    status: CMS_SITE_STATUS.ACTIVE,
  } as unknown as CmsSiteEntity

  const releaseV3 = {
    id: 'rel-rollback-v3',
    siteId: 'site-a',
    versionNo: 3,
    snapshotPayload: {
      site: {
        id: 'site-a',
        code: 'poenyhome',
        name: 'Poenyhome',
        locales: ['en', 'zh-CN'],
        defaultLocale: 'en',
        urlLocaleMode: CMS_URL_LOCALE_MODE.PREFIX,
        themeConfig: {},
        contactConfig: {},
        navigationI18n: {},
        seoDefaultsI18n: {},
        defaultCollectionId: null,
      },
      primaryHost: 'poenyhome.com',
      aliasHosts: [],
      pages: [
        {
          id: 'page-home',
          slug: '/',
          pageType: CMS_PAGE_TYPE.HOME,
          titleI18n: { en: 'Home', 'zh-CN': '首页' },
          seoI18n: {},
          sort: 0,
          blocks: [],
          updatedAt: '2026-12-24T00:00:00.000Z',
        },
      ],
      generatedAt: '2026-12-24T00:00:00.000Z',
    },
  } as unknown as CmsPublishReleaseEntity

  const catalogSnapshots = new Map<string, Partial<CmsPublishCatalogSnapshotEntity>>([
    [
      'rel-rollback-v3',
      {
        releaseId: 'rel-rollback-v3',
        siteId: 'site-a',
        sourceCatalogReleaseId: 'rel-v1',
        catalogPayload: null,
      },
    ],
    [
      'rel-v1',
      {
        releaseId: 'rel-v1',
        siteId: 'site-a',
        sourceCatalogReleaseId: null,
        catalogPayload: {
          categories: [
            {
              id: 'cat-1',
              parentId: null,
              slug: 'tumblers',
              nameI18n: { en: 'Tumblers' },
              descriptionI18n: {},
              imageUrl: null,
              seoI18n: {},
              buyingGuideI18n: {},
              comparisonParametersI18n: {},
              sort: 0,
            },
          ],
          products: [
            {
              siteProductId: 'sp-1',
              productId: 'prod-1',
              spuCode: 'CUP-01',
              siteSlug: 'insulated-tumbler-01',
              brandName: 'Poenyhome',
              model: 'P-01',
              manufacturerModel: null,
              material: '304 Stainless',
              featuresI18n: [],
              applications: [],
              parameters: [],
              coverImageUrl: '/api/media/file/cup01.jpg',
              gallery: [],
              documents: [],
              titleI18n: { en: 'Frozen Tumbler v1' },
              summaryI18n: { en: 'Frozen summary' },
              descriptionI18n: {},
              seoI18n: null,
              publicLocales: ['en'],
              faqI18n: [],
              homePromoted: true,
              whatsappOverride: null,
              whatsappOverrideRegion: null,
              categoryIds: ['cat-1'],
              skus: [
                {
                  id: 'sku-wl-1',
                  skuCode: 'CUP-01-BLK',
                  versionNo: 1,
                  nameI18n: { en: 'Black' },
                  unit: 'PCS',
                  moq: 100,
                  referencePrice: '5.00',
                  currency: 'USD',
                  specs: {},
                  images: [],
                  sort: 0,
                },
              ],
              externalLinks: [],
              sort: 0,
              updatedAt: '2026-12-24T00:00:00.000Z',
            },
          ],
          generatedAt: '2026-12-24T00:00:00.000Z',
        },
      },
    ],
  ])

  function buildService() {
    const domains: Partial<CmsSiteDomainEntity>[] = [
      { siteId: 'site-a', host: 'poenyhome.com', isPrimary: true },
      { siteId: 'site-b', host: 'safetybackpack.com', isPrimary: true },
    ]
    const mediaAssets: Partial<PimMediaAssetEntity>[] = [
      {
        id: 'm-pub',
        siteId: 'site-a',
        storageKey: 'public/site-a/cup01.jpg',
        legacyPublicPath: '/api/media/file/cup01.jpg',
        mimeType: 'image/jpeg',
        sha256: 'abc123',
        isPublic: true,
      },
      {
        id: 'm-priv',
        siteId: 'site-a',
        storageKey: 'private/site-a/cost.pdf',
        legacyPublicPath: '/api/media/file/cost.pdf',
        mimeType: 'application/pdf',
        sha256: 'def456',
        isPublic: false,
      },
      {
        id: 'm-other',
        siteId: 'site-b',
        storageKey: 'public/site-b/fire.jpg',
        legacyPublicPath: '/api/media/file/fire.jpg',
        mimeType: 'image/jpeg',
        sha256: 'ghi789',
        isPublic: true,
      },
    ]

    const siteProductFindMock = jest.fn()

    const service = new StorefrontPublicService(
      {
        findOne: jest.fn(({ where }: { where: { id?: string } }) =>
          Promise.resolve(where.id === 'site-a' ? siteA : null),
        ),
      } as unknown as Repository<CmsSiteEntity>,
      {
        findOne: jest.fn(({ where }: { where: { host?: string, siteId?: string, isPrimary?: boolean } }) => {
          if (where.host)
            return Promise.resolve(domains.find(d => d.host === where.host) ?? null)
          return Promise.resolve(domains.find(d => d.siteId === where.siteId && d.isPrimary) ?? null)
        }),
      } as unknown as Repository<CmsSiteDomainEntity>,
      {} as Repository<CmsPageEntity>,
      {} as Repository<CmsPageBlockEntity>,
      {
        findOne: jest.fn(() => Promise.resolve(releaseV3)),
      } as unknown as Repository<CmsPublishReleaseEntity>,
      { find: siteProductFindMock } as unknown as Repository<PimSiteProductEntity>,
      {} as Repository<PimProductEntity>,
      {} as Repository<PimSkuEntity>,
      {} as CmsPublishService,
      {} as CmsCollectionService,
      {
        getPublicUrl: (key: string) => `https://cdn.example/${key}`,
        getObject: jest.fn(() => Promise.resolve(Buffer.from('img-bytes'))),
      } as unknown as StorageService,
      {
        findOne: jest.fn(({ where }: { where: { releaseId: string } }) =>
          Promise.resolve(catalogSnapshots.get(where.releaseId) ?? null),
        ),
      } as unknown as Repository<CmsPublishCatalogSnapshotEntity>,
      {} as Repository<CmsSiteCategoryEntity>,
      {
        findOne: jest.fn(({ where }: { where: { legacyPublicPath?: string } }) =>
          Promise.resolve(mediaAssets.find(a => a.legacyPublicPath === where.legacyPublicPath) ?? null),
        ),
      } as unknown as Repository<PimMediaAssetEntity>,
    )

    return { service, siteProductFindMock }
  }

  it('非预览态沿回滚引用读取历史目录快照，不触碰 PIM 活表', async () => {
    const { service, siteProductFindMock } = buildService()
    const res = await service.getProducts({ siteId: 'site-a', pageNo: 1, pageSize: 10 })

    expect(siteProductFindMock).not.toHaveBeenCalled()
    expect(res.total).toBe(1)
    expect(res.list[0].titleI18n.en).toBe('Frozen Tumbler v1')
    expect(res.list[0].skus.map(s => s.skuCode)).toEqual(['CUP-01-BLK'])

    const detail = await service.getProductBySlug('insulated-tumbler-01', {
      siteId: 'site-a',
      locale: 'en',
    })
    expect(detail.canonical).toBe('https://poenyhome.com/en/products/insulated-tumbler-01')
  })

  it('prefix 模式 Sitemap 输出 /{locale}/...、分类路径并遵守单品 publicLocales', async () => {
    const { service } = buildService()
    const { found, xml } = await service.buildSitemapXml('poenyhome.com')

    expect(found).toBe(true)
    expect(xml).toContain('<loc>https://poenyhome.com/en</loc>')
    expect(xml).toContain('<loc>https://poenyhome.com/zh-CN</loc>')
    expect(xml).toContain('<loc>https://poenyhome.com/en/categories/tumblers</loc>')
    expect(xml).toContain('<loc>https://poenyhome.com/en/products/insulated-tumbler-01</loc>')
    // 该单品仅公开 en，不应生成 zh-CN 详情 URL
    expect(xml).not.toContain('<loc>https://poenyhome.com/zh-CN/products/insulated-tumbler-01</loc>')
  })

  it('受控 Host 与传入 siteId 不匹配时拒绝（403）', async () => {
    const { service } = buildService()
    await expect(service.assertHostMatchesSite('safetybackpack.com', 'site-a'))
      .rejects.toThrow(CmsErrorCode.STOREFRONT_HOST_MISMATCH.message)
  })

  it('旧媒体路径仅放行本站公开素材，拦截私有素材、他站素材与路径穿越', async () => {
    const { service } = buildService()

    const ok = await service.resolveLegacyPublicMedia('poenyhome.com', 'cup01.jpg')
    expect(ok?.mimeType).toBe('image/jpeg')
    expect(ok?.etag).toBe('abc123')

    expect(await service.resolveLegacyPublicMedia('poenyhome.com', 'cost.pdf')).toBeNull()
    expect(await service.resolveLegacyPublicMedia('poenyhome.com', 'fire.jpg')).toBeNull()
    expect(await service.resolveLegacyPublicMedia('poenyhome.com', '../secret')).toBeNull()
  })

  it('预览态复用 CmsCatalogSnapshotBuilder 输出同构分类与商品投影，且公开素材支持 If-None-Match 零 S3 读取 304 与安全沙箱头', async () => {
    const siteUuid = '11111111-1111-4111-8111-111111111111'
    const assetUuid = '33333333-3333-4333-8333-333333333333'
    const getObjectMock = jest.fn(() => Promise.resolve(Buffer.from('<svg></svg>')))
    const buildCatalogMock = jest.fn(() =>
      Promise.resolve({
        payload: catalogSnapshots.get('rel-v1')!.catalogPayload!,
        productCount: 1,
        skuCount: 1,
        contentHash: 'h1',
      }),
    )

    const previewSite = {
      ...siteA,
      id: siteUuid,
      status: CMS_SITE_STATUS.DRAFT,
    } as unknown as CmsSiteEntity

    const svc = new StorefrontPublicService(
      {
        findOne: jest.fn(({ where }: { where: { id?: string } }) =>
          Promise.resolve(where.id === siteUuid ? previewSite : null),
        ),
      } as unknown as Repository<CmsSiteEntity>,
      {
        findOne: jest.fn(() =>
          Promise.resolve({ siteId: siteUuid, host: 'poenyhome.com', isPrimary: true }),
        ),
      } as unknown as Repository<CmsSiteDomainEntity>,
      {} as Repository<CmsPageEntity>,
      {} as Repository<CmsPageBlockEntity>,
      {} as Repository<CmsPublishReleaseEntity>,
      {} as Repository<PimSiteProductEntity>,
      {} as Repository<PimProductEntity>,
      {} as Repository<PimSkuEntity>,
      { validatePreviewToken: jest.fn(() => Promise.resolve(true)) } as unknown as CmsPublishService,
      {} as CmsCollectionService,
      {
        getPublicUrl: (k: string) => `https://cdn.example/${k}`,
        getObject: getObjectMock,
      } as unknown as StorageService,
      undefined,
      undefined,
      {
        findOne: jest.fn(({ where }: { where: { id?: string } }) => {
          if (where.id === assetUuid) {
            return Promise.resolve({
              id: assetUuid,
              siteId: siteUuid,
              storageKey: 'public/site-a/legacy.svg',
              mimeType: 'image/svg+xml',
              sha256: 'sha256-svg-1',
              isPublic: true,
            })
          }
          return Promise.resolve(null)
        }),
      } as unknown as Repository<PimMediaAssetEntity>,
      { buildCatalogSnapshot: buildCatalogMock } as unknown as CmsCatalogSnapshotBuilder,
    )

    await expect(svc.getCategories('not-a-uuid')).rejects.toThrow()

    const previewCats = await svc.getCategories(siteUuid, 'tok-preview')
    expect(previewCats).toHaveLength(1)
    expect(previewCats[0].slug).toBe('tumblers')

    const previewProds = await svc.getProducts({
      siteId: siteUuid,
      pageNo: 1,
      pageSize: 10,
      keyword: 'tumbler',
      previewToken: 'tok-preview',
    })
    expect(previewProds.total).toBe(1)
    expect(previewProds.list[0].categoryIds).toEqual(['cat-1'])

    // If-None-Match 命中时零 S3 getObject 读取
    const notMod = await svc.resolvePublicMediaAssetById(
      'poenyhome.com',
      assetUuid,
      '"sha256-svg-1"',
    )
    expect(notMod).toEqual({
      notModified: true,
      mimeType: 'image/svg+xml',
      etag: 'sha256-svg-1',
    })
    expect(getObjectMock).not.toHaveBeenCalled()

    // 控制器安全头与历史遗留 SVG 强制下载头验证
    const controller = new StorefrontPublicController(svc)
    const headers = new Map<string, string>([
      ['Pragma', 'no-cache'],
      ['Expires', '0'],
    ])
    let statusCode = 200
    const mockRes = {
      status: (code: number) => {
        statusCode = code
        return mockRes
      },
      setHeader: (k: string, v: string) => {
        headers.set(k, v)
      },
      removeHeader: (k: string) => {
        headers.delete(k)
      },
    } as unknown as Response

    await controller.getPublicAsset(
      assetUuid,
      { headers: { host: 'poenyhome.com' } } as unknown as Request,
      mockRes,
    )
    expect(statusCode).toBe(200)
    expect(headers.has('Pragma')).toBe(false)
    expect(headers.has('Expires')).toBe(false)
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(headers.get('Content-Security-Policy')).toContain('sandbox;')
    expect(headers.get('Vary')).toBe('Host')
    expect(headers.get('Content-Disposition')).toBe('attachment')
  })
})
