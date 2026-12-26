import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { QuotePdfRenderer } from './quote-pdf.renderer'
import { OrderQuoteService } from './quote.service'
import type { StorageService } from '../../../common/storage/storage.interface'
import type { CrmMailPortRegistry } from '../../crm/crm-ports.registry'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderBuyerConfirmationEntity } from '../entities/order-buyer-confirmation.entity'
import { OrderQuoteApprovalEntity } from '../entities/order-quote-approval.entity'
import { OrderQuoteItemEntity } from '../entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import {
  ORDER_CONFIRMATION_REVIEW_STATUS,
  ORDER_QUOTE_APPROVAL_STATUS,
  ORDER_QUOTE_STATUS,
} from '../order.constants'
import type { QuoteSaveDto } from './dto/quote.dto'

const USER_ID = '00000000-0000-4000-8000-000000000011'
const MANAGER_ID = '00000000-0000-4000-8000-000000000001'
const SITE_ID = '00000000-0000-4000-8000-000000000201'
const OPP_ID = '00000000-0000-4000-8000-000000000401'
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000601'
const QUOTE_ID = '00000000-0000-4000-8000-000000000801'
const SKU_ID = '00000000-0000-4000-8000-000000000901'
const SKU_VERSION_ID = '00000000-0000-4000-8000-000000000902'

function buildQuote(overrides: Partial<OrderQuoteEntity> = {}): OrderQuoteEntity {
  const quote = new OrderQuoteEntity()
  quote.id = QUOTE_ID
  quote.quoteGroupNo = 'QT-20261211-AAAAAA'
  quote.versionNo = 1
  quote.opportunityId = OPP_ID
  quote.siteId = SITE_ID
  quote.accountId = ACCOUNT_ID
  quote.ownerId = USER_ID
  quote.incoterm = 'FOB'
  quote.namedPlace = 'Shanghai'
  quote.paymentTerms = 'T/T 30/70'
  quote.leadTimeDays = 30
  quote.validUntil = new Date('2027-12-31T00:00:00Z')
  quote.currency = 'USD'
  quote.freightAmount = '100.00'
  quote.sampleFee = '0.00'
  quote.totalAmount = '1100.00'
  quote.estimatedMarginRate = null
  quote.status = ORDER_QUOTE_STATUS.DRAFT
  quote.pdfStorageKey = null
  quote.pdfSha256 = null
  quote.mailMessageId = null
  quote.sentAt = null
  quote.frozenAt = null
  quote.createTime = new Date('2026-12-11T00:00:00Z')
  quote.updateTime = new Date('2026-12-11T00:00:00Z')
  return Object.assign(quote, overrides)
}

function buildSaveDto(overrides: Partial<QuoteSaveDto> = {}): QuoteSaveDto {
  return {
    opportunityId: OPP_ID,
    siteId: SITE_ID,
    accountId: ACCOUNT_ID,
    incoterm: 'FOB',
    namedPlace: 'Shanghai',
    paymentTerms: 'T/T 30/70',
    leadTimeDays: 30,
    validUntil: Date.parse('2027-12-31T00:00:00Z'),
    currency: 'USD',
    freightAmount: 100,
    sampleFee: 0,
    items: [
      {
        isCustom: true,
        itemName: 'OEM 定制杯',
        unit: 'PCS',
        moq: 1000,
        quantity: 1000,
        unitPrice: 1,
      },
    ],
    ...overrides,
  }
}

/** 事务管理器：按实体类映射到测试事务仓储 */
function buildTxManager(repoMap: Map<unknown, unknown>): EntityManager {
  return {
    getRepository: (entity: unknown) => {
      const repo = repoMap.get(entity)
      if (!repo) {
        throw new Error('未预期的实体仓储请求')
      }
      return repo
    },
  } as unknown as EntityManager
}

function buildNameResolver() {
  return {
    loadMaps: jest.fn<() => Promise<unknown>>().mockResolvedValue({
      siteNames: new Map([[SITE_ID, '演示站']]),
      companyNames: new Map([[ACCOUNT_ID, '买家公司']]),
      contactNames: new Map(),
      oppNos: new Map([[OPP_ID, 'OPP-1']]),
      userNames: new Map([[USER_ID, '销售甲'], [MANAGER_ID, '主管']]),
    }),
  }
}

type ServiceHarness = ReturnType<typeof buildHarness>

