import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { BusinessError } from '../../../common/exceptions/business-error'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { OutboxService } from '../../../worker/outbox.service'
import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import type { NotificationService } from '../../notification/notification.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import {
  CRM_ACCOUNT_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_INQUIRY_SOURCE,
  CRM_MATCH_REVIEW_TYPE,
} from '../crm.constants'
import { computePayloadHash } from '../crm.utils'
import { CrmIntakeService } from './intake.service'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import type { CrmRoutingService } from '../routing/routing.service'

const SITE_A_ID = '00000000-0000-4000-8000-000000000201'
const SITE_B_ID = '00000000-0000-4000-8000-000000000202'
const PRODUCT_ID = '00000000-0000-4000-8000-000000000101'
const SKU_ID = '00000000-0000-4000-8000-000000000102'
const SKU_VER_ID = '00000000-0000-4000-8000-000000000103'
const OWNER_A_ID = '00000000-0000-4000-8000-000000000011'
const OWNER_B_ID = '00000000-0000-4000-8000-000000000012'

function createRepoMock<T extends object>() {
  let seq = 1
  return {
    findOne: jest.fn<() => Promise<T | null>>().mockResolvedValue(null),
    find: jest.fn<() => Promise<T[]>>().mockResolvedValue([]),
    create: jest.fn((data?: Partial<T>) => ({
      id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
      ...data,
    }) as T),
    save: jest.fn((entity: T | T[]) => Promise.resolve(entity)),
  }
}

