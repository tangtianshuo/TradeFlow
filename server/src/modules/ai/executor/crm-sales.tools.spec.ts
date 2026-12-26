import { describe, expect, it, jest } from '@jest/globals'
import { EventEmitter } from 'node:events'
import type { IncomingMessage } from 'node:http'

import { AiTaskDispatchHandler } from './ai-task-dispatch.handler'
import { AiToolRegistry, TOOL_PERMISSION_MAP } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import {
  fetchBuyerWebsiteSummary,
  isForbiddenResearchIp,
} from './buyer-domain-research'
import type {
  BuyerHttpRequester,
  BuyerPinnedRequestOptions,
} from './buyer-domain-research'
import {
  buildCrmSalesTools,
  CRM_SALES_TOOL_PERMISSIONS,
} from './crm-sales.tools'
import { CrmMailPortRegistry, CrmQuotePortRegistry } from '../../crm/crm-ports.registry'
import {
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_OPPORTUNITY_STAGE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_VALIDITY_STATUS,
} from '../../crm/crm.constants'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmContactEntity } from '../../crm/entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../../crm/entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../../crm/entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmSiteIntakePolicyEntity } from '../../crm/entities/crm-site-intake-policy.entity'
import { CRM_PERMISSION_CODES } from '../../crm/permissions'
import { GROWTH_ENABLE_STATUS } from '../../growth/growth.constants'
import { MAIL_PERMISSION_CODES } from '../../mail/permissions'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { DATA_SCOPE_SELF } from '../../system/system.constants'
import { AI_SKILL_TOOLS_MAX, AI_TASK_STATUS, AI_TASK_TRIGGER } from '../ai.constants'
import {
  CrmAiTriagePortService,
  SALES_COPILOT_ALLOWED_PERMISSIONS,
  SALES_COPILOT_SKILL_NAME,
  SALES_COPILOT_SKILL_TOOLS,
} from '../crm-ai-triage-port.service'

const OWNER_ID = '00000000-0000-4000-8000-000000000011'
const WORKER_ID = '00000000-0000-4000-8000-000000000022'
const TASK_ID = '00000000-0000-4000-8000-000000000033'
const SITE_ID = '00000000-0000-4000-8000-000000000201'
const INQUIRY_ID = '00000000-0000-4000-8000-000000000301'
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000401'
const CONTACT_ID = '00000000-0000-4000-8000-000000000501'
const OPP_ID = '00000000-0000-4000-8000-000000000601'
const PRODUCT_ID = '00000000-0000-4000-8000-000000000701'
const SKU_ID = '00000000-0000-4000-8000-000000000801'
const QUOTE_ID = '00000000-0000-4000-8000-000000000901'

function createMockHttpResponse(opts: {
  statusCode: number
  headers?: Record<string, string>
  chunks?: Buffer[]
  hangMs?: number
}): IncomingMessage {
  const stream = new EventEmitter() as IncomingMessage & {
    destroy: jest.Mock
    resume: jest.Mock
  }
  stream.statusCode = opts.statusCode
  stream.headers = opts.headers ?? { 'content-type': 'text/html; charset=utf-8' }
  stream.destroy = jest.fn(() => {
    stream.emit('close')
    return stream
  })
  stream.resume = jest.fn(() => stream)

  setImmediate(() => {
    if (opts.hangMs) {
      return
    }
    for (const chunk of opts.chunks ?? []) {
      stream.emit('data', chunk)
    }
    stream.emit('end')
  })

  return stream
}