function buildHarness() {
  const quoteRepo = {
    findOne: jest.fn<() => Promise<unknown>>(),
    find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    save: jest.fn((entity: unknown) => Promise.resolve(entity as OrderQuoteEntity)),
    createQueryBuilder: jest.fn(),
  }
  const quoteItemRepo = {
    find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    create: jest.fn((data: Partial<OrderQuoteItemEntity>) => Object.assign(new OrderQuoteItemEntity(), data)),
    save: jest.fn<(e: unknown) => Promise<unknown>>(),
    delete: jest.fn<() => Promise<unknown>>(),
  }
  const approvalRepo = {
    findOne: jest.fn<() => Promise<unknown>>(),
    find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    save: jest.fn<(e: unknown) => Promise<unknown>>(),
    create: jest.fn((data: Partial<OrderQuoteApprovalEntity>) => Object.assign(new OrderQuoteApprovalEntity(), data)),
  }
  const confirmationRepo = {
    findOne: jest.fn<() => Promise<unknown>>(),
    find: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    save: jest.fn((entity: object) => Promise.resolve(Object.assign(entity, { id: 'conf-1', createTime: new Date() }))),
    create: jest.fn((data: Partial<OrderBuyerConfirmationEntity>) => Object.assign(new OrderBuyerConfirmationEntity(), data)),
  }
  const skuVersionRepo = { findOne: jest.fn<() => Promise<unknown>>() }
  const accountRepo = {
    findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({ id: ACCOUNT_ID, companyName: '买家公司' }),
  }

  const txQuoteRepo = {

    create: jest.fn((data: Partial<OrderQuoteEntity>) => Object.assign(new OrderQuoteEntity(), data)),
    save: jest.fn((entity: unknown) => Promise.resolve(entity as OrderQuoteEntity)),
    findOne: quoteRepo.findOne,
  }
  const txItemRepo = {
    create: jest.fn((data: Partial<OrderQuoteItemEntity>) => Object.assign(new OrderQuoteItemEntity(), data)),
    save: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    delete: jest.fn<() => Promise<unknown>>(),
  }
  const txApprovalRepo = {
    create: jest.fn((data: Partial<OrderQuoteApprovalEntity>) => Object.assign(new OrderQuoteApprovalEntity(), data)),
    save: jest.fn((entity: unknown) => Promise.resolve(entity as OrderQuoteApprovalEntity)),
  }

  const txManagerMap = new Map<unknown, unknown>([
    [OrderQuoteEntity, txQuoteRepo],
    [OrderQuoteItemEntity, txItemRepo],
    [OrderQuoteApprovalEntity, txApprovalRepo],
    [PimSkuVersionEntity, { findOne: skuVersionRepo.findOne }],
    [OrderSalesOrderEntity, { findOne: jest.fn<() => Promise<unknown>>().mockResolvedValue(null) }],
  ])
  const txManager = buildTxManager(txManagerMap)
  const dataSource = {
    transaction: jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) => cb(txManager)),
    getRepository: (entity: unknown) => {
      const repo = txManagerMap.get(entity)
      if (!repo) {
        throw new Error('未预期的实体仓储请求')
      }
      return repo
    },
  }

  const siteScopeService = {
    assertSiteAccess: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    assertRecordAccess: jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    getScopeContext: jest.fn<() => Promise<unknown>>().mockResolvedValue({
      hasValidScope: true,
      isAllScope: true,
      allowedSiteIds: 'ALL',
      teamUserIds: 'ALL',
      effectiveScope: 0,
    }),
  }
  const storageService = {
    deleteObject: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    exists: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
    putObject: jest.fn<() => Promise<unknown>>().mockResolvedValue({ key: 'k', size: 1, isPublic: false }),
  }
  const renderer = {
    render: jest.fn<() => Promise<{ buffer: Buffer, sha256: string }>>().mockResolvedValue({ buffer: Buffer.from('%PDF-fake'), sha256: 'a'.repeat(64) }),
  }
  const verifyBuyerReply = jest.fn<() => Promise<boolean>>().mockResolvedValue(true)
  const mailPortRegistry = { hasPort: jest.fn().mockReturnValue(false), getPort: () => ({ verifyBuyerReply }) }
  const outboxService = { enqueue: jest.fn(() => Promise.resolve({ task: { id: 'outbox-1' }, deduplicated: false })) }
  const permissionService = {
    getUserPermissionCodes: jest.fn<() => Promise<string[]>>().mockResolvedValue([]),
  }

  const service = new OrderQuoteService(
    quoteRepo as unknown as Repository<OrderQuoteEntity>,
    quoteItemRepo as unknown as Repository<OrderQuoteItemEntity>,
    approvalRepo as unknown as Repository<OrderQuoteApprovalEntity>,
    confirmationRepo as unknown as Repository<OrderBuyerConfirmationEntity>,
    skuVersionRepo as unknown as Repository<PimSkuVersionEntity>,
    accountRepo as unknown as Repository<CrmAccountEntity>,
    dataSource as unknown as DataSource,
    siteScopeService as unknown as SiteScopeService,
    buildNameResolver() as never,
    renderer as unknown as QuotePdfRenderer,
    mailPortRegistry as unknown as CrmMailPortRegistry,
    outboxService as never,
    storageService as unknown as StorageService,
    permissionService as never,
  )

  return {
    service,
    quoteRepo,
    quoteItemRepo,
    approvalRepo,
    confirmationRepo,
    skuVersionRepo,
    accountRepo,
    txQuoteRepo,
    txItemRepo,
    txApprovalRepo,
    dataSource,
    siteScopeService,
    storageService,
    renderer,
    mailPortRegistry,
    outboxService,
    permissionService,
  }
}

