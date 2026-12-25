import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { PimProductEntity } from '../../pim/entities/pim-product.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { SystemErrorCode } from '../../system/error-codes'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CMS_PROVISION_BATCH_STATUS,
  CMS_PROVISION_ITEM_STATUS,
} from '../cms.constants'
import { CmsProvisionService } from './provision.service'
import { CmsCollectionEntity } from '../entities/cms-collection.entity'
import { CmsProvisionBatchEntity } from '../entities/cms-provision-batch.entity'
import { CmsProvisionItemEntity } from '../entities/cms-provision-item.entity'
import { CmsSiteDomainEntity } from '../entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsTemplateEntity } from '../entities/cms-template.entity'
import type { CmsCollectionService } from '../template/collection.service'

describe('CmsProvisionService', () => {
  let service: CmsProvisionService
  let batchStore: Map<string, CmsProvisionBatchEntity>
  let itemStore: Map<string, CmsProvisionItemEntity>
  let existingSiteCodes: Set<string>
  let existingHosts: Set<string>
  let seq: number

  beforeEach(() => {
    seq = 1
    batchStore = new Map()
    itemStore = new Map()
    existingSiteCodes = new Set()
    existingHosts = new Set()

    const batchRepo = {
      create: jest.fn((data: Partial<CmsProvisionBatchEntity>) => ({ ...data }) as CmsProvisionBatchEntity),
      save: jest.fn((entity: CmsProvisionBatchEntity) => {
        const id = entity.id ?? `batch-${seq++}`
        const saved = {
          ...entity,
          id,
          createTime: entity.createTime ?? new Date(),
          updateTime: new Date(),
        }
        batchStore.set(id, saved)
        return Promise.resolve(saved)
      }),
      findOne: jest.fn(({ where }: { where: { id?: string, clientBatchKey?: string } }) => {
        if (where.id)
          return Promise.resolve(batchStore.get(where.id) ?? null)
        if (where.clientBatchKey) {
          for (const b of batchStore.values()) {
            if (b.clientBatchKey === where.clientBatchKey)
              return Promise.resolve(b)
          }
        }
        return Promise.resolve(null)
      }),
    } as unknown as Repository<CmsProvisionBatchEntity>

    const itemRepo = {
      create: jest.fn((data: Partial<CmsProvisionItemEntity>) => ({ ...data }) as CmsProvisionItemEntity),
      save: jest.fn((entityOrList: CmsProvisionItemEntity | CmsProvisionItemEntity[]) => {
        if (Array.isArray(entityOrList)) {
          const savedList = entityOrList.map((entity) => {
            const id = entity.id ?? `item-${seq++}`
            const saved = {
              ...entity,
              id,
              createTime: entity.createTime ?? new Date(),
              updateTime: new Date(),
            }
            itemStore.set(id, saved)
            return saved
          })
          return Promise.resolve(savedList)
        }
        const id = entityOrList.id ?? `item-${seq++}`
        const saved = {
          ...entityOrList,
          id,
          createTime: entityOrList.createTime ?? new Date(),
          updateTime: new Date(),
        }
        itemStore.set(id, saved)
        return Promise.resolve(saved)
      }),
      find: jest.fn(({ where }: { where: { batchId: string } }) => {
        const list = [...itemStore.values()].filter(i => i.batchId === where.batchId)
        return Promise.resolve(list)
      }),
    } as unknown as Repository<CmsProvisionItemEntity>

    const templateRepo = {
      findOne: jest.fn(() =>
        Promise.resolve({
          id: 'tpl-1',
          code: 'tpl-default',
          templateVersion: 1,
          themeTokens: { primaryColor: '#1677ff' },
          defaultPagesSchema: [
            {
              slug: '/',
              pageType: 1,
              titleI18n: { en: 'Home', 'zh-CN': '首页' },
              blocks: [{ blockKey: 'hero-1', blockType: 'HERO' }],
            },
          ],
        } as unknown as CmsTemplateEntity),
      ),
    } as unknown as Repository<CmsTemplateEntity>

    const collectionRepo = {
      findOne: jest.fn(() => Promise.resolve(null)),
    } as unknown as Repository<CmsCollectionEntity>

    const productRepo = {
      find: jest.fn(() => Promise.resolve([])),
    } as unknown as Repository<PimProductEntity>

    const skuRepo = {
      find: jest.fn(() => Promise.resolve([])),
    } as unknown as Repository<PimSkuEntity>

    const collectionService = {
      resolveProductIds: jest.fn(() => Promise.resolve([])),
    } as unknown as CmsCollectionService

    const dataSource = {
      transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => {
        const stagedSites: string[] = []
        const stagedHosts: string[] = []
        const manager = {
          getRepository: (entityClass: unknown) => {
            if (entityClass === CmsSiteEntity) {
              return {
                findOne: ({ where }: { where: { code: string } }) =>
                  Promise.resolve(existingSiteCodes.has(where.code) ? ({ id: 'dup-site' } as CmsSiteEntity) : null),
                create: (d: Partial<CmsSiteEntity>) => d as CmsSiteEntity,
                save: (d: CmsSiteEntity) => {
                  const id = `site-${seq++}`
                  stagedSites.push(d.code)
                  return Promise.resolve({ ...d, id })
                },
              }
            }
            if (entityClass === CmsSiteDomainEntity) {
              return {
                findOne: ({ where }: { where: { host: string } }) =>
                  Promise.resolve(existingHosts.has(where.host) ? ({ id: 'dup-domain' } as CmsSiteDomainEntity) : null),
                create: (d: Partial<CmsSiteDomainEntity>) => d as CmsSiteDomainEntity,
                save: (d: CmsSiteDomainEntity) => {
                  stagedHosts.push(d.host)
                  return Promise.resolve({ ...d, id: `dom-${seq++}` })
                },
              }
            }
            return {
              create: (d: unknown) => d,
              save: (d: unknown) => Promise.resolve({ ...(d as object), id: `rec-${seq++}` }),
            }
          },
        } as unknown as EntityManager

        const res = await cb(manager)
        stagedSites.forEach(c => existingSiteCodes.add(c))
        stagedHosts.forEach(h => existingHosts.add(h))
        return res
      }),
    } as unknown as DataSource

    service = new CmsProvisionService(
      batchRepo,
      itemRepo,
      templateRepo,
      collectionRepo,
      productRepo,
      skuRepo,
      dataSource,
      collectionService,
    )
  })

  it('相同 clientBatchKey 重复提交应幂等返回既有批次，不重复建站', async () => {
    const dto = {
      clientBatchKey: 'batch-idem-001',
      templateId: 'tpl-1',
      locales: ['en', 'zh-CN'],
      sites: [
        { siteCode: 'site-a', siteName: 'Site A', primaryHost: 'a.example.com' },
        { siteCode: 'site-b', siteName: 'Site B', primaryHost: 'b.example.com' },
      ],
    }

    const first = await service.createBatch(dto)
    expect(first.deduplicated).toBe(false)
    expect(first.status).toBe(CMS_PROVISION_BATCH_STATUS.ALL_SUCCEEDED)
    expect(first.successCount).toBe(2)

    const second = await service.createBatch(dto)
    expect(second.deduplicated).toBe(true)
    expect(second.id).toBe(first.id)
    expect(second.items.length).toBe(2)
  })

  it('单站因域名冲突失败时应记录诊断并隔离，不阻断其余站点建站', async () => {
    existingHosts.add('taken.example.com')

    const result = await service.createBatch({
      clientBatchKey: 'batch-partial-001',
      templateId: 'tpl-1',
      locales: ['en'],
      sites: [
        { siteCode: 'site-ok-1', siteName: 'Site OK 1', primaryHost: 'ok1.example.com' },
        { siteCode: 'site-fail', siteName: 'Site Fail', primaryHost: 'taken.example.com' },
        { siteCode: 'site-ok-2', siteName: 'Site OK 2', primaryHost: 'ok2.example.com' },
      ],
    })

    expect(result.status).toBe(CMS_PROVISION_BATCH_STATUS.PARTIAL_SUCCESS)
    expect(result.totalCount).toBe(3)
    expect(result.successCount).toBe(2)
    expect(result.failedCount).toBe(1)

    const failedItem = result.items.find(i => i.siteCode === 'site-fail')!
    expect(failedItem.status).toBe(CMS_PROVISION_ITEM_STATUS.FAILED)
    expect(failedItem.createdSiteId).toBeNull()
    expect(failedItem.errorMessage).toContain('占用')
  })

  it('retry-failed 应仅续跑失败项并跳过已成功站点', async () => {
    existingHosts.add('conflict.example.com')

    const created = await service.createBatch({
      clientBatchKey: 'batch-retry-001',
      templateId: 'tpl-1',
      locales: ['en'],
      sites: [
        { siteCode: 'site-ok', siteName: 'Site OK', primaryHost: 'ok.example.com' },
        { siteCode: 'site-retry', siteName: 'Site Retry', primaryHost: 'conflict.example.com' },
      ],
    })

    const okItemBefore = created.items.find(i => i.siteCode === 'site-ok')!
    const failedItemBefore = created.items.find(i => i.siteCode === 'site-retry')!

    const retried = await service.retryFailed(created.id, {
      overrides: [
        {
          itemId: failedItemBefore.id,
          primaryHost: 'fixed-retry.example.com',
        },
      ],
    })

    expect(retried.status).toBe(CMS_PROVISION_BATCH_STATUS.ALL_SUCCEEDED)
    expect(retried.successCount).toBe(2)
    expect(retried.failedCount).toBe(0)

    const okItemAfter = retried.items.find(i => i.id === okItemBefore.id)!
    const retryItemAfter = retried.items.find(i => i.id === failedItemBefore.id)!
    expect(okItemAfter.createdSiteId).toBe(okItemBefore.createdSiteId)
    expect(retryItemAfter.status).toBe(CMS_PROVISION_ITEM_STATUS.SUCCEEDED)
    expect(retryItemAfter.primaryHost).toBe('fixed-retry.example.com')
    expect(retryItemAfter.createdSiteId).not.toBeNull()
  })

  it('单站角色（非 isAllScope）禁止执行批量建站或跨用户 IDOR 读取他人的建站批次', async () => {
    const first = await service.createBatch({
      clientBatchKey: 'batch-scope-001',
      templateId: 'tpl-1',
      locales: ['en'],
      sites: [{ siteCode: 'site-sc', siteName: 'Site SC', primaryHost: 'sc.example.com' }],
    })

    const restrictedScope = {
      getScopeContext: jest.fn(() =>
        Promise.resolve({
          userId: 'user-single-site',
          isAllScope: false,
          hasValidScope: true,
          allowedSiteIds: ['site-1'],
        }),
      ),
    } as unknown as SiteScopeService

    const scopedService = new CmsProvisionService(
      (service as unknown as { batchRepository: Repository<CmsProvisionBatchEntity> }).batchRepository,
      (service as unknown as { itemRepository: Repository<CmsProvisionItemEntity> }).itemRepository,
      (service as unknown as { templateRepository: Repository<CmsTemplateEntity> }).templateRepository,
      (service as unknown as { collectionRepository: Repository<CmsCollectionEntity> }).collectionRepository,
      (service as unknown as { productRepository: Repository<PimProductEntity> }).productRepository,
      (service as unknown as { skuRepository: Repository<PimSkuEntity> }).skuRepository,
      (service as unknown as { dataSource: DataSource }).dataSource,
      (service as unknown as { collectionService: CmsCollectionService }).collectionService,
      restrictedScope,
    )

    await expect(
      scopedService.createBatch(
        {
          clientBatchKey: 'batch-scope-002',
          templateId: 'tpl-1',
          locales: ['en'],
          sites: [{ siteCode: 'site-sc2', siteName: 'Site SC2', primaryHost: 'sc2.example.com' }],
        },
        'user-single-site',
      ),
    ).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })

    await expect(scopedService.getById(first.id, 'user-single-site')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
  })
})
