import { describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CmsLegacyMigrationMapEntity } from '../../cms/entities/cms-legacy-migration-map.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_SKU_STATUS } from '../../pim/pim.constants'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmErrorCode } from '../error-codes'
import type { ImportLegacyInquiryDto } from './dto/legacy-inquiry-import.dto'
import { CrmLegacyInquiryImportService } from './legacy-inquiry-import.service'

describe('CrmLegacyInquiryImportService (UAT A04 历史询盘幂等导入与零发信)', () => {
  const sitePoeny = '11111111-1111-4111-8111-111111111111'

  const baseDto: ImportLegacyInquiryDto = {
    legacyInstance: 'sentra-payload-prod',
    siteId: sitePoeny,
    legacyId: '42',
    inquiryNo: 'POE-20261201-ABCD1234',
    locale: 'en',
    name: 'Alice Buyer',
    email: 'alice@buyer.example',
    company: 'Drinkware Co',
    countryCode: 'US',
    phone: '+12025550199',
    messageBody: 'Need 5000 OEM tumblers',
    receivedAt: '2026-12-01T10:00:00.000Z',
    processingStatus: 'processed',
    sourceUrl: 'https://poenyhome.com/en/oem-odm',
    consentAt: '2026-12-01T09:59:59.000Z',
    customizationType: 'oem',
    estimatedQuantity: 5000,
    items: [
      { skuCode: 'CUP-ACTIVE-01', productName: 'Active Tumbler', quantity: 3000, unit: 'PCS' },
      { skuCode: 'CUP-RETIRED-99', productName: 'Retired Tumbler', quantity: 2000, unit: 'PCS' },
    ],
    importBatchId: 'batch-p2-001',
  }

  function setup() {
    const inquiries = new Map<string, CrmInquiryEntity>()
    const itemsSaved: CrmInquiryItemEntity[] = []
    const maps = new Map<string, CmsLegacyMigrationMapEntity>()

    const inquiryRepo = {
      findOne: jest.fn(({ where }: { where: { inquiryNo?: string } }) =>
        Promise.resolve(where.inquiryNo ? (inquiries.get(where.inquiryNo) ?? null) : null),
      ),
      create: jest.fn((data: Partial<CrmInquiryEntity>) => ({ id: 'inq-uuid-1', ...data })),
      save: jest.fn((entity: CrmInquiryEntity) => {
        inquiries.set(entity.inquiryNo, entity)
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<CrmInquiryEntity>

    const itemRepo = {
      create: jest.fn((data: Partial<CrmInquiryItemEntity>) => data as CrmInquiryItemEntity),
      save: jest.fn((rows: CrmInquiryItemEntity[]) => {
        itemsSaved.push(...rows)
        return Promise.resolve(rows)
      }),
    } as unknown as Repository<CrmInquiryItemEntity>

    const mapRepo = {
      findOne: jest.fn(({ where }: { where: { legacyId?: string, siteId?: string } }) =>
        Promise.resolve(maps.get(`${where.siteId}:${where.legacyId}`) ?? null),
      ),
      create: jest.fn((data: Partial<CmsLegacyMigrationMapEntity>) => data as CmsLegacyMigrationMapEntity),
      save: jest.fn((entity: CmsLegacyMigrationMapEntity) => {
        maps.set(`${entity.siteId}:${entity.legacyId}`, entity)
        return Promise.resolve(entity)
      }),
    } as unknown as Repository<CmsLegacyMigrationMapEntity>

    const skuRepo = {
      find: jest.fn(() =>
        Promise.resolve([
          {
            id: 'sku-1',
            productId: 'prod-1',
            skuCode: 'CUP-ACTIVE-01',
            currentVersionId: 'ver-1',
            status: PIM_SKU_STATUS.ACTIVE,
          },
        ] as unknown as PimSkuEntity[]),
      ),
    } as unknown as Repository<PimSkuEntity>

    const transactionMock = jest.fn(async <T>(cb: (m: EntityManager) => Promise<T>) => {
      const manager = {
        getRepository: (entity: unknown) => {
          if (entity === CrmInquiryEntity)
            return inquiryRepo
          if (entity === CrmInquiryItemEntity)
            return itemRepo
          if (entity === CmsLegacyMigrationMapEntity)
            return mapRepo
          throw new Error('unexpected repo')
        },
      } as unknown as EntityManager
      return cb(manager)
    })

    const dataSource = {
      transaction: transactionMock,
    } as unknown as DataSource

    const siteScope = {
      assertSiteAccess: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as SiteScopeService

    const service = new CrmLegacyInquiryImportService(
      inquiryRepo,
      mapRepo,
      skuRepo,
      dataSource,
      siteScope,
    )

    return { service, inquiries, itemsSaved, maps, transactionMock }
  }

  it('首次导入保留原编号与下架 SKU 快照、不触发发信与 SLA；重复导入新增 0 条', async () => {
    const { service, inquiries, itemsSaved, transactionMock } = setup()

    const first = await service.importOne(baseDto, 'admin-1')
    expect(first).toEqual({
      action: 'created',
      inquiryId: 'inq-uuid-1',
      inquiryNo: 'POE-20261201-ABCD1234',
      legacySkuReviewCount: 1,
      mailEnqueued: false,
    })

    const saved = inquiries.get('POE-20261201-ABCD1234')!
    expect(saved.acceptDeadlineAt).toBeNull()
    expect(saved.firstReplyDeadlineAt).toBeNull()
    expect(saved.sourceSnapshot.customizationType).toBe('oem')
    expect(saved.sourceSnapshot.estimatedQuantity).toBe(5000)

    const retiredItem = itemsSaved.find(i => i.skuCodeSnapshot === 'CUP-RETIRED-99')!
    expect(retiredItem.skuId).toBeNull()
    expect(retiredItem.specSnapshot).toMatchObject({
      skuStatus: 'legacy_snapshot',
      needsReview: true,
    })

    // 重复导入同一条记录：直接 skipped，不再开写事务
    const second = await service.importOne(baseDto, 'admin-1')
    expect(second.action).toBe('skipped')
    expect(second.mailEnqueued).toBe(false)
    expect(transactionMock).toHaveBeenCalledTimes(1)
  })

  it('同一 legacyId 载荷被篡改时抛出 409 冲突', async () => {
    const { service } = setup()
    await service.importOne(baseDto, 'admin-1')

    await expect(
      service.importOne({ ...baseDto, messageBody: 'Tampered content' }, 'admin-1'),
    ).rejects.toThrow(CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT.message)
  })
})