describe('OrderQuoteService 多版本报价与冻结派生', () => {
  let h: ServiceHarness

  beforeEach(() => {
    h = buildHarness()
  })

  it('修改已正式发出的报价未声明派生新版本时直接拒绝（版本冻结不可变）', async () => {
    const frozen = buildQuote({ status: ORDER_QUOTE_STATUS.SENT })
    h.quoteRepo.findOne.mockResolvedValue(frozen)

    await expect(h.service.update(QUOTE_ID, buildSaveDto(), USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_FROZEN_IMMUTABLE.code,
    })
    expect(h.dataSource.transaction).not.toHaveBeenCalled()
  })

  it('修改已发出报价并声明派生新版本时：旧版置为已替代，新版版本号 + 1 并回到草稿态', async () => {
    const sent = buildQuote({ status: ORDER_QUOTE_STATUS.SENT })
    h.quoteRepo.findOne.mockResolvedValue(sent)
    h.quoteRepo.createQueryBuilder.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawOne: jest.fn<() => Promise<unknown>>().mockResolvedValue({ max: 3 }),
    })

    const result = await h.service.update(QUOTE_ID, buildSaveDto({ createNewVersion: true }), USER_ID)

    expect(sent.status).toBe(ORDER_QUOTE_STATUS.SUPERSEDED)
    expect(h.txQuoteRepo.save).toHaveBeenCalledWith(sent)
    const createdNew = h.txQuoteRepo.create.mock.calls
      .map(call => call[0])
      .find(data => data.versionNo !== undefined)
    expect(createdNew?.versionNo).toBe(4)
    expect(createdNew?.status).toBe(ORDER_QUOTE_STATUS.DRAFT)
    expect(createdNew?.quoteGroupNo).toBe(sent.quoteGroupNo)
    expect(createdNew?.sentAt).toBeNull()
    expect(createdNew?.pdfStorageKey).toBeNull()
    expect(result.quoteGroupNo).toBe(sent.quoteGroupNo)
  })

  it('草稿报价行金额与整单合计按数量×单价+运费+打样费计算', async () => {
    const created: OrderQuoteEntity[] = []
    h.txQuoteRepo.save.mockImplementation((entity: OrderQuoteEntity) => {
      created.push(entity)
      return Promise.resolve(Object.assign(entity, { id: QUOTE_ID }))
    })
    // create 成功后回读详情：findOne 直接返回事务中保存的实体
    h.quoteRepo.findOne.mockImplementation(() => Promise.resolve(created[0] ?? null))

    await h.service.create(
      buildSaveDto({
        freightAmount: 100,
        sampleFee: 50,
        items: [
          { isCustom: true, itemName: '杯子', unit: 'PCS', moq: 10, quantity: 100, unitPrice: 2.5 },
        ],
      }),
      USER_ID,
    )

    expect(created[0]?.totalAmount).toBe('400.00')
    const savedItems = h.quoteItemRepo.create.mock.calls.map(call => call[0])
    expect(savedItems[0]?.lineAmount).toBe('250.00')
    expect(savedItems[0]?.quantity).toBe('100.0000')
    expect(savedItems[0]?.unitPrice).toBe('2.5000')
  })

  it('标准 SKU 行缺少版本绑定时报明细行不合法错误', async () => {
    h.quoteRepo.findOne.mockResolvedValue(null)

    await expect(h.service.create(
      buildSaveDto({
        items: [
          { isCustom: false, skuId: SKU_ID, itemName: '标准品', unit: 'PCS', moq: 1, quantity: 1, unitPrice: 1 },
        ],
      }),
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.QUOTE_ITEM_INVALID.code })
  })

  it('标准 SKU 行保存时冻结 SKU 版本编码与规格快照', async () => {
    let savedQuote: OrderQuoteEntity | null = null
    h.txQuoteRepo.save.mockImplementation((entity: OrderQuoteEntity) => {
      savedQuote = Object.assign(entity, { id: QUOTE_ID })
      return Promise.resolve(savedQuote)
    })
    h.quoteRepo.findOne.mockImplementation(() => Promise.resolve(savedQuote))
    h.skuVersionRepo.findOne.mockResolvedValue({
      id: SKU_VERSION_ID,
      skuId: SKU_ID,
      skuCodeSnapshot: 'SKU-001',
      specSnapshot: { color: 'red' },
      unitSnapshot: 'PCS',
      moqSnapshot: 500,
    })

    await h.service.create(
      buildSaveDto({
        items: [
          {
            isCustom: false,
            skuId: SKU_ID,
            skuVersionId: SKU_VERSION_ID,
            itemName: '标准品',
            unit: 'PCS',
            moq: 1,
            quantity: 10,
            unitPrice: 5,
          },
        ],
      }),
      USER_ID,
    )

    const savedItems = h.quoteItemRepo.create.mock.calls.map(call => call[0])
    expect(savedItems[0]?.skuCodeSnapshot).toBe('SKU-001')
    expect(savedItems[0]?.specSnapshot).toEqual({ color: 'red' })
    expect(savedItems[0]?.skuVersionId).toBe(SKU_VERSION_ID)
  })

  it('版本快照与 SKU 不匹配时报明细行不合法错误', async () => {
    h.quoteRepo.findOne.mockResolvedValue(null)
    h.skuVersionRepo.findOne.mockResolvedValue({ id: SKU_VERSION_ID, skuId: '另一个SKU' })

    await expect(h.service.create(
      buildSaveDto({
        items: [
          {
            isCustom: false,
            skuId: SKU_ID,
            skuVersionId: SKU_VERSION_ID,
            itemName: '标准品',
            unit: 'PCS',
            moq: 1,
            quantity: 1,
            unitPrice: 1,
          },
        ],
      }),
      USER_ID,
    )).rejects.toMatchObject({ code: OrderErrorCode.QUOTE_ITEM_INVALID.code })
  })
})

