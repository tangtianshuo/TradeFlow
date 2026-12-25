import { describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import type { PimEntityMediaEntity } from '../../pim/entities/pim-entity-media.entity'
import type { PimMediaAssetEntity } from '../../pim/entities/pim-media-asset.entity'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSiteExternalLinkEntity } from '../../pim/entities/pim-site-external-link.entity'
import type { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { CMS_PAGE_TYPE } from '../cms.constants'
import type { LegacyMigrationBundle } from './bundle-schema'
import { CmsLegacyMigrationImportService } from './legacy-migration-import.service'
import type { CmsLegacyMigrationMapEntity } from '../entities/cms-legacy-migration-map.entity'
import type { CmsPageEntity } from '../entities/cms-page.entity'
import type { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import type { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import type { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import type { CmsSiteEntity } from '../entities/cms-site.entity'

describe('CmsLegacyMigrationImportService (P2 隔离迁移预演、计数哈希对账与幂等零新增)', () => {
  function buildMemoryRepo<T extends { id?: string }>() {
    let seq = 1
    const store: T[] = []
    return {
      store,
      repo: {
        create: jest.fn((data: Partial<T>) => ({ ...data }) as T),
        save: jest.fn((input: T | T[]) => {
          const items = Array.isArray(input) ? input : [input]
          for (const item of items) {
            item.id ??= `uuid-${seq++}`
            store.push(item)
          }
          return Promise.resolve(input)
        }),
        update: jest.fn((id: string, patch: Partial<T>) => {
          const target = store.find(x => x.id === id)
          if (target)
            Object.assign(target, patch)
          return Promise.resolve({ affected: target ? 1 : 0 })
        }),
        findOne: jest.fn(({ where }: { where: Record<string, unknown> }) => {
          const found = store.find(row =>
            Object.entries(where).every(([k, v]) => (row as Record<string, unknown>)[k] === v),
          )
          return Promise.resolve(found ?? null)
        }),
      } as unknown as Repository<T>,
    }
  }

  function createPilotBundle(): LegacyMigrationBundle {
    return {
      schemaVersion: '2.0',
      exportedAt: '2026-12-24T12:00:00.000Z',
      legacyInstance: 'sentra-payload-prod',
      sites: [
        {
          legacyId: '1',
          slug: 'poenyhome',
          name: 'Poenyhome',
          host: 'poenyhome.com',
          enabled: true,
          publicLocales: ['en'],
          businessEmail: 'sales@poenyhome.com',
          autoReceipt: true,
          trustedDomains: ['tiktok.com', 'alibaba.com'],
        },
      ],
      siteContents: [
        {
          legacyId: '10',
          siteLegacyId: '1',
          headlineI18n: { en: 'Insulated Drinkware' },
          introI18n: { en: 'OEM/ODM Drinkware Factory' },
          homeSeoTitleI18n: { en: 'Poenyhome' },
          homeSeoDescriptionI18n: { en: 'Tumblers & Bottles' },
          shopEnabled: true,
          shopLabel: 'Click to Shop',
          shopUrl: 'https://shop.tiktok.com/poenyhome',
          oemLabel: 'CLICK FOR OEM OR ODM',
          oemDetails: 'MOQ 500 pcs',
          aboutI18n: { en: 'About Poenyhome' },
          contactI18n: { en: 'Contact us' },
          privacyI18n: { en: 'Privacy policy' },
          termsI18n: { en: 'Terms' },
        },
      ],
      media: [
        {
          legacyId: 'm1',
          siteLegacyId: '1',
          filename: 'tumbler-01.jpg',
          legacyPublicPath: '/api/media/file/tumbler-01.jpg',
          mimeType: 'image/jpeg',
          fileSize: 20480,
          sha256: 'a'.repeat(64),
          altI18n: { en: 'Insulated Tumbler 40oz' },
          isPublic: true,
        },
      ],
      categories: [
        {
          legacyId: 'c1',
          siteLegacyId: '1',
          parentLegacyId: null,
          slug: 'drinkware',
          nameI18n: { en: 'Drinkware' },
          descriptionI18n: { en: 'All drinkware' },
          sortOrder: 0,
          enabled: true,
        },
        {
          legacyId: 'c2',
          siteLegacyId: '1',
          parentLegacyId: 'c1',
          slug: 'tumblers',
          nameI18n: { en: 'Tumblers' },
          descriptionI18n: { en: 'Insulated tumblers' },
          imageMediaLegacyId: 'm1',
          buyingGuideI18n: { en: 'Choose 304 stainless steel' },
          comparisonParametersI18n: { en: 'Capacity\nMaterial' },
          sortOrder: 1,
          enabled: true,
        },
      ],
      products: [
        {
          legacyId: 'p1',
          sourceKey: 'POE-TUMBLER-40',
          spuCode: 'POE-TUMBLER-40',
          nameI18n: { en: '40oz Insulated Tumbler' },
          summaryI18n: { en: 'Double wall vacuum' },
          descriptionI18n: { en: 'Full description' },
          model: 'PT-40',
          manufacturerModel: 'M-PT-40',
          productBrand: 'Poenyhome',
          material: '304 Stainless Steel',
          featuresI18n: [{ en: 'Keeps cold 24h' }],
          applications: ['Retail'],
          parameters: [{ name: { en: 'Capacity' }, value: { en: '40oz' } }],
          galleryMediaLegacyIds: ['m1'],
          documentMediaLegacyIds: [],
          published: true,
        },
      ],
      skus: [
        { legacyId: 's1', productLegacyId: 'p1', code: 'PT-40-BLK', enabled: true, parameters: { color: 'Black' } },
        { legacyId: 's2', productLegacyId: 'p1', code: 'PT-40-WHT', enabled: true, parameters: { color: 'White' } },
      ],
      siteProducts: [
        {
          legacyId: 'sp1',
          siteLegacyId: '1',
          productLegacyId: 'p1',
          slug: '40oz-insulated-tumbler',
          titleI18n: { en: '40oz Insulated Tumbler' },
          summaryI18n: { en: 'Double wall vacuum' },
          descriptionI18n: { en: 'Full description' },
          categoryLegacyIds: ['c2'],
          enabledSkuLegacyIds: ['s1', 's2'],
          publicLocales: ['en'],
          faqI18n: [{ question: { en: 'MOQ?' }, answer: { en: '500 pcs' } }],
          homePromoted: true,
          sortOrder: 0,
          published: true,
        },
      ],
      externalLinks: [
        {
          legacyId: 'ext1',
          siteLegacyId: '1',
          productLegacyId: 'p1',
          skuLegacyId: 's1',
          platform: 'alibaba',
          kind: 'product',
          url: 'https://www.alibaba.com/product-detail/tumbler-40.html',
          enabled: true,
        },
      ],
      editorialPages: [
        {
          legacyId: 'ed-oem',
          siteLegacyId: '1',
          slug: '/oem-odm',
          pageType: CMS_PAGE_TYPE.LANDING,
          titleI18n: { en: 'OEM / ODM Drinkware' },
          seoI18n: {},
          bodyI18n: { en: 'Custom bottle manufacturing' },
          sortOrder: 10,
        },
      ],
      inquiries: [],
    }
  }

  function createService() {
    const sites = buildMemoryRepo<CmsSiteEntity>()
    const domains = buildMemoryRepo<CmsSiteDomainEntity>()
    const categories = buildMemoryRepo<CmsSiteCategoryEntity>()
    const productCategories = buildMemoryRepo<CmsSiteProductCategoryEntity>()
    const pages = buildMemoryRepo<CmsPageEntity>()
    const maps = buildMemoryRepo<CmsLegacyMigrationMapEntity>()
    const products = buildMemoryRepo<PimProductEntity>()
    const skus = buildMemoryRepo<PimSkuEntity>()
    const siteProducts = buildMemoryRepo<PimSiteProductEntity>()
    const siteProductSkus = buildMemoryRepo<PimSiteProductSkuEntity>()
    const mediaAssets = buildMemoryRepo<PimMediaAssetEntity>()
    const entityMedia = buildMemoryRepo<PimEntityMediaEntity>()
    const externalLinks = buildMemoryRepo<PimSiteExternalLinkEntity>()

    const service = new CmsLegacyMigrationImportService(
      sites.repo,
      domains.repo,
      categories.repo,
      productCategories.repo,
      pages.repo,
      maps.repo,
      products.repo,
      skus.repo,
      siteProducts.repo,
      siteProductSkus.repo,
      mediaAssets.repo,
      entityMedia.repo,
      externalLinks.repo,
    )

    return {
      service,
      stores: { sites, domains, categories, productCategories, pages, maps, products, skus, siteProducts, siteProductSkus, mediaAssets, entityMedia, externalLinks },
    }
  }

  it('dry-run 预检通过且写入 0 条；首次 apply 完整对账；重复 apply 新增 0 条', async () => {
    const { service, stores } = createService()
    const bundle = createPilotBundle()

    // 1. dry-run
    const dryReport = await service.importBundle(bundle, { importBatchId: 'p2-dry', dryRun: true })
    expect(dryReport.passed).toBe(true)
    expect(dryReport.totalCreated).toBe(0)
    expect(stores.sites.store).toHaveLength(0)

    // 2. first apply
    const first = await service.importBundle(bundle, { importBatchId: 'p2-run-1', dryRun: false })
    expect(first.passed).toBe(true)
    expect(first.totalConflicts).toBe(0)
    expect(first.mediaSha256Verified).toBe(1)
    expect(first.entities.sites.created).toBe(1)
    expect(first.entities.categories.created).toBe(2)
    expect(first.entities.products.created).toBe(1)
    expect(first.entities.skus.created).toBe(2)
    expect(first.entities.siteProducts.created).toBe(1)
    expect(first.entities.externalLinks.created).toBe(1)
    expect(first.entities.editorialPages.created).toBe(1)
    expect(stores.siteProductSkus.store).toHaveLength(2)
    expect(stores.productCategories.store).toHaveLength(1)
    // 子分类 parentId 已正确挂接到父分类 UUID
    const childCat = stores.categories.store.find(c => c.slug === 'tumblers')!
    const parentCat = stores.categories.store.find(c => c.slug === 'drinkware')!
    expect(childCat.parentId).toBe(parentCat.id)

    // 3. second apply (idempotent re-run -> ZERO new business records!)
    const second = await service.importBundle(bundle, { importBatchId: 'p2-run-2', dryRun: false })
    expect(second.passed).toBe(true)
    expect(second.totalCreated).toBe(0)
    expect(second.totalConflicts).toBe(0)
    expect(second.totalSkipped).toBe(first.totalCreated)
  })

  it('二次导入源记录被篡改时记录冲突而不盲目覆盖或重复创建', async () => {
    const { service } = createService()
    const bundle = createPilotBundle()

    await service.importBundle(bundle, { importBatchId: 'p2-run-1', dryRun: false })

    const tampered = createPilotBundle()
    tampered.products[0].material = '201 Stainless Steel'
    const report = await service.importBundle(tampered, { importBatchId: 'p2-run-2', dryRun: false })

    expect(report.passed).toBe(false)
    expect(report.totalCreated).toBe(0)
    expect(report.entities.products.conflicts).toBe(1)
    expect(report.conflicts[0]).toMatchObject({ entityType: 'product', legacyId: 'p1' })
  })

  it('开启 updateExisting 时幂等原地补齐子表参数、轮播图与 SKU 规格且不新增 UUID', async () => {
    const { service, stores } = createService()
    const bundle = createPilotBundle()
    await service.importBundle(bundle, { importBatchId: 'p2-run-1', dryRun: false })
    const originalSiteId = stores.sites.store[0].id
    const originalProdId = stores.products.store[0].id

    const enriched = createPilotBundle()
    enriched.media[0].width = 1942
    enriched.media[0].height = 809
    enriched.siteContents![0].heroSlides = [
      {
        enabled: true,
        imageMediaLegacyId: 'm1',
        categoryLegacyId: 'c2',
        titleI18n: { en: 'Summer Tumblers' },
        descriptionI18n: { en: 'Keep cold 24h' },
      },
    ]
    enriched.products[0].parameters = [
      { name: { en: 'Capacity' }, value: { en: '450', 'zh-CN': '450' }, unit: 'mL' },
    ]
    enriched.skus[0].parameters = {
      Color: 'Black',
      'Cap material': 'Silicone',
      _parameters: [
        { labelI18n: { en: 'Color' }, value: 'Black', unit: '' },
        { labelI18n: { en: 'Cap material' }, value: 'Silicone', unit: '' },
      ],
    }

    const updatedReport = await service.importBundle(enriched, {
      importBatchId: 'p2-run-enrich',
      dryRun: false,
      updateExisting: true,
    })

    expect(updatedReport.passed).toBe(true)
    expect(updatedReport.totalCreated).toBe(0)
    expect(updatedReport.totalConflicts).toBe(0)
    expect((updatedReport.totalUpdated ?? 0) >= 3).toBe(true)
    expect(stores.sites.store).toHaveLength(1)
    expect(stores.sites.store[0].id).toBe(originalSiteId)
    expect(stores.sites.store[0].siteConfig.heroSlides).toEqual([
      expect.objectContaining({
        enabled: true,
        imageUrl: '/api/media/file/tumbler-01.jpg',
        imageWidth: 1942,
        imageHeight: 809,
        categorySlug: 'tumblers',
      }),
    ])
    expect(stores.products.store[0].id).toBe(originalProdId)
    expect(stores.products.store[0].parameters[0]).toEqual({
      name: { en: 'Capacity' },
      value: { en: '450', 'zh-CN': '450' },
      unit: 'mL',
    })
  })
})
