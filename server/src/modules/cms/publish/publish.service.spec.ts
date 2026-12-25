import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import type { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CMS_DNS_STATUS,
  CMS_OUTBOX_TASKS,
  CMS_PAGE_TYPE,
  CMS_RELEASE_STATUS,
  CMS_SITE_STATUS,
} from '../cms.constants'
import type { CmsCollectionEntity } from '../entities/cms-collection.entity'
import type { CmsPageBlockEntity } from '../entities/cms-page-block.entity'
import type { CmsPageEntity } from '../entities/cms-page.entity'
import { CmsPreviewTokenEntity } from '../entities/cms-preview-token.entity'
import { CmsPublishReleaseEntity } from '../entities/cms-publish-release.entity'
import type { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'
import { CmsPublishService } from './publish.service'
import { SitePublishCheckerRegistry } from './site-publish-checker.registry'
import { CmsSitePublishHandler } from './site-publish.handler'

describe('CmsPublishService', () => {
  let service: CmsPublishService
  let checkerRegistry: SitePublishCheckerRegistry
  let tokenStore: Map<string, CmsPreviewTokenEntity>
  let releaseStore: Map<string, CmsPublishReleaseEntity>
  let siteRecord: CmsSiteEntity
  let domainRecords: CmsSiteDomainEntity[]
  let pageRecords: CmsPageEntity[]
  let blockRecords: CmsPageBlockEntity[]
  let siteProductRecords: PimSiteProductEntity[]
  let productRecords: PimProductEntity[]
  let skuRecords: PimSkuEntity[]
  let enqueueMock: jest.Mock<(...args: unknown[]) => Promise<unknown>>
  let seq: number

  beforeEach(() => {
    seq = 1
    tokenStore = new Map()
    releaseStore = new Map()
    checkerRegistry = new SitePublishCheckerRegistry()

    siteRecord = {
      id: 'site-1',
      code: 'brand-site',
      name: 'Brand Site',
      locales: ['en', 'zh-CN'],
      defaultLocale: 'en',
      themeConfig: { primaryColor: '#000' },
      contactConfig: { email: 'sales@brand.com' },
      navigationI18n: { en: [{ label: 'Home', href: '/' }] },
      seoDefaultsI18n: {},
      defaultCollectionId: null,
      publishedReleaseId: null,
      publishedAt: null,
      status: CMS_SITE_STATUS.DRAFT,
    } as unknown as CmsSiteEntity

    domainRecords = [
      {
        id: 'dom-1',
        siteId: 'site-1',
        host: 'www.brand.com',
        isPrimary: true,
        dnsStatus: CMS_DNS_STATUS.VERIFIED,
      } as CmsSiteDomainEntity,
    ]

    pageRecords = [
      {
        id: 'page-1',
        siteId: 'site-1',
        slug: '/',
        pageType: CMS_PAGE_TYPE.HOME,
        titleI18n: { en: 'Welcome', 'zh-CN': '欢迎' },
        seoI18n: {},
        isEnabled: true,
        sort: 0,
        updateTime: new Date('2026-12-11T00:00:00Z'),
      } as unknown as CmsPageEntity,
    ]

    blockRecords = [
      {
        id: 'blk-1',
        siteId: 'site-1',
        pageId: 'page-1',
        blockKey: 'hero',
        blockType: 'HERO',
        config: {},
        contentI18n: { en: { headline: 'Hello' } },
        sort: 0,
        isVisible: true,
      } as unknown as CmsPageBlockEntity,
    ]

    siteProductRecords = [
      { id: 'sp-1', siteId: 'site-1', productId: 'prod-1', isPublished: true } as PimSiteProductEntity,
    ]
    productRecords = [
      { id: 'prod-1', status: PIM_PRODUCT_STATUS.ACTIVE } as PimProductEntity,
    ]
    skuRecords = [
      { id: 'sku-1', productId: 'prod-1', status: PIM_SKU_STATUS.ACTIVE } as PimSkuEntity,
    ]

    enqueueMock = jest.fn(() =>
      Promise.resolve({ task: { id: 'outbox-1' }, deduplicated: false }),
    )

    const siteRepo = {
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(where.id === siteRecord.id ? siteRecord : null),
      ),
    } as unknown as Repository<CmsSiteEntity>

    const domainRepo = {
      find: jest.fn(() => Promise.resolve(domainRecords)),
    } as unknown as Repository<CmsSiteDomainEntity>

    const pageRepo = {
      find: jest.fn(() => Promise.resolve(pageRecords)),
    } as unknown as Repository<CmsPageEntity>

    const blockRepo = {
      find: jest.fn(() => Promise.resolve(blockRecords)),
    } as unknown as Repository<CmsPageBlockEntity>

    const collectionRepo = {
      find: jest.fn(() => Promise.resolve([] as CmsCollectionEntity[])),
    } as unknown as Repository<CmsCollectionEntity>

    const previewTokenRepo = {
      create: jest.fn((d: Partial<CmsPreviewTokenEntity>) => ({ ...d }) as CmsPreviewTokenEntity),
      save: jest.fn((entity: CmsPreviewTokenEntity) => {
        const id = entity.id ?? `tok-${seq++}`
        const saved = { ...entity, id, createTime: entity.createTime ?? new Date() }
        tokenStore.set(id, saved)
        return Promise.resolve(saved)
      }),
      findOne: jest.fn(({ where }: { where: { id?: string, siteId?: string, tokenHash?: string } }) => {
        if (where.id)
          return Promise.resolve(tokenStore.get(where.id) ?? null)
        for (const item of tokenStore.values()) {
          if (item.siteId === where.siteId && item.tokenHash === where.tokenHash)
            return Promise.resolve(item)
        }
        return Promise.resolve(null)
      }),
    } as unknown as Repository<CmsPreviewTokenEntity>

    const releaseRepo = {
      find: jest.fn(() =>
        Promise.resolve([...releaseStore.values()].sort((a, b) => b.versionNo - a.versionNo)),
      ),
      findOne: jest.fn(({ where }: { where: { id?: string, siteId?: string } }) => {
        if (where.id) {
          const r = releaseStore.get(where.id)
          return Promise.resolve(r && r.siteId === where.siteId ? r : null)
        }
        return Promise.resolve(null)
      }),
    } as unknown as Repository<CmsPublishReleaseEntity>

    const siteProductRepo = {
      find: jest.fn(() => Promise.resolve(siteProductRecords)),
    } as unknown as Repository<PimSiteProductEntity>

    const productRepo = {
      find: jest.fn(() => Promise.resolve(productRecords)),
    } as unknown as Repository<PimProductEntity>

    const skuRepo = {
      find: jest.fn(() => Promise.resolve(skuRecords)),
    } as unknown as Repository<PimSkuEntity>

    const dataSource = {
      transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          getRepository: (cls: unknown) => {
            if (cls === CmsPublishReleaseEntity) {
              return {
                findOne: () => {
                  const sorted = [...releaseStore.values()].sort((a, b) => b.versionNo - a.versionNo)
                  return Promise.resolve(sorted[0] ?? null)
                },
                create: (d: Partial<CmsPublishReleaseEntity>) => ({ ...d }) as CmsPublishReleaseEntity,
                save: (entity: CmsPublishReleaseEntity) => {
                  const id = `rel-${seq++}`
                  const saved = {
                    ...entity,
                    id,
                    createTime: new Date(),
                    updateTime: new Date(),
                  }
                  releaseStore.set(id, saved)
                  return Promise.resolve(saved)
                },
                createQueryBuilder: () => ({
                  update: () => ({
                    set: (patch: Partial<CmsPublishReleaseEntity>) => ({
                      where: () => ({
                        execute: () => {
                          for (const r of releaseStore.values()) {
                            if (r.status === CMS_RELEASE_STATUS.ACTIVE)
                              Object.assign(r, patch)
                          }
                          return Promise.resolve({ affected: 1 })
                        },
                      }),
                    }),
                  }),
                }),
              }
            }
            if (cls === CmsSiteEntity) {
              return {
                update: (_id: string, patch: Partial<CmsSiteEntity>) => {
                  Object.assign(siteRecord, patch)
                  return Promise.resolve({ affected: 1 })
                },
              }
            }
            return {}
          },
        } as unknown as EntityManager

        return cb(manager)
      }),
    } as unknown as DataSource

    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
    } as unknown as SiteScopeService

    const outboxService = {
      enqueue: enqueueMock,
    } as unknown as OutboxService

    service = new CmsPublishService(
      siteRepo,
      domainRepo,
      pageRepo,
      blockRepo,
      collectionRepo,
      previewTokenRepo,
      releaseRepo,
      siteProductRepo,
      productRepo,
      skuRepo,
      dataSource,
      siteScopeService,
      outboxService,
      checkerRegistry,
    )
  })

  it('预览令牌应以 SHA-256 存库、支持校验通过并在撤销后立即失效', async () => {
    const created = await service.createPreviewToken('site-1', { ttlMinutes: 30 }, 'user-1')
    expect(created.token.length).toBeGreaterThan(20)

    const stored = tokenStore.get(created.id)!
    expect(stored.tokenHash).not.toBe(created.token)
    expect(stored.tokenHash).toHaveLength(64)

    expect(await service.validatePreviewToken('site-1', created.token)).toBe(true)
    expect(await service.validatePreviewToken('site-other', created.token)).toBe(false)

    await service.revokePreviewToken(created.id, 'user-1')
    expect(await service.validatePreviewToken('site-1', created.token)).toBe(false)
  })

  it('缺少主域、无上架产品或可插拔联检未通过时应拦截发布', async () => {
    domainRecords = []
    siteProductRecords = []

    await expect(
      service.publish('site-1', {}, 'user-1'),
    ).rejects.toMatchObject({
      code: CmsErrorCode.PUBLISH_PRECHECK_FAILED.code,
    })

    // 恢复基础项，但注册扩展联检器阻断发布
    domainRecords = [
      {
        id: 'dom-1',
        siteId: 'site-1',
        host: 'www.brand.com',
        isPrimary: true,
        dnsStatus: CMS_DNS_STATUS.VERIFIED,
      } as CmsSiteDomainEntity,
    ]
    siteProductRecords = [
      { id: 'sp-1', siteId: 'site-1', productId: 'prod-1', isPublished: true } as PimSiteProductEntity,
    ]
    checkerRegistry.register({
      name: 'crm:inquiry-form',
      check: () =>
        Promise.resolve([
          {
            key: 'crm.inquiry_form',
            label: '询盘表单联检',
            passed: false,
            blocking: true,
            message: '缺少有效询盘表单配置',
          },
        ]),
    })

    await expect(
      service.publish('site-1', {}, 'user-1'),
    ).rejects.toMatchObject({
      code: CmsErrorCode.PUBLISH_PRECHECK_FAILED.code,
    })
  })

  it('发布应冻结不可变快照并入队 cms.site.publish，且支持一键回滚至历史版本', async () => {
    const pub1 = await service.publish('site-1', { releaseNote: '首次发布' }, 'user-1')
    expect(pub1.release.versionNo).toBe(1)
    expect(pub1.release.status).toBe(CMS_RELEASE_STATUS.PUBLISHING)
    const snapshot = pub1.release.snapshotPayload
    expect(snapshot.primaryHost).toBe('www.brand.com')
    expect(snapshot.pages).toHaveLength(1)
    expect(pub1.idempotencyKey).toBe('cms:publish:site-1:v1')
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: CMS_OUTBOX_TASKS.SITE_PUBLISH,
        connectionKey: 'site:site-1',
      }),
      expect.anything(),
    )

    // 模拟已发布 v1 与 v2 后执行回滚至 v1
    const v1 = releaseStore.get(pub1.release.id)!
    v1.status = CMS_RELEASE_STATUS.SUPERSEDED
    const pub2 = await service.publish('site-1', { releaseNote: '第二次发布' }, 'user-1')
    const v2 = releaseStore.get(pub2.release.id)!
    v2.status = CMS_RELEASE_STATUS.ACTIVE
    siteRecord.publishedReleaseId = v2.id
    siteRecord.status = CMS_SITE_STATUS.ACTIVE

    const rolledBack = await service.rollback('site-1', v1.id, {}, 'user-1')
    expect(rolledBack.release.versionNo).toBe(3)
    expect(rolledBack.release.rollbackFromReleaseId).toBe(v1.id)
    expect(rolledBack.release.status).toBe(CMS_RELEASE_STATUS.ACTIVE)
    expect(siteRecord.publishedReleaseId).toBe(rolledBack.release.id)
    expect(v2.status).toBe(CMS_RELEASE_STATUS.SUPERSEDED)

    // 禁止回滚至当前 ACTIVE 或 FAILED / PUBLISHING 版本
    await expect(service.rollback('site-1', rolledBack.release.id, {}, 'user-1')).rejects.toThrow(
      'SUPERSEDED',
    )
  })

  it('发布联检仅统计 ACTIVE 主档与白名单内 ACTIVE SKU，且发布处理器阻断滞后低版本任务乱序覆盖回滚结果', async () => {
    // DRAFT 主档不应被计为有效可发布商品
    productRecords = [{ id: 'prod-1', status: PIM_PRODUCT_STATUS.DRAFT } as PimProductEntity]
    const draftPrecheck = await service.precheck('site-1', {}, 'user-1')
    expect(draftPrecheck.passed).toBe(false)
    expect(draftPrecheck.blockingFailures.some(f => f.key === 'catalog.published_products')).toBe(
      true,
    )

    // 配置了 SKU 白名单但白名单内 SKU 已停用时应拦截
    productRecords = [{ id: 'prod-1', status: PIM_PRODUCT_STATUS.ACTIVE } as PimProductEntity]
    skuRecords = [
      { id: 'sku-active', productId: 'prod-1', status: PIM_SKU_STATUS.ACTIVE } as PimSkuEntity,
      { id: 'sku-disabled', productId: 'prod-1', status: PIM_SKU_STATUS.DISABLED } as PimSkuEntity,
    ]
    const wlRepo = {
      find: jest.fn(() =>
        Promise.resolve([{ siteProductId: 'sp-1', skuId: 'sku-disabled' } as PimSiteProductSkuEntity]),
      ),
    } as unknown as Repository<PimSiteProductSkuEntity>
    ;(service as unknown as { siteProductSkuRepository?: Repository<PimSiteProductSkuEntity> }).siteProductSkuRepository = wlRepo

    const wlPrecheck = await service.precheck('site-1', {}, 'user-1')
    expect(wlPrecheck.passed).toBe(false)

    // CmsSitePublishHandler: 滞后的 v2 PUBLISHING 任务遇到已激活的 v3 时应自动置为 SUPERSEDED，不得覆盖站点线上版本
    const staleV2: Partial<CmsPublishReleaseEntity> = {
      id: 'rel-v2',
      siteId: 'site-1',
      versionNo: 2,
      status: CMS_RELEASE_STATUS.PUBLISHING,
    }
    const activeV3: Partial<CmsPublishReleaseEntity> = {
      id: 'rel-v3',
      siteId: 'site-1',
      versionNo: 3,
      status: CMS_RELEASE_STATUS.ACTIVE,
    }
    const currentSite: Partial<CmsSiteEntity> = {
      id: 'site-1',
      status: CMS_SITE_STATUS.ACTIVE,
      publishedReleaseId: 'rel-v3',
    }
    const saveSiteMock = jest.fn()
    const saveReleaseMock = jest.fn((r: unknown) => Promise.resolve(r))

    const handler = new CmsSitePublishHandler(
      { update: jest.fn() } as unknown as Repository<CmsPublishReleaseEntity>,
      {
        transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => {
          const m = {
            getRepository: (cls: unknown) => {
              if (cls === CmsSiteEntity)
                return { findOne: () => Promise.resolve(currentSite), save: saveSiteMock }
              return {
                findOne: ({ where }: { where: { id: string } }) =>
                  Promise.resolve(where.id === 'rel-v2' ? staleV2 : activeV3),
                save: saveReleaseMock,
              }
            },
          } as unknown as EntityManager
          return cb(m)
        }),
      } as unknown as DataSource,
    )

    const out = await handler.handle({
      payload: { siteId: 'site-1', releaseId: 'rel-v2' },
    } as unknown as OutboxTaskEntity)

    expect(out.outcome).toBe('succeeded')
    expect(staleV2.status).toBe(CMS_RELEASE_STATUS.SUPERSEDED)
    expect(currentSite.publishedReleaseId).toBe('rel-v3')
    expect(saveSiteMock).not.toHaveBeenCalled()
  })
})