describe('CrmIntakeService 统一受理与三层匹配', () => {
  let service: CrmIntakeService
  let siteRepo: ReturnType<typeof createRepoMock<CmsSiteEntity>>
  let productRepo: ReturnType<typeof createRepoMock<PimProductEntity>>
  let skuRepo: ReturnType<typeof createRepoMock<PimSkuEntity>>
  let skuVersionRepo: ReturnType<typeof createRepoMock<PimSkuVersionEntity>>
  let siteProductRepo: ReturnType<typeof createRepoMock<PimSiteProductEntity>>
  let siteProductSkuRepo: ReturnType<typeof createRepoMock<PimSiteProductSkuEntity>>
  let inquiryRepo: ReturnType<typeof createRepoMock<CrmInquiryEntity>>

  let txAccountRepo: ReturnType<typeof createRepoMock<CrmAccountEntity>>
  let txContactRepo: ReturnType<typeof createRepoMock<CrmContactEntity>>
  let txIdentityRepo: ReturnType<typeof createRepoMock<CrmContactIdentityEntity>>
  let txInquiryRepo: ReturnType<typeof createRepoMock<CrmInquiryEntity>>
  let txItemRepo: ReturnType<typeof createRepoMock<CrmInquiryItemEntity>>
  let txAttRepo: ReturnType<typeof createRepoMock<CrmInquiryAttachmentEntity>>
  let txOppRepo: ReturnType<typeof createRepoMock<CrmOpportunityEntity>>
  let txReviewRepo: ReturnType<typeof createRepoMock<CrmMatchReviewEntity>>
  let txTodoRepo: ReturnType<typeof createRepoMock<CrmTodoEntity>>
  let txLogRepo: ReturnType<typeof createRepoMock<CrmActivityLogEntity>>

  let routingService: {
    resolveRouting: jest.Mock<CrmRoutingService['resolveRouting']>
    computeDeadlines: jest.Mock<CrmRoutingService['computeDeadlines']>
  }
  let notificationService: {
    dispatchNotification: jest.Mock<NotificationService['dispatchNotification']>
  }
  let outboxService: {
    enqueue: jest.Mock<OutboxService['enqueue']>
  }
  let storageService: {
    putObject: jest.Mock<StorageService['putObject']>
    deleteObject: jest.Mock<StorageService['deleteObject']>
  }

  beforeEach(() => {
    siteRepo = createRepoMock<CmsSiteEntity>()
    productRepo = createRepoMock<PimProductEntity>()
    skuRepo = createRepoMock<PimSkuEntity>()
    skuVersionRepo = createRepoMock<PimSkuVersionEntity>()
    siteProductRepo = createRepoMock<PimSiteProductEntity>()
    siteProductSkuRepo = createRepoMock<PimSiteProductSkuEntity>()
    inquiryRepo = createRepoMock<CrmInquiryEntity>()

    txAccountRepo = createRepoMock<CrmAccountEntity>()
    txContactRepo = createRepoMock<CrmContactEntity>()
    txIdentityRepo = createRepoMock<CrmContactIdentityEntity>()
    txInquiryRepo = createRepoMock<CrmInquiryEntity>()
    txItemRepo = createRepoMock<CrmInquiryItemEntity>()
    txAttRepo = createRepoMock<CrmInquiryAttachmentEntity>()
    txOppRepo = createRepoMock<CrmOpportunityEntity>()
    txReviewRepo = createRepoMock<CrmMatchReviewEntity>()
    txTodoRepo = createRepoMock<CrmTodoEntity>()
    txLogRepo = createRepoMock<CrmActivityLogEntity>()

    const repoMap = new Map<unknown, unknown>([
      [CrmAccountEntity, txAccountRepo],
      [CrmContactEntity, txContactRepo],
      [CrmContactIdentityEntity, txIdentityRepo],
      [CrmInquiryEntity, txInquiryRepo],
      [CrmInquiryItemEntity, txItemRepo],
      [CrmInquiryAttachmentEntity, txAttRepo],
      [CrmOpportunityEntity, txOppRepo],
      [CrmMatchReviewEntity, txReviewRepo],
      [CrmTodoEntity, txTodoRepo],
      [CrmActivityLogEntity, txLogRepo],
    ])

    const txManager = {
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as EntityManager

    const dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    routingService = {
      resolveRouting: jest.fn<CrmRoutingService['resolveRouting']>().mockResolvedValue({
        assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
        ownerId: OWNER_A_ID,
        ruleId: 'rule-1',
        routingMode: 1,
        reason: '命中规则',
      }),
      computeDeadlines: jest.fn<CrmRoutingService['computeDeadlines']>().mockResolvedValue({
        acceptDeadlineAt: new Date('2026-12-12T09:00:00Z'),
        firstReplyDeadlineAt: new Date('2026-12-12T13:00:00Z'),
        calendar: {
          timezone: 'UTC',
          workDays: [1, 2, 3, 4, 5],
          workShifts: [{ start: '09:00', end: '18:00' }],
          holidays: [],
        },
        policy: null,
      }),
    }

    notificationService = {
      dispatchNotification: jest.fn<NotificationService['dispatchNotification']>().mockResolvedValue({} as never),
    }

    outboxService = {
      enqueue: jest.fn<OutboxService['enqueue']>().mockResolvedValue({
        task: {} as never,
        deduplicated: false,
      }),
    }

    storageService = {
      putObject: jest.fn<StorageService['putObject']>().mockResolvedValue({
        key: 'private/crm/inquiries/k',
        size: 10,
        isPublic: false,
      }),
      deleteObject: jest.fn<StorageService['deleteObject']>().mockResolvedValue(undefined),
    }

    siteRepo.findOne.mockResolvedValue({
      id: SITE_A_ID,
      status: CMS_SITE_STATUS.ACTIVE,
    } as CmsSiteEntity)

    service = new CrmIntakeService(
      siteRepo as unknown as Repository<CmsSiteEntity>,
      productRepo as unknown as Repository<PimProductEntity>,
      skuRepo as unknown as Repository<PimSkuEntity>,
      skuVersionRepo as unknown as Repository<PimSkuVersionEntity>,
      siteProductRepo as unknown as Repository<PimSiteProductEntity>,
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      dataSource,
      routingService as unknown as CrmRoutingService,
      notificationService as unknown as NotificationService,
      outboxService as unknown as OutboxService,
      storageService as unknown as StorageService,
      siteProductSkuRepo as unknown as Repository<PimSiteProductSkuEntity>,
    )
  })

  it('同 (siteId, submissionKey) 且载荷一致时应幂等返回原 inquiryNo', async () => {
    const expectedHash = computePayloadHash({
      siteId: SITE_A_ID,
      fullName: 'Alice',
      email: 'alice@acme.com',
      phone: null,
      whatsapp: null,
      companyName: 'Acme Corp',
      countryCode: 'US',
      locale: 'en',
      projectTitle: null,
      messageBody: 'Need quote',
      items: [],
    })

    inquiryRepo.findOne.mockResolvedValue({
      id: 'inq-existing-1',
      inquiryNo: 'INQ-20261211-AAAAAA',
      assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
      payloadHash: expectedHash,
    } as CrmInquiryEntity)

    const result = await service.submitPublicInquiry({
      siteId: SITE_A_ID,
      submissionKey: 'sub-key-001',
      fullName: 'Alice',
      email: 'ALICE@ACME.COM',
      companyName: 'Acme Corp',
      countryCode: 'us',
      locale: 'EN',
      messageBody: 'Need quote',
    })

    expect(result.deduplicated).toBe(true)
    expect(result.inquiryNo).toBe('INQ-20261211-AAAAAA')
    expect(txInquiryRepo.save).not.toHaveBeenCalled()
  })

  it('同 (siteId, submissionKey) 但载荷不一致时应拒绝并抛 INQUIRY_SUBMISSION_CONFLICT', async () => {
    inquiryRepo.findOne.mockResolvedValue({
      id: 'inq-existing-1',
      inquiryNo: 'INQ-20261211-AAAAAA',
      assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
      payloadHash: 'different-hash',
    } as CrmInquiryEntity)

    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        submissionKey: 'sub-key-001',
        fullName: 'Alice Changed',
        email: 'alice@acme.com',
        messageBody: 'Updated message',
      }),
    ).rejects.toMatchObject({
      code: CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT.code,
    })
  })

  it('传入已停用 SKU 时应阻断表单受理并抛 INQUIRY_PRODUCT_INVALID', async () => {
    skuRepo.findOne.mockResolvedValue({
      id: SKU_ID,
      productId: PRODUCT_ID,
      status: PIM_SKU_STATUS.DISABLED,
    } as PimSkuEntity)

    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        fullName: 'Bob',
        email: 'bob@buyer.com',
        items: [{ skuId: SKU_ID, quantity: 10 }],
      }),
    ).rejects.toMatchObject({
      code: CrmErrorCode.INQUIRY_PRODUCT_INVALID.code,
    })
  })

  it('有效 SKU 受理时应冻结 skuVersionId 快照并支持通知失败不回滚主流程', async () => {
    skuRepo.findOne.mockResolvedValue({
      id: SKU_ID,
      productId: PRODUCT_ID,
      skuCode: 'VALVE-304',
      unit: 'PCS',
      specs: { material: 'SS304' },
      currentVersionId: SKU_VER_ID,
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity)
    productRepo.findOne.mockResolvedValue({
      id: PRODUCT_ID,
      spuCode: 'SPU-VALVE',
      nameI18n: { en: 'Ball Valve' },
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity)
    siteProductRepo.findOne.mockResolvedValue({
      siteId: SITE_A_ID,
      productId: PRODUCT_ID,
      isPublished: true,
    } as PimSiteProductEntity)
    skuVersionRepo.findOne.mockResolvedValue({
      id: SKU_VER_ID,
      skuCodeSnapshot: 'VALVE-304',
      nameI18nSnapshot: { en: 'Ball Valve DN50' },
      unitSnapshot: 'PCS',
      specSnapshot: { material: 'SS304', dn: 50 },
    } as unknown as PimSkuVersionEntity)

    // 模拟通知派发抛错，验证主事务依然成功返回
    notificationService.dispatchNotification.mockRejectedValue(new Error('WeCom 网络超时'))

    const result = await service.intake({
      siteId: SITE_A_ID,
      sourceType: CRM_INQUIRY_SOURCE.FORM,
      fullName: 'Bob Buyer',
      email: 'bob@newbuyer.com',
      companyName: 'New Buyer Co',
      items: [
        { skuId: SKU_ID, quantity: 5 },
        { customRequirement: 'OEM 激光打标需求' },
      ],
      firstTouch: { utmSource: 'google', gclid: 'gclid-1' },
      submitTouch: { landingUrl: 'https://site-a.com/valve' },
    })

    expect(result.deduplicated).toBe(false)
    expect(result.inquiryNo).toMatch(/^INQ-/)
    expect(txItemRepo.save).toHaveBeenCalledTimes(1)
    const savedItems = txItemRepo.save.mock.calls[0][0] as unknown as CrmInquiryItemEntity[]
    expect(savedItems[0].skuVersionId).toBe(SKU_VER_ID)
    expect(savedItems[0].specSnapshot).toEqual({ material: 'SS304', dn: 50 })
    expect(savedItems[1].skuVersionId).toBeNull()
    expect(savedItems[1].customRequirement).toBe('OEM 激光打标需求')
    expect(txTodoRepo.save).toHaveBeenCalledTimes(1)
  })

  it('跨站命中已有其他负责人客户时应隔离跨站明细并转入 CROSS_SITE_CONFLICT 待裁决', async () => {
    siteRepo.findOne.mockResolvedValue({
      id: SITE_B_ID,
      status: CMS_SITE_STATUS.ACTIVE,
    } as CmsSiteEntity)

    txIdentityRepo.find.mockResolvedValue([
      {
        id: 'id-1',
        contactId: 'contact-1',
        identityType: 1,
        identityValue: 'alice@acme.com',
        isSharedMailbox: false,
      } as CrmContactIdentityEntity,
    ])
    txContactRepo.findOne.mockResolvedValue({
      id: 'contact-1',
      accountId: 'account-1',
      fullName: 'Alice',
    } as CrmContactEntity)
    txAccountRepo.findOne.mockResolvedValue({
      id: 'account-1',
      companyName: 'Acme Corp',
      primarySiteId: SITE_A_ID,
      ownerId: OWNER_A_ID,
      status: CRM_ACCOUNT_STATUS.ACTIVE,
    } as CrmAccountEntity)

    routingService.resolveRouting.mockResolvedValue({
      assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
      ownerId: OWNER_B_ID,
      ruleId: 'rule-b',
      routingMode: 1,
      reason: 'B站规则命中销售B',
    })

    const result = await service.submitPublicInquiry({
      siteId: SITE_B_ID,
      fullName: 'Alice',
      email: 'alice@acme.com',
      messageBody: 'Cross site inquiry',
    })

    expect(result.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.DISPUTED)
    expect(txReviewRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewType: CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT,
        candidateAccountIds: ['account-1'],
        candidateContactIds: ['contact-1'],
      }),
    )

    const savedInq = txInquiryRepo.save.mock.calls[0][0] as CrmInquiryEntity
    // 跨站撞单未裁决前不得把跨站客户/负责人绑定到低权限可见的询盘主表
    expect(savedInq.accountId).toBeNull()
    expect(savedInq.ownerId).toBeNull()
  })

  it('命中共享采购邮箱 info@ 且已有域名客户时应建 IDENTITY_AMBIGUITY 人工核对记录', async () => {
    txIdentityRepo.find
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'id-shared',
          contactId: 'contact-shared',
          identityType: 1,
          identityValue: 'info@acme.com',
          isSharedMailbox: true,
        } as CrmContactIdentityEntity,
      ])
    txAccountRepo.find.mockResolvedValue([
      { id: 'acc-1', emailDomain: 'acme.com' } as CrmAccountEntity,
    ])

    const result = await service.submitPublicInquiry({
      siteId: SITE_A_ID,
      fullName: 'Purchasing Team',
      email: 'info@acme.com',
      messageBody: 'Bulk RFQ',
    })

    expect(result.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.DISPUTED)
    expect(txReviewRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
      }),
    )
  })

  it('捕获异常校验失败应抛出 BusinessError 实例', async () => {
    siteRepo.findOne.mockResolvedValue(null)
    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        fullName: 'Test',
        email: 'test@buyer.com',
        messageBody: 'Hello',
      }),
    ).rejects.toBeInstanceOf(BusinessError)
  })

  it('海外买家提交英文/中文国家全名应自动归一化为 ISO 二位码，未知长国家名截断入库并在 attribution.countryName 完整保留', async () => {
    await service.submitPublicInquiry({
      siteId: SITE_A_ID,
      fullName: 'John Smith',
      email: 'john@usbuyer.com',
      countryCode: 'United States',
      messageBody: 'OEM drinkware inquiry',
    })
    const firstSaved = txInquiryRepo.save.mock.calls[0][0] as CrmInquiryEntity
    expect(firstSaved.countryCode).toBe('US')

    await service.submitPublicInquiry({
      siteId: SITE_A_ID,
      fullName: 'Maria',
      whatsapp: '+1234567890',
      countryCode: 'Saint Vincent and the Grenadines',
      messageBody: 'Fire backpack quote',
    })
    const secondSaved = txInquiryRepo.save.mock.calls[1][0] as CrmInquiryEntity
    expect(secondSaved.countryCode).toBe('SAINT VI')
    expect(secondSaved.sourceSnapshot.attribution).toEqual({
      countryName: 'Saint Vincent and the Grenadines',
    })
  })

  it('公开表单缺少联系方式或缺少需求内容时应拦截防空单刷接口', async () => {
    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        fullName: 'No Contact',
        messageBody: 'Hello',
      }),
    ).rejects.toBeInstanceOf(BusinessError)

    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        fullName: 'No Content',
        email: 'nocontent@buyer.com',
      }),
    ).rejects.toBeInstanceOf(BusinessError)
  })

  it('站点商品配置了 SKU 白名单时，非白名单 SKU 入单应被拦截', async () => {
    skuRepo.findOne.mockResolvedValue({
      id: SKU_ID,
      productId: PRODUCT_ID,
      skuCode: 'VALVE-304',
      status: PIM_SKU_STATUS.ACTIVE,
    } as unknown as PimSkuEntity)
    productRepo.findOne.mockResolvedValue({
      id: PRODUCT_ID,
      spuCode: 'SPU-VALVE',
      status: PIM_PRODUCT_STATUS.ACTIVE,
    } as unknown as PimProductEntity)
    siteProductRepo.findOne.mockResolvedValue({
      id: 'sp-1',
      siteId: SITE_A_ID,
      productId: PRODUCT_ID,
      isPublished: true,
    } as PimSiteProductEntity)
    siteProductSkuRepo.find.mockResolvedValue([
      { siteProductId: 'sp-1', skuId: 'other-allowed-sku-id' } as PimSiteProductSkuEntity,
    ])

    await expect(
      service.submitPublicInquiry({
        siteId: SITE_A_ID,
        fullName: 'Bob',
        email: 'bob@buyer.com',
        items: [{ skuId: SKU_ID, quantity: 5 }],
      }),
    ).rejects.toMatchObject({
      code: CrmErrorCode.INQUIRY_PRODUCT_INVALID.code,
    })
  })
})