describe('防 SSRF 买家域名背调（buyer-domain-research）', () => {
  it('isForbiddenResearchIp 阻断全量私网/回环/元数据/链路本地/唯一本地及 IPv4-mapped IPv6（点分与十六进制双形态）', () => {
    const forbidden = [
      '127.0.0.1',
      '127.255.255.254',
      '0.0.0.0',
      '10.0.0.5',
      '100.64.0.1',
      '100.127.255.254',
      '169.254.169.254',
      '172.16.1.1',
      '172.31.255.255',
      '192.168.1.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fe80::1%lo0',
      'fc00::1',
      'fd12:3456:789a::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.5',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '::ffff:7f00:0001',
      '::ffff:a9fe:a9fe',
      '::ffff:c0a8:0101',
      '::127.0.0.1',
      'not-an-ip',
      '',
    ]
    for (const ip of forbidden) {
      expect(isForbiddenResearchIp(ip)).toBe(true)
    }

    const allowed = [
      '93.184.216.34',
      '8.8.8.8',
      '172.15.255.254',
      '172.32.0.1',
      '100.63.255.255',
      '100.128.0.1',
      '::ffff:93.184.216.34',
      '2606:2800:220:1:248:1893:25c8:1946',
    ]
    for (const ip of allowed) {
      expect(isForbiddenResearchIp(ip)).toBe(false)
    }
  })

  it('跳过免费公共邮箱域名（gmail.com / qq.com / outlook.com / 163.com 等），零 DNS 与外部 HTTP 请求', async () => {
    const lookupFn = jest.fn<() => Promise<{ address: string, family: number }[]>>()
    const requestFn = jest.fn() as unknown as BuyerHttpRequester

    for (const pub of ['gmail.com', 'QQ.com', 'outlook.com', '163.com', 'proton.me']) {
      const res = await fetchBuyerWebsiteSummary(pub, { lookupFn, requestFn })
      expect(res.isPublicEmailDomain).toBe(true)
      expect(res.fetched).toBe(false)
    }
    expect(lookupFn).not.toHaveBeenCalled()
    expect(requestFn).not.toHaveBeenCalled()
  })

  it('拦截非标端口、URL 内嵌凭据、IP 字面量主机与 DNS 解析含私网地址（防 DNS Rebinding）', async () => {
    const lookupFn = jest.fn<(host: string) => Promise<{ address: string, family: number }[]>>()
    const requestFn = jest.fn() as unknown as BuyerHttpRequester

    const badInputs = [
      'https://user:pass@acme-safety.com/',
      'https://acme-safety.com:8443/',
      '127.0.0.1',
      '[::1]',
      'localhost',
    ]
    for (const bad of badInputs) {
      const res = await fetchBuyerWebsiteSummary(bad, { lookupFn, requestFn })
      expect(res.fetched).toBe(false)
    }
    expect(lookupFn).not.toHaveBeenCalled()
    expect(requestFn).not.toHaveBeenCalled()

    const privateIps = [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.1.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fe80::1',
      'fc00::1',
      '::ffff:7f00:1',
    ]
    for (const ip of privateIps) {
      lookupFn.mockResolvedValueOnce([
        { address: '93.184.216.34', family: 4 },
        { address: ip, family: ip.includes(':') ? 6 : 4 },
      ])
      const res = await fetchBuyerWebsiteSummary('rebind.example.com', { lookupFn, requestFn })
      expect(res.fetched).toBe(false)
      expect(res.skippedReason).toContain('IP')
    }
    expect(requestFn).not.toHaveBeenCalled()
  })

  it('拦截指向私网 IP 的 302 重定向跳转，并在每一跳固定已校验 IP', async () => {
    const lookupFn = jest.fn<(host: string) => Promise<{ address: string, family: number }[]>>((host) => {
      if (host === 'public-buyer.com')
        return Promise.resolve([{ address: '93.184.216.34', family: 4 }])
      if (host === 'metadata.internal.example.com')
        return Promise.resolve([{ address: '169.254.169.254', family: 4 }])
      return Promise.resolve([{ address: '10.0.0.5', family: 4 }])
    })

    const pinnedAddresses: string[] = []
    const requestFn: BuyerHttpRequester = jest.fn<BuyerHttpRequester>((reqOpts: BuyerPinnedRequestOptions, onResponse: (res: IncomingMessage) => void) => {
      if (typeof reqOpts.lookup === 'function') {
        reqOpts.lookup(reqOpts.hostname, { all: false }, (_err, address) => {
          if (typeof address === 'string')
            pinnedAddresses.push(address)
        })
      }
      const req = new EventEmitter() as EventEmitter & {
        end: () => void
        destroy: () => void
        setTimeout: (ms: number, cb?: () => void) => void
      }
      req.setTimeout = () => undefined
      req.destroy = () => undefined
      req.end = () => {
        onResponse(
          createMockHttpResponse({
            statusCode: 302,
            headers: { location: 'https://metadata.internal.example.com/latest/meta-data/' },
          }),
        )
      }
      return req
    })

    const res = await fetchBuyerWebsiteSummary('public-buyer.com', { lookupFn, requestFn })
    expect(pinnedAddresses).toEqual(['93.184.216.34'])
    expect(res.fetched).toBe(false)
    expect(requestFn).toHaveBeenCalledTimes(1)
  })

  it('公开域名抓取上限 64 KiB，剥离 script/style 提取干净标题与摘要，并在超时时静默降级', async () => {
    const lookupFn = jest.fn<() => Promise<{ address: string, family: number }[]>>()
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }])

    const headHtml = [
      '<html><head>',
      '<title>  Apex Industrial Safety &amp; PPE Supply  </title>',
      '<meta name="description" content="North American distributor of emergency eyewash and tactical gear." />',
      '<style>body { color: red; }</style>',
      '<script>window.__SECRET = "ignore_me";</script>',
      '</head><body><h1>About Apex Safety</h1><p>We supply ANSI compliant safety equipment across 12 warehouses.</p>',
    ].join('')
    const oversizedTail = `<p>${'A'.repeat(80_000)}TAIL_BEYOND_64K</p></body></html>`

    const okRequester: BuyerHttpRequester = jest.fn<BuyerHttpRequester>((_opts: BuyerPinnedRequestOptions, onResponse: (res: IncomingMessage) => void) => {
      const req = new EventEmitter() as EventEmitter & {
        end: () => void
        destroy: () => void
        setTimeout: (ms: number, cb?: () => void) => void
      }
      req.setTimeout = () => undefined
      req.destroy = () => undefined
      req.end = () => {
        onResponse(
          createMockHttpResponse({
            statusCode: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
            chunks: [Buffer.from(headHtml, 'utf8'), Buffer.from(oversizedTail, 'utf8')],
          }),
        )
      }
      return req
    })

    const okRes = await fetchBuyerWebsiteSummary('apexsafety.com', {
      lookupFn,
      requestFn: okRequester,
    })
    expect(okRes.fetched).toBe(true)
    expect(okRes.title).toBe('Apex Industrial Safety & PPE Supply')
    expect(okRes.metaDescription).toContain('North American distributor')
    expect(okRes.textExcerpt).toContain('About Apex Safety')
    expect(okRes.textExcerpt).not.toContain('__SECRET')
    expect(okRes.textExcerpt).not.toContain('TAIL_BEYOND_64K')

    // 超时静默降级
    const hangingRequester: BuyerHttpRequester = jest.fn<BuyerHttpRequester>((_opts: BuyerPinnedRequestOptions, onResponse: (res: IncomingMessage) => void) => {
      const req = new EventEmitter() as EventEmitter & {
        end: () => void
        destroy: (err?: Error) => void
        setTimeout: (ms: number, cb?: () => void) => void
      }
      req.setTimeout = () => undefined
      req.destroy = (err?: Error) => {
        if (err)
          req.emit('error', err)
      }
      req.end = () => {
        onResponse(createMockHttpResponse({ statusCode: 200, hangMs: 500 }))
      }
      return req
    })

    const timeoutRes = await fetchBuyerWebsiteSummary('slow-domain.com', {
      lookupFn,
      requestFn: hangingRequester,
      timeoutMs: 40,
    })
    expect(timeoutRes.fetched).toBe(false)
    expect(timeoutRes.skippedReason).toBeTruthy()
  })
})