describe('OrderQuoteService 异常审批与发送冻结', () => {
  let h: ServiceHarness

  beforeEach(() => {
    h = buildHarness()
  })

  it.each(['MAIL', 'OFFLINE'] as const)('%s 按当前版本毛利率拦截，不复用历史审批', async (channel) => {
    const draft = buildQuote({ estimatedMarginRate: '0.1499', pdfStorageKey: 'draft.pdf' })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.approvalRepo.findOne.mockResolvedValue({ status: ORDER_QUOTE_APPROVAL_STATUS.APPROVED })
    h.mailPortRegistry.hasPort.mockReturnValue(true)
    await expect(h.service.send(QUOTE_ID, { channel, recipientEmail: 'buyer@example.com' }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED.code,
    })
    expect(h.outboxService.enqueue).not.toHaveBeenCalled()
    draft.estimatedMarginRate = '0.1500'
    await h.service.send(QUOTE_ID, { channel, recipientEmail: 'buyer@example.com' }, USER_ID)
    expect(h.outboxService.enqueue).toHaveBeenCalledTimes(channel === 'MAIL' ? 1 : 0)
  })

  it('修改草稿清除附件，送审后须派生，冻结 PDF 不允许覆盖', async () => {
    const draft = buildQuote({ pdfStorageKey: 'draft.pdf', pdfSha256: 'old' })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    await h.service.update(QUOTE_ID, buildSaveDto(), USER_ID)
    expect(draft.pdfStorageKey).toBeNull()
    expect(draft.pdfSha256).toBeNull()
    draft.status = ORDER_QUOTE_STATUS.READY_TO_SEND
    await expect(h.service.update(QUOTE_ID, buildSaveDto(), USER_ID)).rejects.toThrow()
    draft.status = ORDER_QUOTE_STATUS.SENT
    await expect(h.service.generatePdf(QUOTE_ID, {}, USER_ID)).rejects.toThrow()
    expect(h.storageService.putObject).not.toHaveBeenCalled()
  })

  it('低毛利率草稿未经审批直接发送时抛审批必要错误', async () => {
    const draft = buildQuote({ estimatedMarginRate: '0.0800' })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.approvalRepo.findOne.mockResolvedValue(null)

    await expect(h.service.send(QUOTE_ID, { channel: 'OFFLINE' }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED.code,
    })
    expect(draft.status).toBe(ORDER_QUOTE_STATUS.DRAFT)
  })

  it('审批通过的草稿发送成功：状态置已正式发出并冻结（无 PDF 时先补生成）', async () => {
    const draft = buildQuote({ status: ORDER_QUOTE_STATUS.READY_TO_SEND, estimatedMarginRate: '0.0800' })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.approvalRepo.findOne.mockResolvedValue({ id: 'ap-1', status: ORDER_QUOTE_APPROVAL_STATUS.APPROVED })

    await h.service.send(QUOTE_ID, { channel: 'OFFLINE', offlineProofNote: '顺丰签收回执' }, USER_ID)

    expect(h.renderer.render).toHaveBeenCalled()
    expect(h.storageService.putObject).toHaveBeenCalledWith(
      expect.stringContaining('private/order/quotes/'),
      expect.any(Buffer),
      { contentType: 'application/pdf' },
    )
    expect(draft.status).toBe(ORDER_QUOTE_STATUS.SENT)
    expect(draft.sentAt).toBeInstanceOf(Date)
    expect(draft.frozenAt).toBeInstanceOf(Date)
    expect(draft.pdfSha256).toBe('a'.repeat(64))
  })

  it('待审批状态禁止发送', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.PENDING_APPROVAL }))

    await expect(h.service.send(QUOTE_ID, { channel: 'OFFLINE' }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED.code,
    })
  })

  it('Mail 通道在邮件发送能力未接入时显式拒绝并提示走线下补录', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote())
    h.mailPortRegistry.hasPort.mockReturnValue(false)

    await expect(h.service.send(QUOTE_ID, { channel: 'MAIL', recipientEmail: 'buyer@example.com' }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE.code,
    })
  })

  it('MAIL 通道发送应入队异步投递任务且不立即冻结版本', async () => {
    const draft = buildQuote({ pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf' })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.mailPortRegistry.hasPort.mockReturnValue(true)

    await h.service.send(QUOTE_ID, { channel: 'MAIL', recipientEmail: 'buyer@example.com', subject: '报价' }, USER_ID)

    expect(h.outboxService.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      taskType: 'order.quote.mail_send',
      isOutbound: true,
      payload: expect.objectContaining({
        quoteId: QUOTE_ID,
        recipientEmail: 'buyer@example.com',
        subject: '报价',
      }),
    }))
    // SMTP 接受前版本保持未冻结：不发即不冻结
    expect(draft.status).not.toBe(ORDER_QUOTE_STATUS.SENT)
    expect(draft.frozenAt).toBeNull()
  })

  it('MAIL 通道缺收件邮箱时拒绝入队', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote())
    h.mailPortRegistry.hasPort.mockReturnValue(true)

    await expect(h.service.send(QUOTE_ID, { channel: 'MAIL' }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE.code,
    })
    expect(h.outboxService.enqueue).not.toHaveBeenCalled()
  })

  it('提交异常审批后报价进入待审批并落待批审批单', async () => {
    const draft = buildQuote({ estimatedMarginRate: '0.1000' })
    h.quoteRepo.findOne.mockResolvedValue(draft)

    await h.service.submitApproval(QUOTE_ID, { triggerReason: '客户要求超长账期' }, USER_ID)

    const createdApproval = h.txApprovalRepo.create.mock.calls
      .map(call => call[0])[0]
    expect(createdApproval?.status).toBe(ORDER_QUOTE_APPROVAL_STATUS.PENDING)
    expect(createdApproval?.triggerReason).toBe('客户要求超长账期')
    expect(draft.status).toBe(ORDER_QUOTE_STATUS.PENDING_APPROVAL)
    expect(h.txQuoteRepo.save).toHaveBeenCalledWith(draft)
  })

  it('主管审批通过后报价进入待发送、审批单落审批人与决定时间', async () => {
    const pending = buildQuote({ status: ORDER_QUOTE_STATUS.PENDING_APPROVAL })
    h.quoteRepo.findOne.mockResolvedValue(pending)
    const pendingApproval = Object.assign(new OrderQuoteApprovalEntity(), {
      quoteId: QUOTE_ID,
      status: ORDER_QUOTE_APPROVAL_STATUS.PENDING,
    })
    h.approvalRepo.findOne.mockResolvedValue(pendingApproval)

    await h.service.approve(QUOTE_ID, { approved: true, comment: '同意' }, MANAGER_ID)

    expect(pendingApproval.approverId).toBe(MANAGER_ID)
    expect(pendingApproval.status).toBe(ORDER_QUOTE_APPROVAL_STATUS.APPROVED)
    expect(pendingApproval.decidedAt).toBeInstanceOf(Date)
    expect(pending.status).toBe(ORDER_QUOTE_STATUS.READY_TO_SEND)
  })

  it('主管驳回后报价退回草稿态', async () => {
    const pending = buildQuote({ status: ORDER_QUOTE_STATUS.PENDING_APPROVAL })
    h.quoteRepo.findOne.mockResolvedValue(pending)
    const pendingApproval = Object.assign(new OrderQuoteApprovalEntity(), {
      quoteId: QUOTE_ID,
      status: ORDER_QUOTE_APPROVAL_STATUS.PENDING,
    })
    h.approvalRepo.findOne.mockResolvedValue(pendingApproval)

    await h.service.approve(QUOTE_ID, { approved: false }, MANAGER_ID)

    expect(pendingApproval.status).toBe(ORDER_QUOTE_APPROVAL_STATUS.REJECTED)
    expect(pending.status).toBe(ORDER_QUOTE_STATUS.DRAFT)
  })

  it('单人模式低毛利草稿传 autoApproveIfPermitted=true 且持有 order:quote:approve 时自动落自审通过记录并入队发送自定义正文', async () => {
    const draft = buildQuote({
      status: ORDER_QUOTE_STATUS.DRAFT,
      estimatedMarginRate: '0.0800',
      pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf',
    })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.mailPortRegistry.hasPort.mockReturnValue(true)
    h.permissionService.getUserPermissionCodes.mockResolvedValue(['order:quote:send', 'order:quote:approve'])

    await h.service.send(
      QUOTE_ID,
      {
        channel: 'MAIL',
        recipientEmail: 'buyer@example.com',
        subject: 'Custom Subject',
        bodyHtml: '<p>Custom Body From Cockpit</p>',
        autoApproveIfPermitted: true,
      },
      USER_ID,
    )

    const createdApproval = h.txApprovalRepo.create.mock.calls.map(call => call[0])[0]
    expect(createdApproval).toMatchObject({
      quoteId: QUOTE_ID,
      status: ORDER_QUOTE_APPROVAL_STATUS.APPROVED,
      approverId: USER_ID,
      triggerReason: '单人模式发送报价自动提审',
      comment: '单人持审批权限合并自审通过',
    })
    expect(createdApproval?.decidedAt).toBeInstanceOf(Date)
    expect(draft.status).toBe(ORDER_QUOTE_STATUS.READY_TO_SEND)
    expect(h.outboxService.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      taskType: 'order.quote.mail_send',
      payload: expect.objectContaining({
        quoteId: QUOTE_ID,
        recipientEmail: 'buyer@example.com',
        subject: 'Custom Subject',
        bodyHtml: '<p>Custom Body From Cockpit</p>',
      }),
    }))
  })

  it('单人模式低毛利草稿传 autoApproveIfPermitted=true 但缺少 order:quote:approve 时仍抛 QUOTE_APPROVAL_REQUIRED', async () => {
    const draft = buildQuote({
      status: ORDER_QUOTE_STATUS.DRAFT,
      estimatedMarginRate: '0.0800',
      pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf',
    })
    h.quoteRepo.findOne.mockResolvedValue(draft)
    h.mailPortRegistry.hasPort.mockReturnValue(true)
    h.permissionService.getUserPermissionCodes.mockResolvedValue(['order:quote:send'])

    await expect(
      h.service.send(
        QUOTE_ID,
        {
          channel: 'MAIL',
          recipientEmail: 'buyer@example.com',
          autoApproveIfPermitted: true,
        },
        USER_ID,
      ),
    ).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED.code,
    })
    expect(h.txApprovalRepo.save).not.toHaveBeenCalled()
    expect(h.outboxService.enqueue).not.toHaveBeenCalled()
  })

  it('单人模式自审加锁后若报价已被并发推进至 SENT 或毛利率不再触发审批，不再落重复审批单', async () => {
    const staleDraft = buildQuote({
      status: ORDER_QUOTE_STATUS.DRAFT,
      estimatedMarginRate: '0.0800',
      pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf',
    })
    const alreadySent = buildQuote({
      status: ORDER_QUOTE_STATUS.SENT,
      estimatedMarginRate: '0.0800',
      pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf',
    })
    h.quoteRepo.findOne
      .mockResolvedValueOnce(staleDraft)
      .mockResolvedValueOnce(alreadySent)
    h.mailPortRegistry.hasPort.mockReturnValue(true)
    h.permissionService.getUserPermissionCodes.mockResolvedValue(['order:quote:send', 'order:quote:approve'])

    await expect(
      h.service.send(
        QUOTE_ID,
        {
          channel: 'MAIL',
          recipientEmail: 'buyer@example.com',
          autoApproveIfPermitted: true,
        },
        USER_ID,
      ),
    ).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_STATUS_INVALID.code,
    })
    expect(h.txApprovalRepo.save).not.toHaveBeenCalled()
    expect(h.txQuoteRepo.save).not.toHaveBeenCalled()
    expect(h.outboxService.enqueue).not.toHaveBeenCalled()

    // 若加锁后毛利率已不低于阈值，则直接返回 current，不落冗余审批单也不改写状态，直接继续投递
    const raisedMarginDraft = buildQuote({
      status: ORDER_QUOTE_STATUS.DRAFT,
      estimatedMarginRate: '0.2500',
      pdfStorageKey: 'private/order/quotes/site-1/q-1/quote.pdf',
      updateTime: staleDraft.updateTime,
    })
    h.quoteRepo.findOne
      .mockResolvedValueOnce(staleDraft)
      .mockResolvedValueOnce(raisedMarginDraft)
    await h.service.send(
      QUOTE_ID,
      {
        channel: 'MAIL',
        recipientEmail: 'buyer@example.com',
        autoApproveIfPermitted: true,
      },
      USER_ID,
    )
    expect(h.txApprovalRepo.save).not.toHaveBeenCalled()
    expect(h.txQuoteRepo.save).not.toHaveBeenCalled()
    expect(raisedMarginDraft.status).toBe(ORDER_QUOTE_STATUS.DRAFT)
    expect(h.outboxService.enqueue).toHaveBeenCalledTimes(1)
  })
})

