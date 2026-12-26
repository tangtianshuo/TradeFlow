import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { InquiryReplyMailDto } from './dto/inquiry.dto'
import { CrmInquiryService } from './inquiry.service'
import { saveDelivery } from '../../mail/delivery/quote-delivery'
import { MailMessageEntity } from '../../mail/entities/mail-message.entity'
import { MAIL_DELIVERY_STATUS } from '../../mail/mail.constants'
import type { NotificationService } from '../../notification/notification.service'
import { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../../order/order.constants'
import { CrmQuotePortService } from '../../order/quote/crm-quote-port.service'
import type { OrderQuoteService } from '../../order/quote/quote.service'
import type { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import type { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import type { UserEntity } from '../../system/entities/user.entity'
import type { PermissionService } from '../../system/permission.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import type { CrmContextEnsureService } from '../account/crm-context-ensure.service'
import { CrmMailPortRegistry, CrmQuotePortRegistry } from '../crm-ports.registry'
import {
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_OPPORTUNITY_STAGE,
} from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import type { CrmIntakeService } from '../intake/intake.service'
import type { CrmRoutingService } from '../routing/routing.service'

const SITE_ID = '00000000-0000-4000-8000-000000000201'
const INQUIRY_ID = '00000000-0000-4000-8000-000000000301'
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000401'
const CONTACT_ID = '00000000-0000-4000-8000-000000000501'
const OPP_ID = '00000000-0000-4000-8000-000000000601'
const USER_ID = '00000000-0000-4000-8000-000000000011'
const QUOTE_ID = '00000000-0000-4000-8000-000000000801'
const SKU_ID = '00000000-0000-4000-8000-000000000901'
const SKU_VER_ID = '00000000-0000-4000-8000-000000000902'

describe('CRM 单屏跟单指挥抽屉聚合动作与 CrmQuotePortService', () => {
  let inquiryService: CrmInquiryService
  let inquiryRepo: { findOne: jest.Mock<() => Promise<CrmInquiryEntity | null>> }
  let itemRepo: { find: jest.Mock<() => Promise<CrmInquiryItemEntity[]>> }
  let attachmentRepo: { find: jest.Mock<() => Promise<CrmInquiryAttachmentEntity[]>> }
  let oppRepo: {
    findOne: jest.Mock<() => Promise<CrmOpportunityEntity | null>>
    save: jest.Mock<(e: CrmOpportunityEntity) => Promise<CrmOpportunityEntity>>
  }
  let accountRepo: { findOne: jest.Mock<() => Promise<CrmAccountEntity | null>> }
  let reviewRepo: { findOne: jest.Mock<() => Promise<CrmMatchReviewEntity | null>> }
  let txLogRepo: {
    create: jest.Mock<(e: Partial<CrmActivityLogEntity>) => CrmActivityLogEntity>
    save: jest.Mock<(e: CrmActivityLogEntity) => Promise<CrmActivityLogEntity>>
  }
  let contextEnsureService: {
    ensureInquiryCrmContext: jest.Mock<CrmContextEnsureService['ensureInquiryCrmContext']>
  }
  let permissionService: {
    getUserPermissionCodes: jest.Mock<PermissionService['getUserPermissionCodes']>
  }
  let siteScopeService: {
    assertSiteAccess: jest.Mock<SiteScopeService['assertSiteAccess']>
    assertRecordAccess: jest.Mock<SiteScopeService['assertRecordAccess']>
  }
  let mailPortRegistry: CrmMailPortRegistry
  let quotePortRegistry: CrmQuotePortRegistry

  function buildContext(overrides?: {
    primaryEmail?: string | null
    stage?: number
    sourceMailMessageId?: string | null
  }) {
    const inquiry = Object.assign(new CrmInquiryEntity(), {
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261225-0001',
      siteId: SITE_ID,
      sourceType: 1,
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      opportunityId: OPP_ID,
      ownerId: USER_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      validityStatus: 1,
      locale: 'en',
      messageBody: 'Need 200 pcs emergency eyewash stations',
      sourceSnapshot: { projectTitle: 'Plant Safety Upgrade' },
      sourceMailMessageId: overrides?.sourceMailMessageId ?? null,
      receivedAt: new Date('2026-12-25T10:00:00Z'),
      customizationMeta: {
        customizationType: 'oem',
        estimatedQuantity: 200,
        customNotes: 'Custom stainless steel logo plate',
      },
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.READY,
      aiTriageTaskId: '00000000-0000-4000-8000-000000000999',
      aiTriageSnapshot: {
        analyzedAt: '2026-12-25T10:01:00Z',
        spamRisk: 'LOW',
        intentScore: 88,
        suggestedValidity: 1,
        validityReason: 'Valid industrial distributor',
        suggestedTier: CRM_CUSTOMER_TIER.A,
        suggestedTags: ['安防分销商', 'OEM定制'],
        buyerProfileSummary: 'North American industrial safety distributor',
        draftReplySubject: 'Re: Plant Safety Upgrade',
        draftReplyBodyHtml: '<p>Hello Buyer</p>',
      },
    })
    const account = Object.assign(new CrmAccountEntity(), {
      id: ACCOUNT_ID,
      accountNo: 'ACC-20261225-0001',
      companyName: 'Apex Safety Inc.',
      customerTier: CRM_CUSTOMER_TIER.A,
      tags: ['安防分销商'],
      industry: 'Industrial Safety',
      aiProfileSummary: 'North American safety distributor',
    })
    const contact = Object.assign(new CrmContactEntity(), {
      id: CONTACT_ID,
      accountId: ACCOUNT_ID,
      fullName: 'John Buyer',
      primaryEmail: overrides?.primaryEmail === undefined ? 'john@apexsafety.com' : overrides.primaryEmail,
    })
    const opportunity = Object.assign(new CrmOpportunityEntity(), {
      id: OPP_ID,
      oppNo: 'OPP-20261225-0001',
      accountId: ACCOUNT_ID,
      primaryContactId: CONTACT_ID,
      originSiteId: SITE_ID,
      ownerId: USER_ID,
      stage: overrides?.stage ?? CRM_OPPORTUNITY_STAGE.NEW,
    })
    return { inquiry, account, contact, opportunity }
  }

  beforeEach(() => {
    inquiryRepo = { findOne: jest.fn<() => Promise<CrmInquiryEntity | null>>().mockResolvedValue(null) }
    itemRepo = { find: jest.fn<() => Promise<CrmInquiryItemEntity[]>>().mockResolvedValue([]) }
    attachmentRepo = { find: jest.fn<() => Promise<CrmInquiryAttachmentEntity[]>>().mockResolvedValue([]) }
    oppRepo = {
      findOne: jest.fn<() => Promise<CrmOpportunityEntity | null>>().mockResolvedValue(null),
      save: jest.fn((e: CrmOpportunityEntity) => Promise.resolve(e)),
    }
    accountRepo = { findOne: jest.fn<() => Promise<CrmAccountEntity | null>>().mockResolvedValue(null) }
    reviewRepo = { findOne: jest.fn<() => Promise<CrmMatchReviewEntity | null>>().mockResolvedValue(null) }
    txLogRepo = {
      create: jest.fn((e: Partial<CrmActivityLogEntity>) => ({ id: 'log-1', ...e }) as CrmActivityLogEntity),
      save: jest.fn((e: CrmActivityLogEntity) => Promise.resolve(e)),
    }

    const repoMap = new Map<unknown, unknown>([
      [CrmInquiryEntity, inquiryRepo],
      [CrmOpportunityEntity, oppRepo],
      [CrmAccountEntity, accountRepo],
      [CrmActivityLogEntity, txLogRepo],
    ])
    const txManager = {
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as EntityManager
    const dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(txManager)),
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as DataSource

    siteScopeService = {
      assertSiteAccess: jest.fn<SiteScopeService['assertSiteAccess']>().mockResolvedValue(undefined),
      assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
    }
    permissionService = {
      getUserPermissionCodes: jest.fn<PermissionService['getUserPermissionCodes']>().mockResolvedValue([
        'crm:inquiry:query',
        'crm:inquiry:update',
        'crm:account:update',
        'mail:message:send',
        'order:quote:create',
        'order:quote:send',
      ]),
    }
    contextEnsureService = {
      ensureInquiryCrmContext: jest.fn<CrmContextEnsureService['ensureInquiryCrmContext']>(),
    }
    mailPortRegistry = new CrmMailPortRegistry()
    quotePortRegistry = new CrmQuotePortRegistry()

    inquiryService = new CrmInquiryService(
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      itemRepo as unknown as Repository<CrmInquiryItemEntity>,
      attachmentRepo as unknown as Repository<CrmInquiryAttachmentEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      {} as Repository<CrmTodoEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      {} as Repository<UserEntity>,
      dataSource,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
      {} as CrmIntakeService,
      {} as CrmRoutingService,
      {} as NotificationService,
      contextEnsureService as unknown as CrmContextEnsureService,
      mailPortRegistry,
      quotePortRegistry,
      accountRepo as unknown as Repository<CrmAccountEntity>,
    )
  })

  it('ensureAccountForInquiry 应委托 ensureInquiryCrmContext 并返回三元组 ID', async () => {
    const ctx = buildContext()
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)

    const res = await inquiryService.ensureAccountForInquiry(INQUIRY_ID, USER_ID, {
      preferredCompanyName: 'Apex Safety Inc.',
    })

    expect(contextEnsureService.ensureInquiryCrmContext).toHaveBeenCalledWith(
      INQUIRY_ID,
      USER_ID,
      { preferredCompanyName: 'Apex Safety Inc.' },
    )
    expect(res).toEqual({
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      opportunityId: OPP_ID,
    })
  })

  it('createQuoteDraftFromInquiry 应二次校验 order:quote:create，将标准 SKU 行与定制行转为草稿且重复点击幂等复用', async () => {
    const ctx = buildContext()
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)

    // 缺少 order:quote:create 时返回 403
    permissionService.getUserPermissionCodes.mockResolvedValueOnce(['crm:inquiry:update'])
    await expect(inquiryService.createQuoteDraftFromInquiry(INQUIRY_ID, USER_ID)).rejects.toMatchObject({
      status: 403,
    })

    // 装配真实 CrmQuotePortService 验证转换与复用逻辑
    const quoteOrderRepo = {
      findOne: jest.fn<() => Promise<OrderQuoteEntity | null>>().mockResolvedValueOnce(null),
      find: jest.fn<() => Promise<OrderQuoteEntity[]>>().mockResolvedValue([]),
    }
    const orderQuoteItemRepo = {
      find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    }
    const orderInquiryRepo = {
      findOne: jest.fn<() => Promise<CrmInquiryEntity | null>>().mockResolvedValue(ctx.inquiry),
    }
    const orderInquiryItemRepo = {
      find: jest.fn<() => Promise<CrmInquiryItemEntity[]>>().mockResolvedValue([
        Object.assign(new CrmInquiryItemEntity(), {
          id: 'item-std',
          inquiryId: INQUIRY_ID,
          skuId: SKU_ID,
          skuVersionId: SKU_VER_ID,
          skuCodeSnapshot: 'EW-100',
          productNameSnapshot: 'Wall-Mounted Eyewash',
          quantity: '50.0000',
          unit: 'pcs',
          customRequirement: null,
        }),
        Object.assign(new CrmInquiryItemEntity(), {
          id: 'item-oem',
          inquiryId: INQUIRY_ID,
          skuId: null,
          skuVersionId: null,
          skuCodeSnapshot: 'OEM-CUSTOM',
          productNameSnapshot: 'Custom Dust Cover',
          specSnapshot: { material: 'PVC' },
          quantity: '200.0000',
          unit: 'pcs',
          customRequirement: 'Yellow color with logo',
        }),
      ]),
    }
    const skuRepo = {
      findOne: jest.fn<() => Promise<PimSkuEntity | null>>().mockResolvedValue({
        id: SKU_ID,
        unit: 'pcs',
        moq: 10,
        referencePrice: '128.5000',
        currentVersionId: SKU_VER_ID,
      } as PimSkuEntity),
    }
    const skuVersionRepo = {
      findOne: jest.fn<() => Promise<PimSkuVersionEntity | null>>().mockResolvedValue({
        id: SKU_VER_ID,
        skuId: SKU_ID,
        skuCodeSnapshot: 'EW-100',
        nameI18nSnapshot: { en: 'Wall-Mounted Eyewash' },
        unitSnapshot: 'pcs',
        moqSnapshot: 10,
        referencePriceSnapshot: '125.0000',
        specSnapshot: { material: 'SS304' },
      } as unknown as PimSkuVersionEntity),
    }
    const createdQuoteVo = {
      id: QUOTE_ID,
      quoteGroupNo: 'QT-20261225-0001',
      versionNo: 1,
      opportunityId: OPP_ID,
      siteId: SITE_ID,
      status: ORDER_QUOTE_STATUS.DRAFT,
    }
    const orderQuoteService = {
      create: jest.fn<OrderQuoteService['create']>().mockResolvedValue(createdQuoteVo as never),
      getDetail: jest.fn<OrderQuoteService['getDetail']>().mockResolvedValue(createdQuoteVo as never),
      getPage: jest.fn<OrderQuoteService['getPage']>(),
      send: jest.fn<OrderQuoteService['send']>(),
    }

    const quotePortService = new CrmQuotePortService(
      quoteOrderRepo as unknown as Repository<OrderQuoteEntity>,
      orderQuoteItemRepo as never,
      orderInquiryRepo as unknown as Repository<CrmInquiryEntity>,
      orderInquiryItemRepo as unknown as Repository<CrmInquiryItemEntity>,
      skuRepo as unknown as Repository<PimSkuEntity>,
      skuVersionRepo as unknown as Repository<PimSkuVersionEntity>,
      orderQuoteService as unknown as OrderQuoteService,
    )
    quotePortRegistry.register(quotePortService)

    const firstDraft = await inquiryService.createQuoteDraftFromInquiry(INQUIRY_ID, USER_ID)
    expect(firstDraft).toMatchObject({ id: QUOTE_ID, quoteGroupNo: 'QT-20261225-0001' })
    expect(orderQuoteService.create).toHaveBeenCalledTimes(1)
    const createDto = orderQuoteService.create.mock.calls[0][0]
    expect(createDto.opportunityId).toBe(OPP_ID)
    expect(createDto.accountId).toBe(ACCOUNT_ID)
    expect(createDto.items).toHaveLength(2)
    expect(createDto.items[0]).toMatchObject({
      isCustom: false,
      skuId: SKU_ID,
      skuVersionId: SKU_VER_ID,
      quantity: 50,
      unitPrice: 125,
    })
    expect(createDto.items[1]).toMatchObject({
      isCustom: true,
      itemName: 'Custom Dust Cover',
      quantity: 200,
    })

    // 重复点击：发现已有未发送 DRAFT，直接复用返回而不重复创建
    quoteOrderRepo.findOne.mockResolvedValueOnce({
      id: QUOTE_ID,
      opportunityId: OPP_ID,
      siteId: SITE_ID,
      status: ORDER_QUOTE_STATUS.DRAFT,
      mailMessageId: null,
    } as OrderQuoteEntity)

    const secondDraft = await inquiryService.createQuoteDraftFromInquiry(INQUIRY_ID, USER_ID)
    expect(secondDraft).toMatchObject({ id: QUOTE_ID })
    expect(orderQuoteService.create).toHaveBeenCalledTimes(1)
    expect(orderQuoteService.getDetail).toHaveBeenCalledWith(QUOTE_ID, USER_ID)
  })

  it('无商品明细行的纯文本/OEM 询盘生成报价草稿时应自动合成 1 行 isCustom 明细', async () => {
    const ctx = buildContext()
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)

    const quotePortService = new CrmQuotePortService(
      { findOne: jest.fn<() => Promise<null>>().mockResolvedValue(null) } as never,
      { find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]) } as never,
      { findOne: jest.fn<() => Promise<CrmInquiryEntity>>().mockResolvedValue(ctx.inquiry) } as never,
      { find: jest.fn<() => Promise<CrmInquiryItemEntity[]>>().mockResolvedValue([]) } as never,
      { findOne: jest.fn<() => Promise<null>>().mockResolvedValue(null) } as never,
      { findOne: jest.fn<() => Promise<null>>().mockResolvedValue(null) } as never,
      {
        create: jest.fn((dto: unknown) => Promise.resolve({ id: QUOTE_ID, dto })),
      } as unknown as OrderQuoteService,
    )
    quotePortRegistry.register(quotePortService)

    const draft = (await inquiryService.createQuoteDraftFromInquiry(INQUIRY_ID, USER_ID)) as {
      id: string
      dto: { items: { isCustom: boolean, quantity: number, unit: string, itemName: string }[] }
    }
    expect(draft.dto.items).toHaveLength(1)
    expect(draft.dto.items[0]).toMatchObject({
      isCustom: true,
      quantity: 200,
      unit: 'pcs',
      itemName: 'Plant Safety Upgrade',
    })
  })

  it('replyInquiryMail 不附带报价（或附带已冻结 SENT 报价）时校验 mail:message:send、走一对一品牌发信并推进 NEW 商机至 QUALIFYING', async () => {
    const ctx = buildContext({ stage: CRM_OPPORTUNITY_STAGE.NEW })
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)
    oppRepo.findOne.mockResolvedValue(ctx.opportunity)

    // 联系人无邮箱时报错
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValueOnce(buildContext({ primaryEmail: null }))
    await expect(
      inquiryService.replyInquiryMail(INQUIRY_ID, { subject: 'Hi', bodyHtml: '<p>Hi</p>' }, USER_ID),
    ).rejects.toMatchObject({ code: CrmErrorCode.INQUIRY_RECIPIENT_EMAIL_MISSING.code })

    // 缺少 mail:message:send 时 403
    permissionService.getUserPermissionCodes.mockResolvedValueOnce(['crm:inquiry:update'])
    await expect(
      inquiryService.replyInquiryMail(INQUIRY_ID, { subject: 'Hi', bodyHtml: '<p>Hi</p>' }, USER_ID),
    ).rejects.toMatchObject({ status: 403 })

    // 邮件端口未注册时报错 INQUIRY_MAIL_PORT_UNAVAILABLE
    await expect(
      inquiryService.replyInquiryMail(INQUIRY_ID, { subject: 'Hi', bodyHtml: '<p>Hi</p>' }, USER_ID),
    ).rejects.toMatchObject({ code: CrmErrorCode.INQUIRY_MAIL_PORT_UNAVAILABLE.code })

    const enqueueOneToOneMail = jest
      .fn<() => Promise<{ mailMessageId: string, outboxTaskId: string }>>()
      .mockResolvedValue({ mailMessageId: 'mail-msg-1', outboxTaskId: 'outbox-1' })
    mailPortRegistry.register({
      checkSuppression: jest.fn(() => Promise.resolve({ suppressed: false })),
      enqueueOneToOneMail,
    })

    // 1. 普通不带报价回信
    const res1 = await inquiryService.replyInquiryMail(
      INQUIRY_ID,
      { subject: 'Re: Eyewash', bodyHtml: '<p>Thanks for your inquiry</p>' },
      USER_ID,
    )
    expect(res1).toEqual({
      mailMessageId: 'mail-msg-1',
      quoteSent: false,
      opportunityStage: CRM_OPPORTUNITY_STAGE.QUALIFYING,
    })
    expect(enqueueOneToOneMail).toHaveBeenCalledWith(
      expect.objectContaining({
        siteId: SITE_ID,
        accountId: ACCOUNT_ID,
        contactId: CONTACT_ID,
        opportunityId: OPP_ID,
        toEmail: 'john@apexsafety.com',
        subject: 'Re: Eyewash',
        bodyHtml: '<p>Thanks for your inquiry</p>',
      }),
      expect.anything(),
    )
    expect(oppRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ stage: CRM_OPPORTUNITY_STAGE.QUALIFYING }),
    )

    // 2. 附带已处于 SENT 冻结态的报价单：仅作为冻结 PDF 附件重发
    const sendQuoteFromInquiry = jest.fn<() => Promise<void>>()
    quotePortRegistry.register({
      listQuotesByOpportunity: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        {
          id: QUOTE_ID,
          quoteGroupNo: 'QT-20261225-0001',
          versionNo: 1,
          opportunityId: OPP_ID,
          siteId: SITE_ID,
          status: ORDER_QUOTE_STATUS.SENT,
          pdfStorageKey: 'private/order/quotes/site/q/frozen.pdf',
          pdfSha256: 'b'.repeat(64),
        },
      ]),
      createDraftFromInquiry: jest.fn<() => Promise<unknown>>(),
      sendQuoteFromInquiry,
    })

    const res2 = await inquiryService.replyInquiryMail(
      INQUIRY_ID,
      {
        subject: 'Resending Quotation PDF',
        bodyHtml: '<p>Attached again</p>',
        attachQuoteId: QUOTE_ID,
      },
      USER_ID,
    )
    expect(res2.quoteSent).toBe(false)
    expect(sendQuoteFromInquiry).not.toHaveBeenCalled()
    expect(enqueueOneToOneMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        attachmentStorageKey: 'private/order/quotes/site/q/frozen.pdf',
        attachmentSha256: 'b'.repeat(64),
        attachmentFileName: 'Quotation-QT-20261225-0001-v1.pdf',
      }),
      expect.anything(),
    )
  })

  it('replyInquiryMail 附带未发出 DRAFT/READY_TO_SEND 报价时校验 order:quote:send、委托自审直发，并在 SMTP 250 OK 后冻结报价且推进商机至 QUOTED', async () => {
    const ctx = buildContext({ stage: CRM_OPPORTUNITY_STAGE.QUALIFYING })
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)
    oppRepo.findOne.mockResolvedValue(ctx.opportunity)

    const sendQuoteFromInquiry = jest.fn<() => Promise<void>>().mockResolvedValue(undefined)
    quotePortRegistry.register({
      listQuotesByOpportunity: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        {
          id: QUOTE_ID,
          quoteGroupNo: 'QT-20261225-0002',
          versionNo: 1,
          opportunityId: OPP_ID,
          siteId: SITE_ID,
          status: ORDER_QUOTE_STATUS.DRAFT,
          pdfStorageKey: null,
        },
      ]),
      createDraftFromInquiry: jest.fn<() => Promise<unknown>>(),
      sendQuoteFromInquiry,
    })

    // 缺少 order:quote:send 权限时拒绝
    permissionService.getUserPermissionCodes.mockResolvedValueOnce(['crm:inquiry:update', 'mail:message:send'])
    const replyDto: InquiryReplyMailDto = {
      subject: 'Official Quotation QT-20261225-0002',
      bodyHtml: '<p>Please review our official offer.</p>',
      senderIdentityId: '00000000-0000-4000-8000-000000000777',
      attachQuoteId: QUOTE_ID,
    }
    await expect(inquiryService.replyInquiryMail(INQUIRY_ID, replyDto, USER_ID)).rejects.toMatchObject({
      status: 403,
    })
    expect(sendQuoteFromInquiry).not.toHaveBeenCalled()

    // 持有 order:quote:send 时自动带 autoApproveIfPermitted: true 委托报价模块发送
    const res = await inquiryService.replyInquiryMail(INQUIRY_ID, replyDto, USER_ID)
    expect(res.quoteSent).toBe(true)
    expect(sendQuoteFromInquiry).toHaveBeenCalledWith({
      quoteId: QUOTE_ID,
      recipientEmail: 'john@apexsafety.com',
      senderIdentityId: '00000000-0000-4000-8000-000000000777',
      subject: 'Official Quotation QT-20261225-0002',
      bodyHtml: '<p>Please review our official offer.</p>',
      autoApproveIfPermitted: true,
      userId: USER_ID,
    })

    // 验证 SMTP 250 OK 终态落库（saveDelivery）：冻结报价为 SENT 并推进商机至 QUOTED (2)
    const message = Object.assign(new MailMessageEntity(), {
      id: 'mail-quote-1',
      siteId: SITE_ID,
      deliveryStatus: MAIL_DELIVERY_STATUS.SMTP_ACCEPTED,
      routingEvidence: {
        recommendationTaskId: `quote:${QUOTE_ID}:v1`,
        accountId: ACCOUNT_ID,
        opportunityId: OPP_ID,
        replayNo: 1,
      },
    })
    const txUpdate = jest.fn<() => Promise<{ affected: number }>>().mockResolvedValue({ affected: 1 })
    const txMessages = {
      findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({
        id: 'mail-quote-1',
        deliveryStatus: MAIL_DELIVERY_STATUS.UNKNOWN,
        routingEvidence: message.routingEvidence,
      }),
      save: jest.fn((m: unknown) => Promise.resolve(m)),
    }
    const fakeMsgRepo = {
      target: MailMessageEntity,
      manager: {
        transaction: async (cb: (m: unknown) => Promise<void>) =>
          cb({
            getRepository: () => txMessages,
            update: txUpdate,
          }),
      },
    } as unknown as Repository<MailMessageEntity>

    await saveDelivery(fakeMsgRepo, message, MAIL_DELIVERY_STATUS.UNKNOWN, new Date('2026-12-25T12:00:00Z'))

    expect(txUpdate).toHaveBeenCalledWith(
      OrderQuoteEntity,
      expect.objectContaining({ mailMessageId: 'mail-quote-1' }),
      expect.objectContaining({ status: ORDER_QUOTE_STATUS.SENT }),
    )
    expect(txUpdate).toHaveBeenCalledWith(
      CrmOpportunityEntity,
      expect.objectContaining({ id: OPP_ID, originSiteId: SITE_ID }),
      { stage: CRM_OPPORTUNITY_STAGE.QUOTED },
    )
  })

  it('getDetail 应聚合返回 customizationMeta、AI 预审快照、客户画像摘要、邮件线程与商机报价列表', async () => {
    const ctx = buildContext()
    inquiryRepo.findOne.mockResolvedValue(ctx.inquiry)
    accountRepo.findOne.mockResolvedValue(ctx.account)
    mailPortRegistry.register({
      checkSuppression: jest.fn(() => Promise.resolve({ suppressed: false })),
      enqueueOneToOneMail: jest.fn<() => Promise<{ mailMessageId: string }>>(),
      listThreadsByOpportunity: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        {
          id: 'thread-1',
          siteId: SITE_ID,
          opportunityId: OPP_ID,
          subject: 'Re: Plant Safety Upgrade',
          lastMessageAt: new Date('2026-12-25T11:00:00Z'),
          messageCount: 1,
          messages: [],
        },
      ]) as never,
    })
    quotePortRegistry.register({
      listQuotesByOpportunity: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        { id: QUOTE_ID, quoteGroupNo: 'QT-20261225-0001', versionNo: 1, status: ORDER_QUOTE_STATUS.DRAFT },
      ]),
      createDraftFromInquiry: jest.fn<() => Promise<unknown>>(),
      sendQuoteFromInquiry: jest.fn<() => Promise<void>>(),
    })

    const detail = await inquiryService.getDetail(INQUIRY_ID, USER_ID)

    expect(detail.customizationMeta).toEqual(ctx.inquiry.customizationMeta)
    expect(detail.aiTriageStatus).toBe(CRM_AI_TRIAGE_STATUS.READY)
    expect(detail.aiTriageTaskId).toBe('00000000-0000-4000-8000-000000000999')
    expect(detail.aiTriageSnapshot).toMatchObject({ spamRisk: 'LOW', intentScore: 88 })
    expect(detail.accountSummary).toMatchObject({
      customerTier: CRM_CUSTOMER_TIER.A,
      tags: ['安防分销商'],
      industry: 'Industrial Safety',
      aiProfileSummary: 'North American safety distributor',
    })
    expect(detail.mailThreads).toHaveLength(1)
    expect(detail.quotes).toHaveLength(1)
  })

  it('入站邮件询盘（带 sourceMailMessageId）在 ensureAccountForInquiry、createQuoteDraftFromInquiry 与 replyInquiryMail 分支 B 发报价前均应先回填原 MailThread 上下文', async () => {
    const SOURCE_MAIL_ID = '00000000-0000-4000-8000-000000000701'
    const ctx = buildContext({ sourceMailMessageId: SOURCE_MAIL_ID })
    contextEnsureService.ensureInquiryCrmContext.mockResolvedValue(ctx)
    oppRepo.findOne.mockResolvedValue(ctx.opportunity)

    const callOrder: string[] = []
    const backfillThreadCrmContext = jest.fn<() => Promise<void>>().mockImplementation(() => {
      callOrder.push('backfillThreadCrmContext')
      return Promise.resolve()
    })
    mailPortRegistry.register({
      checkSuppression: jest.fn(() => Promise.resolve({ suppressed: false })),
      enqueueOneToOneMail: jest.fn<() => Promise<{ mailMessageId: string }>>(),
      backfillThreadCrmContext,
    })

    const createDraftFromInquiry = jest.fn<() => Promise<unknown>>().mockImplementation(() => {
      callOrder.push('createDraftFromInquiry')
      return Promise.resolve({ id: QUOTE_ID, quoteGroupNo: 'QT-20261225-0009' })
    })
    const sendQuoteFromInquiry = jest.fn<() => Promise<void>>().mockImplementation(() => {
      callOrder.push('sendQuoteFromInquiry')
      return Promise.resolve()
    })
    quotePortRegistry.register({
      listQuotesByOpportunity: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
        {
          id: QUOTE_ID,
          quoteGroupNo: 'QT-20261225-0009',
          versionNo: 1,
          opportunityId: OPP_ID,
          siteId: SITE_ID,
          status: ORDER_QUOTE_STATUS.DRAFT,
          pdfStorageKey: null,
        },
      ]),
      createDraftFromInquiry,
      sendQuoteFromInquiry,
    })

    const expectedBackfillInput = {
      mailMessageId: SOURCE_MAIL_ID,
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      opportunityId: OPP_ID,
      ownerId: USER_ID,
    }

    // 1. ensureAccountForInquiry 回填原入站线程
    await inquiryService.ensureAccountForInquiry(INQUIRY_ID, USER_ID)
    expect(backfillThreadCrmContext).toHaveBeenNthCalledWith(1, expectedBackfillInput, undefined)

    // 2. createQuoteDraftFromInquiry 在生成草稿前先回填原入站线程
    callOrder.length = 0
    await inquiryService.createQuoteDraftFromInquiry(INQUIRY_ID, USER_ID)
    expect(backfillThreadCrmContext).toHaveBeenNthCalledWith(2, expectedBackfillInput, undefined)
    expect(callOrder).toEqual(['backfillThreadCrmContext', 'createDraftFromInquiry'])

    // 3. replyInquiryMail 分支 B（附带 DRAFT 报价）在委托 sendQuoteFromInquiry 之前先回填原入站线程
    callOrder.length = 0
    await inquiryService.replyInquiryMail(
      INQUIRY_ID,
      {
        subject: 'Re: Inbound Mail Quotation',
        bodyHtml: '<p>Quotation attached.</p>',
        attachQuoteId: QUOTE_ID,
      },
      USER_ID,
    )
    expect(backfillThreadCrmContext).toHaveBeenNthCalledWith(3, expectedBackfillInput, undefined)
    expect(callOrder).toEqual(['backfillThreadCrmContext', 'sendQuoteFromInquiry'])
  })
})