describe('AI 外贸跟单专员 5 项工具与零外发邮件不变量', () => {
  const toolCtx: ToolContext = {
    taskId: TASK_ID,
    workerId: WORKER_ID,
    bizRef: `inquiry:${INQUIRY_ID}`,
    scope: {
      hasValidScope: true,
      userId: OWNER_ID,
      effectiveScope: DATA_SCOPE_SELF,
      isAllScope: false,
      hasExplicitSiteRestriction: true,
      allowedSiteIds: [SITE_ID],
      teamUserIds: [OWNER_ID],
    } as never,
  }

  function buildSalesToolHarness() {
    const inquiry: CrmInquiryEntity = Object.assign(new CrmInquiryEntity(), {
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261225-0088',
      siteId: SITE_ID,
      sourceType: 1,
      accountId: ACCOUNT_ID,
      contactId: CONTACT_ID,
      opportunityId: OPP_ID,
      ownerId: OWNER_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      validityStatus: CRM_VALIDITY_STATUS.PENDING,
      invalidReason: null,
      locale: 'en',
      countryCode: 'US',
      messageBody: 'Please quote 300 pcs wall-mounted emergency eyewash station.',
      customizationMeta: {
        customizationType: 'oem' as const,
        estimatedQuantity: 300,
        customNotes: 'Laser engraved brand plate',
      },
      sourceSnapshot: {
        submittedContact: {
          fullName: 'Sarah Miller',
          email: 'sarah@apexsafety.com',
          companyName: 'Apex Industrial Safety',
        },
        firstTouch: { utm_source: 'google', gclid: 'gclid-123' },
      },
      receivedAt: new Date('2026-12-25T10:00:00Z'),
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
      aiTriageTaskId: TASK_ID,
      aiTriageSnapshot: null,
    })

    const account = Object.assign(new CrmAccountEntity(), {
      id: ACCOUNT_ID,
      accountNo: 'ACC-20261225-0001',
      companyName: 'Apex Industrial Safety',
      countryCode: 'US',
      emailDomain: 'apexsafety.com',
      ownerId: OWNER_ID,
      primarySiteId: SITE_ID,
      status: 1,
      customerTier: CRM_CUSTOMER_TIER.UNRATED,
      tags: [],
      industry: null,
      aiProfileSummary: null,
    })

    const contact = Object.assign(new CrmContactEntity(), {
      id: CONTACT_ID,
      accountId: ACCOUNT_ID,
      fullName: 'Sarah Miller',
      primaryEmail: 'sarah@apexsafety.com',
      phone: '+1-555-0199',
      locale: 'en',
      ownerId: OWNER_ID,
      isPrimary: true,
    })

    const opportunity = Object.assign(new CrmOpportunityEntity(), {
      id: OPP_ID,
      oppNo: 'OPP-20261225-0001',
      title: 'Apex Safety Eyewash Procurement',
      accountId: ACCOUNT_ID,
      primaryContactId: CONTACT_ID,
      originSiteId: SITE_ID,
      ownerId: OWNER_ID,
      stage: CRM_OPPORTUNITY_STAGE.NEW,
      currency: 'USD',
      nextFollowAt: new Date(Date.now() - 3600_000),
      firstResponseAt: null,
    })

    const inquiryItem = Object.assign(new CrmInquiryItemEntity(), {
      id: 'item-1',
      inquiryId: INQUIRY_ID,
      productId: PRODUCT_ID,
      skuId: SKU_ID,
      skuVersionId: 'ver-1',
      skuCodeSnapshot: 'SB-EW-304',
      productNameSnapshot: 'SS304 Wall-Mounted Eyewash',
      specSnapshot: { material: 'SS304' },
      quantity: '300',
      unit: 'PCS',
      customRequirement: 'Custom logo plate',
    })

    const inquiryRepository = {
      findOne: jest.fn(() => Promise.resolve(inquiry)),
      find: jest.fn(() => Promise.resolve([inquiry])),
      save: jest.fn((entity: CrmInquiryEntity) => Promise.resolve(entity)),
      update: jest.fn(() => Promise.resolve({ affected: 1 })),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getOne: jest.fn(() => Promise.resolve(inquiry)),
        getMany: jest.fn(() => Promise.resolve([inquiry])),
      })),
    }

    const inquiryItemRepository = {
      find: jest.fn(() => Promise.resolve([inquiryItem])),
    }
    const inquiryAttachmentRepository = {
      find: jest.fn<() => Promise<CrmInquiryAttachmentEntity[]>>(() => Promise.resolve([])),
    }
    const accountRepository = {
      findOne: jest.fn(() => Promise.resolve(account)),
      save: jest.fn((entity: CrmAccountEntity) => Promise.resolve(entity)),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn(() => Promise.resolve([account])),
      })),
    }
    const contactRepository = {
      findOne: jest.fn(() => Promise.resolve(contact)),
    }
    const opportunityRepository = {
      findOne: jest.fn(() => Promise.resolve(opportunity)),
      find: jest.fn(() => Promise.resolve([opportunity])),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn(() => Promise.resolve([opportunity])),
      })),
    }
    const todoRepository = {
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn(() => Promise.resolve([
          {
            id: 'todo-1',
            siteId: SITE_ID,
            opportunityId: OPP_ID,
            inquiryId: INQUIRY_ID,
            assigneeId: OWNER_ID,
            todoType: CRM_TODO_TYPE.FIRST_REPLY,
            title: '新询盘待首复：INQ-20261225-0088',
            dueAt: new Date(),
            status: CRM_TODO_STATUS.PENDING,
          },
        ])),
      })),
    }
    const intakePolicyRepository = {
      findOne: jest.fn(() => Promise.resolve(Object.assign(new CrmSiteIntakePolicyEntity(), {
        siteId: SITE_ID,
        autoQuoteDraftEnabled: true,
      }))),
    }
    const productRepository = {
      find: jest.fn(() => Promise.resolve([
        {
          id: PRODUCT_ID,
          spuCode: 'SPU-EW-304',
          nameI18n: { en: 'Wall-Mounted Eyewash', 'zh-CN': '壁挂式洗眼器' },
          brandName: 'SafetyBackpack',
          model: 'EW-304',
          material: '304 Stainless Steel',
          parameters: [{ name: { en: 'Standard' }, value: { en: 'ANSI Z358.1' } }],
        },
      ])),
      findOne: jest.fn(() => Promise.resolve(null)),
    }
    const skuRepository = {
      find: jest.fn(() => Promise.resolve([
        {
          id: SKU_ID,
          productId: PRODUCT_ID,
          skuCode: 'SB-EW-304',
          nameI18n: { en: 'SS304 Standard' },
          moq: 50,
          unit: 'PCS',
          referencePrice: '48.5000',
          currency: 'USD',
          hsCode: '8424899990',
          specs: { bowlDiameter: '300mm' },
        },
      ])),
      findOne: jest.fn(() => Promise.resolve(null)),
    }
    const siteRepository = {
      findOne: jest.fn(() => Promise.resolve({ id: SITE_ID, code: 'safetybackpack', name: 'SafetyBackpack' })),
    }
    const scopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      assertRecordAccess: jest.fn(() => Promise.resolve()),
    }

    const mailPortRegistry = new CrmMailPortRegistry()
    mailPortRegistry.register({
      checkSuppression: () => Promise.resolve({ suppressed: false }),
      enqueueOneToOneMail: () => Promise.reject(new Error('AI 工具严禁调用外发邮件接口')),
      listThreadsByOpportunity: jest.fn(() => Promise.resolve([
        {
          id: 'th-1',
          siteId: SITE_ID,
          accountId: ACCOUNT_ID,
          contactId: CONTACT_ID,
          opportunityId: OPP_ID,
          ownerId: OWNER_ID,
          subject: 'Eyewash Inquiry',
          lastMessageAt: new Date('2026-12-25T10:00:00Z'),
          messageCount: 1,
          messages: [
            {
              id: 'msg-1',
              direction: 1,
              messageKind: 0,
              fromAddress: 'sarah@apexsafety.com',
              toAddresses: ['sales@safetybackpack.com'],
              subject: 'Eyewash Inquiry',
              bodyText: 'Need 300 units FOB Ningbo.',
              bodyHtmlSanitized: null,
              deliveryStatus: 0,
              sentOrReceivedAt: new Date('2026-12-25T10:00:00Z'),
            },
          ],
        },
      ])),
    })

    const quotePortRegistry = new CrmQuotePortRegistry()
    const createDraftMock = jest.fn(() => Promise.resolve({
      id: QUOTE_ID,
      quoteGroupNo: 'QT-20261225-0009',
      versionNo: 1,
      status: 0,
      currency: 'USD',
      totalAmount: 14550,
    }))
    const sendQuoteMock = jest.fn(() => Promise.reject(new Error('AI 工具严禁发送正式报价')))
    quotePortRegistry.register({
      listQuotesByOpportunity: () => Promise.resolve([]),
      createDraftFromInquiry: createDraftMock,
      sendQuoteFromInquiry: sendQuoteMock,
    })

    const tools = buildCrmSalesTools({
      inquiryRepository: inquiryRepository as never,
      inquiryItemRepository: inquiryItemRepository as never,
      inquiryAttachmentRepository: inquiryAttachmentRepository as never,
      accountRepository: accountRepository as never,
      contactRepository: contactRepository as never,
      opportunityRepository: opportunityRepository as never,
      todoRepository: todoRepository as never,
      intakePolicyRepository: intakePolicyRepository as never,
      productRepository: productRepository as never,
      skuRepository: skuRepository as never,
      siteRepository: siteRepository as never,
      scopeService: scopeService as never,
      mailPortRegistry,
      quotePortRegistry,
      researchOptions: {
        lookupFn: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
        requestFn: (_opts, onRes) => {
          const req = new EventEmitter() as EventEmitter & {
            end: () => void
            destroy: () => void
            setTimeout: () => void
          }
          req.setTimeout = () => undefined
          req.destroy = () => undefined
          req.end = () => {
            onRes(
              createMockHttpResponse({
                statusCode: 200,
                chunks: [Buffer.from('<html><head><title>Apex Industrial Safety</title></head><body>Industrial PPE supplier.</body></html>')],
              }),
            )
          }
          return req
        },
      },
    })

    return {
      inquiry,
      account,
      tools,
      inquiryRepository,
      inquiryItemRepository,
      accountRepository,
      scopeService,
      createDraftMock,
      sendQuoteMock,
    }
  }

  it('save_inquiry_ai_triage 写回快照并置 READY(2)，绝不直接篡改正式 validityStatus；create_quote_draft_from_inquiry 仅创建 DRAFT 报价并记录 draftQuoteId', async () => {
    const {
      inquiry,
      account,
      tools,
      inquiryRepository,
      createDraftMock,
      sendQuoteMock,
    } = buildSalesToolHarness()

    const getCtxTool = tools.find(t => t.spec.name === 'get_inquiry_full_context')!
    const ctxResult = await getCtxTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(ctxResult).toMatchObject({
      ok: true,
      inquiry: expect.objectContaining({ inquiryNo: 'INQ-20261225-0088' }),
    })

    const researchTool = tools.find(t => t.spec.name === 'research_buyer_company')!
    const researchResult = await researchTool.execute({
      emailOrDomain: 'sarah@apexsafety.com',
      companyName: 'Apex Industrial Safety',
    }, toolCtx)
    expect(researchResult).toMatchObject({
      domain: 'apexsafety.com',
      isPublicEmailDomain: false,
      websiteResearch: expect.objectContaining({
        fetched: true,
        title: 'Apex Industrial Safety',
      }),
    })

    const quoteDraftTool = tools.find(t => t.spec.name === 'create_quote_draft_from_inquiry')!
    const draftResult = await quoteDraftTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(createDraftMock).toHaveBeenCalledTimes(1)
    expect(sendQuoteMock).not.toHaveBeenCalled()
    expect(draftResult).toMatchObject({
      ok: true,
      draftQuoteId: QUOTE_ID,
      draftQuoteGroupNo: 'QT-20261225-0009',
      status: 0,
    })
    expect(inquiry.aiTriageSnapshot?.draftQuoteId).toBe(QUOTE_ID)

    const saveTriageTool = tools.find(t => t.spec.name === 'save_inquiry_ai_triage')!
    const triageResult = await saveTriageTool.execute({
      inquiryId: INQUIRY_ID,
      spamRisk: 'HIGH',
      intentScore: 15,
      suggestedValidity: CRM_VALIDITY_STATUS.INVALID,
      validityReason: '疑似批量推销外链与 SEO 广告服务',
      suggestedTier: CRM_CUSTOMER_TIER.D,
      suggestedTags: ['低意向', '待核实', '低意向'],
      suggestedIndustry: '工业安防分销',
      buyerProfileSummary: '北美工业劳保用品渠道商，主营洗眼器与防护装备。',
      keyQuestions: ['300 台 FOB 宁波交期', '激光铭牌 OEM 起订量'],
      draftReplySubject: 'Re: Eyewash Station Quotation & OEM Lead Time',
      draftReplyBodyHtml: '<p>Dear Sarah,</p><script>alert(1)</script><p>Thank you for your inquiry.</p>',
    }, toolCtx)

    expect(triageResult).toMatchObject({ ok: true, aiTriageStatus: CRM_AI_TRIAGE_STATUS.READY })
    expect(inquiryRepository.update).toHaveBeenCalledWith(
      { id: INQUIRY_ID },
      expect.objectContaining({
        aiTriageStatus: CRM_AI_TRIAGE_STATUS.READY,
        aiTriageTaskId: TASK_ID,
        aiTriageSnapshot: expect.objectContaining({
          spamRisk: 'HIGH',
          draftQuoteId: QUOTE_ID,
        }),
      }),
    )
    expect(inquiryRepository.save).not.toHaveBeenCalled()
    expect(inquiry.aiTriageStatus).toBe(CRM_AI_TRIAGE_STATUS.READY)
    // 核心红线：AI 建议无效不直接覆写正式 validityStatus，保持原 PENDING(0) 待真人采纳
    expect(inquiry.validityStatus).toBe(CRM_VALIDITY_STATUS.PENDING)
    expect(inquiry.invalidReason).toBeNull()
    expect(inquiry.aiTriageSnapshot).toMatchObject({
      spamRisk: 'HIGH',
      intentScore: 15,
      suggestedValidity: CRM_VALIDITY_STATUS.INVALID,
      suggestedTier: CRM_CUSTOMER_TIER.D,
      suggestedTags: ['低意向', '待核实'],
      draftQuoteId: QUOTE_ID,
      draftQuoteGroupNo: 'QT-20261225-0009',
    })
    expect(inquiry.aiTriageSnapshot?.draftReplyBodyHtml).not.toContain('<script')
    expect(account.aiProfileSummary).toContain('北美工业劳保用品渠道商')

    const followupsTool = tools.find(t => t.spec.name === 'list_pending_crm_followups')!
    const followupsResult = await followupsTool.execute({}, toolCtx)
    expect(followupsResult).toMatchObject({
      ok: true,
      pendingFirstReplies: expect.any(Array),
      dueOrOverdueOpportunities: expect.any(Array),
      pendingTodos: expect.any(Array),
    })
  })

  it('resolveScopedInquiry 遇 UUID 越权（assertRecordAccess / assertSiteAccess 抛 403）时静默返回未找到而非抛出异常中断流', async () => {
    const { tools, scopeService, inquiry } = buildSalesToolHarness()
    scopeService.assertRecordAccess.mockRejectedValueOnce(new Error('403 Forbidden'))

    const getCtxTool = tools.find(t => t.spec.name === 'get_inquiry_full_context')!
    const deniedAssigned = await getCtxTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(deniedAssigned).toMatchObject({
      ok: false,
      error: expect.stringContaining('未找到'),
    })

    inquiry.assignmentStatus = CRM_ASSIGNMENT_STATUS.UNASSIGNED
    scopeService.assertSiteAccess.mockRejectedValueOnce(new Error('403 Site Forbidden'))
    const deniedUnassigned = await getCtxTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(deniedUnassigned).toMatchObject({
      ok: false,
      error: expect.stringContaining('未找到'),
    })
  })

  it('AiToolRegistry.catalog() 包含 5 项新 CRM 工具，且零工具依赖 mail:message:send / order:quote:send 等任何外发权限', () => {
    const registry = new AiToolRegistry(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { enabled: false, timeoutMs: 30_000 } as never,
      {} as never,
    )

    const catalog = registry.catalog()
    const names = catalog.map(entry => entry.name)
    expect(names).toEqual(expect.arrayContaining([
      'get_inquiry_full_context',
      'research_buyer_company',
      'save_inquiry_ai_triage',
      'create_quote_draft_from_inquiry',
      'list_pending_crm_followups',
    ]))

    expect(CRM_SALES_TOOL_PERMISSIONS).toEqual({
      get_inquiry_full_context: CRM_PERMISSION_CODES.INQUIRY_QUERY,
      research_buyer_company: CRM_PERMISSION_CODES.ACCOUNT_QUERY,
      save_inquiry_ai_triage: CRM_PERMISSION_CODES.INQUIRY_UPDATE,
      create_quote_draft_from_inquiry: ORDER_PERMISSION_CODES.QUOTE_CREATE,
      list_pending_crm_followups: CRM_PERMISSION_CODES.OPPORTUNITY_QUERY,
    })

    const forbiddenOutboundCodes = new Set<string>([
      MAIL_PERMISSION_CODES.MESSAGE_SEND,
      MAIL_PERMISSION_CODES.CAMPAIGN_SEND,
      ORDER_PERMISSION_CODES.QUOTE_SEND,
      CRM_PERMISSION_CODES.RECOMMENDATION_SEND,
    ])
    for (const entry of catalog) {
      expect(forbiddenOutboundCodes.has(entry.permissionCode)).toBe(false)
      expect(entry.permissionCode.endsWith(':send')).toBe(false)
    }
    for (const code of Object.values(TOOL_PERMISSION_MAP)) {
      expect(forbiddenOutboundCodes.has(code)).toBe(false)
    }
  })

  it('CrmAiTriagePortService 按 bizRef=inquiry:{id} 幂等防重派单，且 bootstrap 严格裁剪为 7 项只读+草稿权限并装载 crm_inquiry_copilot', async () => {
    let savedTask: Record<string, unknown> = {}
    const taskRepo = {
      findOne: jest.fn<() => Promise<{ id: string } | null>>().mockResolvedValueOnce(null),
      create: jest.fn((input: Record<string, unknown>) => ({ id: TASK_ID, ...input })),
      save: jest.fn((entity: Record<string, unknown>) => {
        savedTask = entity
        return Promise.resolve(entity)
      }),
    }
    const workerRepo = {
      findOne: jest.fn(() => Promise.resolve({
        id: WORKER_ID,
        name: 'AI 外贸跟单专员',
        ownerUserId: OWNER_ID,
        modelProviderId: null,
        status: true,
      })),
    }
    const skillRepo = {
      findOne: jest.fn(() => Promise.resolve(null)),
    }
    const providerRepo = {
      findOne: jest.fn(() => Promise.resolve({
        id: 'prov-1',
        name: 'DeepSeek',
        modelName: 'deepseek-chat',
        status: GROWTH_ENABLE_STATUS.ENABLED,
        isDefault: true,
      })),
      count: jest.fn(() => Promise.resolve(1)),
    }
    const inquiryRepo = {
      findOne: jest.fn(() => Promise.resolve({ id: INQUIRY_ID, inquiryNo: 'INQ-20261225-0088' })),
    }
    const outboxService = {
      enqueue: jest.fn(() => Promise.resolve({ id: 'outbox-1' })),
    }
    const aiWorkerService = {
      executionAccess: jest.fn(() => Promise.resolve({
        worker: { id: WORKER_ID, ownerUserId: OWNER_ID },
        codes: new Set(SALES_COPILOT_ALLOWED_PERMISSIONS),
      })),
      create: jest.fn(() => Promise.resolve(WORKER_ID)),
      update: jest.fn(() => Promise.resolve()),
      grant: jest.fn(() => Promise.resolve()),
    }
    const aiSkillService = {
      create: jest.fn(() => Promise.resolve('skill-copilot-1')),
      update: jest.fn(() => Promise.resolve()),
      assign: jest.fn(() => Promise.resolve()),
    }
    const permissionService = {
      getUserPermissionCodes: jest.fn(() => Promise.resolve([
        ...SALES_COPILOT_ALLOWED_PERMISSIONS,
        MAIL_PERMISSION_CODES.MESSAGE_SEND,
        MAIL_PERMISSION_CODES.CAMPAIGN_SEND,
        ORDER_PERMISSION_CODES.QUOTE_SEND,
        CRM_PERMISSION_CODES.RECOMMENDATION_SEND,
        CRM_PERMISSION_CODES.ACCOUNT_MERGE,
        'pim:product:delete',
      ])),
    }
    const manager = {
      getRepository: (target: unknown) => {
        if (String((target as { name?: string })?.name).includes('AiTask'))
          return taskRepo
        return inquiryRepo
      },
    }
    const dataSource = {
      transaction: <T>(cb: (em: unknown) => Promise<T>) => cb(manager),
    }

    const service = new CrmAiTriagePortService(
      taskRepo as never,
      workerRepo as never,
      skillRepo as never,
      providerRepo as never,
      inquiryRepo as never,
      outboxService as never,
      aiWorkerService as never,
      aiSkillService as never,
      permissionService as never,
      dataSource as never,
    )

    // 首次派单创建 EVENT 任务并入队 ai.task.dispatch
    const first = await service.dispatchInquiryTriage({
      inquiryId: INQUIRY_ID,
      siteId: SITE_ID,
      workerId: WORKER_ID,
      ownerUserId: OWNER_ID,
    })
    expect(first).toEqual({ taskId: TASK_ID })
    expect(savedTask).toMatchObject({
      workerId: WORKER_ID,
      triggerType: AI_TASK_TRIGGER.EVENT,
      bizRef: `inquiry:${INQUIRY_ID}`,
      requireApproval: false,
      status: AI_TASK_STATUS.DRAFT,
    })
    expect(String(savedTask.goal)).toContain('get_inquiry_full_context')
    expect(String(savedTask.goal)).toContain('research_buyer_company')
    expect(String(savedTask.goal)).toContain('save_inquiry_ai_triage')
    expect(outboxService.enqueue).toHaveBeenCalledTimes(1)

    // 已有活动态任务时幂等复用，不重复派单扣费
    taskRepo.findOne.mockResolvedValueOnce({ id: 'existing-active-task' })
    const second = await service.dispatchInquiryTriage({
      inquiryId: INQUIRY_ID,
      siteId: SITE_ID,
      workerId: WORKER_ID,
      ownerUserId: OWNER_ID,
    })
    expect(second).toEqual({ taskId: 'existing-active-task' })
    expect(outboxService.enqueue).toHaveBeenCalledTimes(1)

    // Bootstrap 严格校验权限白名单与技能工具数上限
    expect(SALES_COPILOT_SKILL_NAME).toBe('crm_inquiry_copilot')
    expect(SALES_COPILOT_SKILL_TOOLS.length).toBeLessThanOrEqual(AI_SKILL_TOOLS_MAX)

    workerRepo.findOne.mockResolvedValueOnce(null as never)
    const boot = await service.bootstrapSalesCopilotWorker(OWNER_ID)
    expect(boot.workerId).toBe(WORKER_ID)
    expect(boot.grantedPermissions).toEqual([...SALES_COPILOT_ALLOWED_PERMISSIONS])
    expect(boot.grantedPermissions.some(c => c.endsWith(':send') || c.endsWith(':merge') || c.endsWith(':delete'))).toBe(false)
    expect(aiSkillService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'crm_inquiry_copilot',
        source: 'builtin',
        tools: [...SALES_COPILOT_SKILL_TOOLS],
      }),
      OWNER_ID,
    )
    expect(aiSkillService.assign).toHaveBeenCalledWith(WORKER_ID, ['skill-copilot-1'], true)
  })

  it('create_quote_draft_from_inquiry 对无客户/待裁决询盘跳过且绝不越界建档', async () => {
    const { inquiry, tools, accountRepository, createDraftMock } = buildSalesToolHarness()
    const quoteDraftTool = tools.find(t => t.spec.name === 'create_quote_draft_from_inquiry')!

    // 1) 公共邮箱未建客户主档（accountId = null）时直接跳过，不触发建档与建报价
    inquiry.accountId = null
    const noAccountRes = await quoteDraftTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(noAccountRes).toMatchObject({
      ok: false,
      skipped: true,
    })
    expect(inquiry.accountId).toBeNull()
    expect(accountRepository.save).not.toHaveBeenCalled()
    expect(createDraftMock).not.toHaveBeenCalled()

    // 2) 处于 DISPUTED 待裁决状态时即便带关联 ID 也必须跳过
    inquiry.accountId = ACCOUNT_ID
    inquiry.assignmentStatus = CRM_ASSIGNMENT_STATUS.DISPUTED
    const disputedRes = await quoteDraftTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(disputedRes).toMatchObject({
      ok: false,
      skipped: true,
      error: expect.stringContaining('待裁决'),
    })
    expect(createDraftMock).not.toHaveBeenCalled()
  })

  it('create_quote_draft_from_inquiry 对无商品明细且无预估定制数量的纯文本询盘跳过空转', async () => {
    const { inquiry, tools, inquiryItemRepository, createDraftMock } = buildSalesToolHarness()
    const quoteDraftTool = tools.find(t => t.spec.name === 'create_quote_draft_from_inquiry')!

    inquiryItemRepository.find.mockResolvedValueOnce([])
    inquiry.customizationMeta = null

    const emptyRes = await quoteDraftTool.execute({ inquiryId: INQUIRY_ID }, toolCtx)
    expect(emptyRes).toEqual({
      ok: false,
      skipped: true,
      error: '当前询盘未包含明确询价商品明细或预估定制数量，暂跳过自动预建报价草稿',
    })
    expect(createDraftMock).not.toHaveBeenCalled()
  })

  it('AiTaskDispatchHandler 在模型 COMPLETED 却未调用 save_inquiry_ai_triage 时将残留 RUNNING(1) 兜底收敛为 FAILED(3)，AWAITING_APPROVAL 冻结态不误触', async () => {
    let inquiryTriageStatus: number = CRM_AI_TRIAGE_STATUS.RUNNING
    const inquiryRepo = {
      update: jest.fn((where: { id: string, aiTriageStatus: number }, patch: { aiTriageStatus: number }) => {
        if (where.id === INQUIRY_ID && inquiryTriageStatus === where.aiTriageStatus) {
          inquiryTriageStatus = patch.aiTriageStatus
          return Promise.resolve({ affected: 1 })
        }
        return Promise.resolve({ affected: 0 })
      }),
    }
    const taskRepo = {
      findOne: jest.fn(() => Promise.resolve({
        id: TASK_ID,
        status: AI_TASK_STATUS.DRAFT,
        bizRef: `inquiry:${INQUIRY_ID}`,
        orchestration: false,
      })),
    }
    const runMock = jest.fn<() => Promise<{ status: number }>>()
    const handler = new AiTaskDispatchHandler(
      taskRepo as never,
      { failInterrupted: jest.fn(() => Promise.resolve(true)) } as never,
      { run: runMock } as never,
      { expirePending: jest.fn() } as never,
      inquiryRepo as never,
    )

    // 1) AWAITING_APPROVAL 冻结态不得把正在分诊中的询盘置为 FAILED
    runMock.mockResolvedValueOnce({ status: AI_TASK_STATUS.AWAITING_APPROVAL })
    await handler.handle({ id: 'outbox-1', payload: { taskId: TASK_ID, action: 'run' } } as never)
    expect(inquiryRepo.update).not.toHaveBeenCalled()
    expect(inquiryTriageStatus).toBe(CRM_AI_TRIAGE_STATUS.RUNNING)

    // 2) 模型正常 COMPLETED 但漏调 save_inquiry_ai_triage，残留 RUNNING(1) 应自动收敛为 FAILED(3)
    runMock.mockResolvedValueOnce({ status: AI_TASK_STATUS.COMPLETED })
    await handler.handle({ id: 'outbox-2', payload: { taskId: TASK_ID, action: 'run' } } as never)
    expect(inquiryRepo.update).toHaveBeenCalledWith(
      { id: INQUIRY_ID, aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING },
      { aiTriageStatus: CRM_AI_TRIAGE_STATUS.FAILED },
    )
    expect(inquiryTriageStatus).toBe(CRM_AI_TRIAGE_STATUS.FAILED)

    // 3) 若工具已写 READY(2)，条件更新不改变 READY(2) 状态
    inquiryTriageStatus = CRM_AI_TRIAGE_STATUS.READY
    runMock.mockResolvedValueOnce({ status: AI_TASK_STATUS.COMPLETED })
    await handler.handle({ id: 'outbox-3', payload: { taskId: TASK_ID, action: 'run' } } as never)
    expect(inquiryTriageStatus).toBe(CRM_AI_TRIAGE_STATUS.READY)
  })
})
