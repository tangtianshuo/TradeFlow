import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ValidationPipe } from '@nestjs/common'
import type { Repository } from 'typeorm'

import { StorefrontProductsQueryDto } from './dto/storefront.dto'
import { StorefrontPublicService } from './storefront-public.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import { CMS_PAGE_TYPE, CMS_SITE_STATUS } from '../cms.constants'
import { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import type { CmsPublishService } from '../publish/publish.service'

describe('StorefrontPublicService', () => {
  let service: StorefrontPublicService
  let siteMap: Map<string, CmsSiteEntity>
  let domainList: CmsSiteDomainEntity[]
  let releaseMap: Map<string, CmsPublishReleaseEntity>
  let pageList: CmsPageEntity[]
  let blockList: CmsPageBlockEntity[]
  let siteProductList: PimSiteProductEntity[]
  let productList: PimProductEntity[]
  let skuList: PimSkuEntity[]
  let validatePreviewTokenMock: jest.Mock<(siteId: string, token: string) => Promise<boolean>>

  beforeEach(() => {
    siteMap = new Map()
    releaseMap = new Map()

    const activeSite = {
      id: 'site-active',
      code: 'active-brand',
      name: 'Active Brand',
      locales: ['en', 'zh-CN'],
      defaultLocale: 'en',
      themeConfig: { primaryColor: '#111' },
      contactConfig: { email: 'hi@brand.com' },
      navigationI18n: { en: [{ label: 'Home', href: '/' }] },
      seoDefaultsI18n: {},
      publishedReleaseId: 'rel-1',
      status: CMS_SITE_STATUS.ACTIVE,
    } as unknown as CmsSiteEntity

    const draftSite = {
      id: 'site-draft',
      code: 'draft-brand',
      name: 'Draft Brand',
      locales: ['en'],
      defaultLocale: 'en',
      themeConfig: {},
      contactConfig: {},
      navigationI18n: {},
      seoDefaultsI18n: {},
      publishedReleaseId: null,
      status: CMS_SITE_STATUS.DRAFT,
    } as unknown as CmsSiteEntity

    const disabledSite = {
      id: 'site-disabled',
      code: 'disabled-brand',
      name: 'Disabled Brand',
      locales: ['en'],
      defaultLocale: 'en',
      publishedReleaseId: 'rel-disabled',
      status: CMS_SITE_STATUS.DISABLED,
    } as unknown as CmsSiteEntity

    siteMap.set(activeSite.id, activeSite)
    siteMap.set(draftSite.id, draftSite)
    siteMap.set(disabledSite.id, disabledSite)

    domainList = [
      { id: 'd1', siteId: 'site-active', host: 'www.active.com', isPrimary: true } as CmsSiteDomainEntity,
      { id: 'd2', siteId: 'site-active', host: 'alias.active.com', isPrimary: false } as CmsSiteDomainEntity,
      { id: 'd3', siteId: 'site-draft', host: 'draft.active.com', isPrimary: true } as CmsSiteDomainEntity,
      { id: 'd4', siteId: 'site-disabled', host: 'off.active.com', isPrimary: true } as CmsSiteDomainEntity,
    ]

    releaseMap.set('rel-1', {
      id: 'rel-1',
      siteId: 'site-active',
      versionNo: 3,
      snapshotPayload: {
        site: {
          id: 'site-active',
          code: 'active-brand',
          name: 'Active Brand',
          locales: ['en', 'zh-CN'],
          defaultLocale: 'en',
          themeConfig: { primaryColor: '#111' },
          contactConfig: { email: 'hi@brand.com' },
          navigationI18n: { en: [{ label: 'Home', href: '/' }] },
          seoDefaultsI18n: {},
          defaultCollectionId: null,
        },
        primaryHost: 'www.active.com',
        aliasHosts: ['alias.active.com'],
        pages: [
          {
            id: 'p1',
            slug: '/',
            pageType: CMS_PAGE_TYPE.HOME,
            titleI18n: { en: 'Published Home', 'zh-CN': '已发布首页' },
            seoI18n: {},
            sort: 0,
            blocks: [],
            updatedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
        generatedAt: '2026-12-11T00:00:00.000Z',
      },
    } as unknown as CmsPublishReleaseEntity)

    pageList = [
      {
        id: 'p-draft',
        siteId: 'site-draft',
        slug: '/',
        pageType: CMS_PAGE_TYPE.HOME,
        titleI18n: { en: 'Draft Preview Home' },
        seoI18n: {},
        isEnabled: true,
        sort: 0,
      } as unknown as CmsPageEntity,
    ]
    blockList = [
      {
        id: 'b-draft',
        siteId: 'site-draft',
        pageId: 'p-draft',
        blockKey: 'hero-1',
        blockType: 'HERO',
        config: {},
        contentI18n: { en: { headline: 'Draft Content' } },
        sort: 0,
        isVisible: true,
      } as unknown as CmsPageBlockEntity,
    ]

    siteProductList = [
      {
        id: 'sp-valid',
        siteId: 'site-active',
        productId: 'prod-valid',
        isPublished: true,
        siteSlug: 'led-panel-30w',
        overrideTitleI18n: { en: 'LED Panel 30W' },
        updateTime: new Date('2026-12-11T00:00:00.000Z'),
      } as unknown as PimSiteProductEntity,
      {
        id: 'sp-all-sku-disabled',
        siteId: 'site-active',
        productId: 'prod-disabled-sku',
        isPublished: true,
        siteSlug: 'old-bulb',
        updateTime: new Date('2026-12-11T00:00:00.000Z'),
      } as unknown as PimSiteProductEntity,
    ]

    productList = [
      {
        id: 'prod-valid',
        spuCode: 'SPU-LED-30W',
        nameI18n: { en: 'LED Panel' },
        summaryI18n: {},
        descriptionI18n: {},
        status: PIM_PRODUCT_STATUS.ACTIVE,
      } as unknown as PimProductEntity,
      {
        id: 'prod-disabled-sku',
        spuCode: 'SPU-OLD',
        nameI18n: { en: 'Old Bulb' },
        summaryI18n: {},
        descriptionI18n: {},
        status: PIM_PRODUCT_STATUS.ACTIVE,
      } as unknown as PimProductEntity,
    ]

    skuList = [
      {
        id: 'sku-active',
        productId: 'prod-valid',
        skuCode: 'SKU-30W',
        nameI18n: { en: '30W Warm' },
        unit: 'PCS',
        moq: 100,
        referencePrice: '12.5000',
        currency: 'USD',
        specs: {},
        images: [],
        status: PIM_SKU_STATUS.ACTIVE,
      } as unknown as PimSkuEntity,
      {
        id: 'sku-disabled',
        productId: 'prod-disabled-sku',
        skuCode: 'SKU-OLD',
        nameI18n: { en: 'Old' },
        unit: 'PCS',
        moq: 10,
        referencePrice: null,
        currency: 'USD',
        specs: {},
        images: [],
        status: PIM_SKU_STATUS.DISABLED,
      } as unknown as PimSkuEntity,
    ]

    validatePreviewTokenMock = jest.fn(() => Promise.resolve(false))

    const siteRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(siteMap.get(where.id) ?? null),
      ),
    } as unknown as Repository<CmsSiteEntity>

    const domainRepo = {
      findOne: jest.fn(({ where }: { where: { host?: string, siteId?: string, isPrimary?: boolean } }) => {
        if (where.host)
          return Promise.resolve(domainList.find(d => d.host === where.host) ?? null)
        if (where.siteId && where.isPrimary !== undefined)
          return Promise.resolve(domainList.find(d => d.siteId === where.siteId && d.isPrimary === where.isPrimary) ?? null)
        return Promise.resolve(null)
      }),
    } as unknown as Repository<CmsSiteDomainEntity>

    const pageRepo = {
      findOne: jest.fn(({ where }: { where: { siteId: string, slug: string } }) =>
        Promise.resolve(pageList.find(p => p.siteId === where.siteId && p.slug === where.slug) ?? null),
      ),
    } as unknown as Repository<CmsPageEntity>

    const blockRepo = {
      find: jest.fn(({ where }: { where: { pageId: string } }) =>
        Promise.resolve(blockList.filter(b => b.pageId === where.pageId)),
      ),
    } as unknown as Repository<CmsPageBlockEntity>

    const releaseRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(releaseMap.get(where.id) ?? null),
      ),
    } as unknown as Repository<CmsPublishReleaseEntity>

    const siteProductRepo = {
      find: jest.fn(({ where }: { where: { siteId: string } }) =>
        Promise.resolve(siteProductList.filter(sp => sp.siteId === where.siteId)),
      ),
    } as unknown as Repository<PimSiteProductEntity>

    const productRepo = {
      find: jest.fn(() => Promise.resolve(productList)),
    } as unknown as Repository<PimProductEntity>

    const skuRepo = {
      find: jest.fn(() => Promise.resolve(skuList)),
    } as unknown as Repository<PimSkuEntity>

    const publishService = {
      validatePreviewToken: validatePreviewTokenMock,
    } as unknown as CmsPublishService

    service = new StorefrontPublicService(
      siteRepo,
      domainRepo,
      pageRepo,
      blockRepo,
      releaseRepo,
      siteProductRepo,
      productRepo,
      skuRepo,
      publishService,
      { getExists: () => Promise.resolve({ status: 1 }), resolveProductIds: () => Promise.resolve(['prod-disabled-sku']) } as never,
      { getPublicUrl: (key: string) => '/files/' + key } as never,
    )
  })

  it('命中别名域名时应返回 REDIRECT 并保留路径与追踪查询参数', async () => {
    const res = await service.resolve('ALIAS.ACTIVE.COM', {
      path: '/products/led-panel-30w',
      queryParams: { utm_source: 'google', gclid: 'abc123' },
    })

    expect(res.status).toBe('REDIRECT')
    expect(res.action).toBe('REDIRECT')
    expect(res.primaryHost).toBe('www.active.com')
    expect(res.redirectToPrimaryUrl).toBe(
      'https://www.active.com/products/led-panel-30w?utm_source=google&gclid=abc123',
    )
  })

  it('未知域名、停用站点或无令牌草稿站点应返回 NOT_FOUND', async () => {
    expect((await service.resolve('unknown.example.com')).status).toBe('NOT_FOUND')
    expect((await service.resolve('off.active.com')).status).toBe('NOT_FOUND')
    expect((await service.resolve('draft.active.com')).status).toBe('NOT_FOUND')
  })

  it('有效预览令牌应绕过发布快照返回草稿内容且强制 isPreview=true 与 noindex=true', async () => {
    validatePreviewTokenMock.mockResolvedValue(true)

    const resolved = await service.resolve('draft.active.com', { previewToken: 'valid-token' })
    expect(resolved.status).toBe('OK')
    expect(resolved.isPreview).toBe(true)
    expect(resolved.noindex).toBe(true)
    expect(resolved.releaseVersion).toBeNull()

    const page = await service.getPage({
      siteId: 'site-draft',
      slug: '/',
      previewToken: 'valid-token',
    })
    expect(page.isPreview).toBe(true)
    expect(page.noindex).toBe(true)
    expect(page.title).toBe('Draft Preview Home')
    expect(page.blocks).toHaveLength(1)
  })

  it('商品区块使用 pageNo，可选集合与上架商品取交集', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true })
    const query = { siteId: '95aa3f81-944a-4df6-bfde-c678bc9c1663', collectionId: 'a85abf3d-e3d5-4d55-b378-f191c0174a80', pageNo: '1', pageSize: '8' }
    const dto = await pipe.transform(query, { type: 'query', metatype: StorefrontProductsQueryDto }) as StorefrontProductsQueryDto
    expect(dto.pageNo).toBe(1)
    expect(await service.getProducts({ ...dto, siteId: 'site-active' })).toEqual({ total: 0, list: [] })
  })

  it('公开产品接口仅返回在售规格，保留站点与主产品身份和公开图片地址', async () => {
    skuList.push(Object.assign(new PimSkuEntity(), { ...skuList[0], id: 'draft', status: PIM_SKU_STATUS.DRAFT }))
    productList[0].coverImageKey = 'public/test.jpg'
    skuList[0].images = ['public/sku.jpg', 'private/hidden.jpg']
    const res = await service.getProducts({
      siteId: 'site-active',
      pageNo: 1,
      pageSize: 10,
    })

    expect(res.total).toBe(1)
    expect(res.list[0]).toMatchObject({ id: 'sp-valid', productId: 'prod-valid', titleI18n: { en: 'LED Panel 30W' }, coverImageUrl: '/files/public/test.jpg' })
    expect(res.list[0].skus[0].images).toEqual(['/files/public/sku.jpg'])
    expect(res.list[0].siteSlug).toBe('led-panel-30w')
    expect(res.list[0].skus).toHaveLength(1)
    expect(res.list[0].skus[0].skuCode).toBe('SKU-30W')
  })

  it('sitemap.xml 与 robots.txt 应按站点发布与预览状态输出规范内容', async () => {
    const sitemapActive = await service.buildSitemapXml('www.active.com')
    expect(sitemapActive.found).toBe(true)
    expect(sitemapActive.xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(sitemapActive.xml).toContain('<loc>https://www.active.com/</loc>')
    expect(sitemapActive.xml).toContain('<loc>https://www.active.com/products/led-panel-30w</loc>')
    expect(sitemapActive.xml).toContain('hreflang="zh-CN"')

    const sitemapDraft = await service.buildSitemapXml('draft.active.com')
    expect(sitemapDraft.found).toBe(false)

    const robotsActive = await service.buildRobotsTxt('www.active.com')
    expect(robotsActive).toContain('Allow: /')
    expect(robotsActive).toContain('Sitemap: https://www.active.com/sitemap.xml')

    const robotsPreview = await service.buildRobotsTxt('www.active.com', 'any-preview-token')
    expect(robotsPreview).toBe('User-agent: *\nDisallow: /\n')

    const robotsDisabled = await service.buildRobotsTxt('off.active.com')
    expect(robotsDisabled).toBe('User-agent: *\nDisallow: /\n')
  })
})