describe('OrderQuoteService 买家确认与旧版复核', () => {
  let h: ServiceHarness

  beforeEach(() => {
    h = buildHarness()
  })

  it('已过期版本登记买家确认时自动标记须主管复核且进入待复核', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.EXPIRED }))

    const vo = await h.service.registerBuyerConfirmation(QUOTE_ID, { evidenceType: 3, evidenceStorageKey: `private/order/confirmations/${SITE_ID}/${QUOTE_ID}/evidence.pdf` }, USER_ID)

    expect(vo.requiresManagerReview).toBe(true)
    expect(vo.reviewStatus).toBe(ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW)
    const created = h.confirmationRepo.create.mock.calls
      .map(call => call[0])[0]
    expect(created?.requiresManagerReview).toBe(true)
  })

  it('有效期内的已发出版本登记确认时无需复核直接放行', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.SENT }))

    const vo = await h.service.registerBuyerConfirmation(QUOTE_ID, { evidenceType: 1, mailMessageId: 'mail-id' }, USER_ID)

    expect(vo.requiresManagerReview).toBe(false)
    expect(vo.reviewStatus).toBe(ORDER_CONFIRMATION_REVIEW_STATUS.PASSED)
  })

  it('草稿版本不允许登记买家确认', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.DRAFT }))

    await expect(h.service.registerBuyerConfirmation(QUOTE_ID, { evidenceType: 1 }, USER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_STATUS_INVALID.code,
    })
  })

  it('空凭证或错配的凭证类型不能用于确认', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.SENT }))
    for (const dto of [{ evidenceType: 1 }, { evidenceType: 2, mailMessageId: 'mail-id' }, { evidenceType: 3, evidenceStorageKey: '  ' }]) {
      await expect(h.service.registerBuyerConfirmation(QUOTE_ID, dto, USER_ID)).rejects.toMatchObject({
        code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.code,
      })
    }
    expect(h.confirmationRepo.save).not.toHaveBeenCalled()
  })

  it('不存在的附件或其他商机的来信不能作买家确认', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.SENT }))
    h.storageService.exists.mockResolvedValue(false)
    h.mailPortRegistry.getPort().verifyBuyerReply.mockResolvedValue(false)
    for (const dto of [{ evidenceType: 1, mailMessageId: 'mail-id' }, { evidenceType: 2, evidenceStorageKey: `private/order/confirmations/${SITE_ID}/${QUOTE_ID}/missing.pdf` }]) {
      await expect(h.service.registerBuyerConfirmation(QUOTE_ID, dto, USER_ID)).rejects.toMatchObject({
        code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.code,
      })
    }
    expect(h.confirmationRepo.save).not.toHaveBeenCalled()
  })

  it('回签附件按站点与版本生成私有键，其他版本无法引用', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.SENT }))
    const evidenceBase64 = Buffer.from('%PDF-1.7').toString('base64')
    const saved = await h.service.registerBuyerConfirmation(QUOTE_ID, { evidenceType: 2, evidenceBase64 }, USER_ID)
    expect(saved.evidenceStorageKey).toContain(`private/order/confirmations/${SITE_ID}/${QUOTE_ID}/`)
    expect(h.storageService.putObject).toHaveBeenCalledWith(saved.evidenceStorageKey, Buffer.from('%PDF-1.7'))
    await expect(h.service.registerBuyerConfirmation(QUOTE_ID, {
      evidenceType: 2, evidenceStorageKey: `private/order/confirmations/${SITE_ID}/other/file.pdf`,
    }, USER_ID)).rejects.toMatchObject({ code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.code })
  })

  it('无效附件不写入，确认记录保存失败清理本次新文件', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote({ status: ORDER_QUOTE_STATUS.SENT }))
    await expect(h.service.registerBuyerConfirmation(QUOTE_ID, { evidenceType: 2, evidenceBase64: 'dGVzdA==' }, USER_ID))
      .rejects.toMatchObject({ code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.code })
    expect(h.storageService.putObject).not.toHaveBeenCalled()
    h.confirmationRepo.save.mockRejectedValue(new Error('保存失败'))
    await expect(h.service.registerBuyerConfirmation(QUOTE_ID, {
      evidenceType: 2, evidenceBase64: Buffer.from('%PDF-1.7').toString('base64'),
    }, USER_ID)).rejects.toThrow('保存失败')
    expect(h.storageService.deleteObject).toHaveBeenCalledTimes(1)
  })

  it('无报价记录权限不能审批买家确认', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote())
    h.confirmationRepo.findOne.mockResolvedValue({ quoteId: QUOTE_ID, reviewStatus: 1 })
    h.siteScopeService.assertRecordAccess.mockRejectedValue(new Error('无权复核'))
    await expect(h.service.reviewConfirmation('conf-1', { approved: true }, MANAGER_ID)).rejects.toThrow('无权复核')
    expect(h.confirmationRepo.save).not.toHaveBeenCalled()
  })

  it('主管复核放行待复核确认记录', async () => {
    h.quoteRepo.findOne.mockResolvedValue(buildQuote())
    const pending = Object.assign(new OrderBuyerConfirmationEntity(), {
      quoteId: QUOTE_ID,
      reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW,
    })
    h.confirmationRepo.findOne.mockResolvedValue(pending)

    await h.service.reviewConfirmation('conf-1', { approved: true }, MANAGER_ID)

    expect(pending.reviewStatus).toBe(ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED)
    expect(pending.reviewedBy).toBe(MANAGER_ID)
    expect(h.confirmationRepo.save).toHaveBeenCalledWith(pending)
  })

  it('非待复核状态的确认记录不允许重复复核', async () => {
    h.confirmationRepo.findOne.mockResolvedValue(Object.assign(new OrderBuyerConfirmationEntity(), {
      reviewStatus: ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED,
    }))

    await expect(h.service.reviewConfirmation('conf-1', { approved: true }, MANAGER_ID)).rejects.toMatchObject({
      code: OrderErrorCode.QUOTE_CONFIRMATION_NOT_EXISTS.code,
    })
  })
})
