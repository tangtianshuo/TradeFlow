import { describe, expect, it, jest } from '@jest/globals'

import { CrmIntakePolicyService } from './intake-policy.service'
import { BusinessError } from '../../../common/exceptions/business-error'
import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { MailMailboxEntity } from '../../mail/entities/mail-mailbox.entity'
import { MailRouteRuleEntity } from '../../mail/entities/mail-route-rule.entity'
import { MailSenderIdentityEntity } from '../../mail/entities/mail-sender-identity.entity'
import { MailCrmPortService } from '../../mail/mail-crm-port.service'
import { MAIL_HEALTH_STATUS } from '../../mail/mail.constants'
import { MAIL_PERMISSION_CODES } from '../../mail/permissions'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { UserEntity } from '../../system/entities/user.entity'
import {
  CrmAiTriagePortRegistry,
  CrmMailPortRegistry,
  CrmQuotePortRegistry,
} from '../crm-ports.registry'
import {
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_OPPORTUNITY_STAGE,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmSiteIntakePolicyEntity } from '../entities/crm-site-intake-policy.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmInquiryService } from '../inquiry/inquiry.service'
import { CRM_PERMISSION_CODES } from '../permissions'

const OWNER_ID = '00000000-0000-4000-8000-000000000011'
const AI_USER_ID = '00000000-0000-4000-8000-000000000099'
const WORKER_ID = '00000000-0000-4000-8000-000000000022'
const SITE_POENY_ID = '00000000-0000-4000-8000-000000000201'
const SITE_SAFETY_ID = '00000000-0000-4000-8000-000000000202'
const INQUIRY_ID = '00000000-0000-4000-8000-000000000301'
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000401'
const CONTACT_ID = '00000000-0000-4000-8000-000000000501'
const OPP_ID = '00000000-0000-4000-8000-000000000601'

describe('CrmIntakePolicyService 双站四维投产联检与 AI 跟单专员一键初始化', () => {
  function buildPolicyHarness() {
    const sites: CmsSiteEntity[] = [
      Object.assign(new CmsSiteEntity(), {
        id: SITE_POENY_ID,
        code: 'poenyhome',
        name: 'Poenyhome',
        status: CMS_SITE_STATUS.ACTIVE,
        publishedReleaseId: '00000000-0000-4000-8000-000000000777',
      }),
      Object.assign(new CmsSiteEntity(), {
        id: SITE_SAFETY_ID,
        code: 'safetybackpack',
        name: 'SafetyBackpack',
        status: CMS_SITE_STATUS.DRAFT,
        publishedReleaseId: null,
      }),
    ]

    const policies = new Map<string, CrmSiteIntakePolicyEntity>([
      [
        SITE_POENY_ID,
        Object.assign(new CrmSiteIntakePolicyEntity(), {
          id: 'pol-1',
          siteId: SITE_POENY_ID,
          directAssignEnabled: true,
          directOwnerId: OWNER_ID,
          aiTriageEnabled: true,
          aiWorkerId: WORKER_ID,
          autoQuoteDraftEnabled: true,
          autoReceiptEnabled: false,
          autoReceiptSenderIdentityId: null,
          autoReceiptTemplateI18n: {},
        }),
      ],
    ])

    const users = new Map<string, UserEntity>([
      [
        OWNER_ID,
        Object.assign(new UserEntity(), {
          id: OWNER_ID,
          username: 'solo_owner',
          nickname: '独立站主理人',
          status: true,
          isAi: false,
        }),
      ],
      [
        AI_USER_ID,
        Object.assign(new UserEntity(), {
          id: AI_USER_ID,
          username: 'ai_worker_bot',
          nickname: 'AI 服务号',
          status: true,
          isAi: true,
        }),
      ],
    ])

    const siteRepo = {
      find: jest.fn(() => Promise.resolve(sites)),
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(sites.find(s => s.id === where.id) ?? null),
      ),
    }

    const policyRepo = {
      find: jest.fn(() => Promise.resolve([...policies.values()])),
      findOne: jest.fn(({ where }: { where: { siteId: string } }) =>
        Promise.resolve(policies.get(where.siteId) ?? null),
      ),
      create: jest.fn((partial: Partial<CrmSiteIntakePolicyEntity>) =>
        Object.assign(new CrmSiteIntakePolicyEntity(), {
          autoQuoteDraftEnabled: true,
          autoReceiptEnabled: false,
          autoReceiptTemplateI18n: {},
          ...partial,
        }),
      ),
      save: jest.fn((entity: CrmSiteIntakePolicyEntity) => {
        entity.id ??= `pol-${policies.size + 1}`
        policies.set(entity.siteId, entity)
        return Promise.resolve(entity)
      }),
    }

    const userRepo = {
      find: jest.fn(() => Promise.resolve([...users.values()])),
      findOne: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(users.get(where.id) ?? null),
      ),
    }

    const siteScopeService = {
      getScopeContext: jest.fn(() => Promise.resolve({
        hasValidScope: true,
        isAllScope: true,
        allowedSiteIds: 'ALL' as const,
      })),
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      canAccessSite: jest.fn((uid: string) => Promise.resolve(uid === OWNER_ID)),
    }

    const mailPortRegistry = new CrmMailPortRegistry()
    mailPortRegistry.register({
      checkSuppression: () => Promise.resolve({ suppressed: false }),
      enqueueOneToOneMail: () => Promise.resolve({ mailMessageId: 'm-1' }),
      inspectSiteMailReadiness: jest.fn((siteId: string) =>
        Promise.resolve(
          siteId === SITE_POENY_ID
            ? {
                ready: true,
                routeBound: true,
                mailboxHealthy: true,
                defaultSenderReady: true,
                senderEmail: 'sales@poenyhome.com',
                reason: null,
              }
            : {
                ready: false,
                routeBound: false,
                mailboxHealthy: false,
                defaultSenderReady: false,
                senderEmail: null,
                reason: '尚未绑定启用中的站点收件路由规则',
              },
        ),
      ),
    })

    const aiTriagePortRegistry = new CrmAiTriagePortRegistry()
    const bootstrapPortMock = jest.fn((ownerUserId: string) => {
      const ownerPerms = [
        CRM_PERMISSION_CODES.INQUIRY_QUERY,
        CRM_PERMISSION_CODES.INQUIRY_UPDATE,
        CRM_PERMISSION_CODES.ACCOUNT_QUERY,
        CRM_PERMISSION_CODES.ACCOUNT_MERGE,
        CRM_PERMISSION_CODES.OPPORTUNITY_QUERY,
        PIM_PERMISSION_CODES.PRODUCT_QUERY,
        ORDER_PERMISSION_CODES.QUOTE_QUERY,
        ORDER_PERMISSION_CODES.QUOTE_CREATE,
        ORDER_PERMISSION_CODES.QUOTE_SEND,
        MAIL_PERMISSION_CODES.MESSAGE_SEND,
      ]
      const allowed = new Set([
        'crm:inquiry:query',
        'crm:inquiry:update',
        'crm:account:query',
        'crm:opportunity:query',
        'pim:product:query',
        'order:quote:query',
        'order:quote:create',
      ])
      return Promise.resolve({
        ownerUserId,
        workerId: WORKER_ID,
        workerName: 'AI 外贸跟单专员',
        skillId: 'skill-crm-copilot',
        grantedPermissions: ownerPerms.filter(p => allowed.has(p)),
      })
    })
    const inspectAiMock = jest.fn(({ ownerUserId, workerId }: { ownerUserId?: string | null, workerId?: string | null }) => {
      const valid = workerId === WORKER_ID && (!ownerUserId || ownerUserId === OWNER_ID)
      return Promise.resolve({
        providerReady: true,
        workerValid: valid,
        workerReady: valid,
        workerName: valid ? 'AI 外贸跟单专员' : null,
        missingPermissions: valid ? [] : ['crm:inquiry:query'],
        reason: valid ? null : '员工不存在或不属于当前直通负责人',
      })
    })
    aiTriagePortRegistry.register({
      dispatchInquiryTriage: () => Promise.resolve({ taskId: 'task-1' }),
      bootstrapSalesCopilotWorker: bootstrapPortMock,
      inspectAiReadiness: inspectAiMock,
    })

    const service = new CrmIntakePolicyService(
      siteRepo as never,
      policyRepo as never,
      userRepo as never,
      siteScopeService as never,
      mailPortRegistry,
      aiTriagePortRegistry,
    )

    return {
      service,
      policies,
      siteScopeService,
      bootstrapPortMock,
      inspectAiMock,
    }
  }

  it('listPolicies 返回双站策略与四维就绪度（siteReady / directOwnerReady / brandMailReady / aiWorkerReady）', async () => {
    const { service } = buildPolicyHarness()
    const list = await service.listPolicies(OWNER_ID)

    expect(list).toHaveLength(2)
    const poeny = list.find(item => item.siteCode === 'poenyhome')!
    expect(poeny.readiness).toMatchObject({
      siteReady: true,
      directOwnerReady: true,
      brandMailReady: true,
      aiWorkerReady: true,
      allReady: true,
    })

    const safety = list.find(item => item.siteCode === 'safetybackpack')!
    expect(safety.readiness).toMatchObject({
      siteReady: false,
      directOwnerReady: false,
      brandMailReady: false,
      aiWorkerReady: false,
      allReady: false,
    })
  })

  it('upsertPolicy 拦截非法直通负责人（600500002）与跨主理人/无效 AI 员工（600500003）', async () => {
    const { service } = buildPolicyHarness()

    await expect(
      service.upsertPolicy(
        SITE_SAFETY_ID,
        {
          directAssignEnabled: true,
          directOwnerId: AI_USER_ID,
          aiTriageEnabled: false,
        },
        OWNER_ID,
      ),
    ).rejects.toThrow(BusinessError)

    await expect(
      service.upsertPolicy(
        SITE_SAFETY_ID,
        {
          directAssignEnabled: true,
          directOwnerId: OWNER_ID,
          aiTriageEnabled: true,
          aiWorkerId: '00000000-0000-4000-8000-000000009999',
        },
        OWNER_ID,
      ),
    ).rejects.toMatchObject({
      code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.code,
    })

    const saved = await service.upsertPolicy(
      SITE_SAFETY_ID,
      {
        directAssignEnabled: true,
        directOwnerId: OWNER_ID,
        aiTriageEnabled: true,
        aiWorkerId: WORKER_ID,
        autoQuoteDraftEnabled: true,
        autoReceiptEnabled: true,
      },
      OWNER_ID,
    )
    expect(saved.directAssignEnabled).toBe(true)
    expect(saved.aiWorkerId).toBe(WORKER_ID)
    expect(saved.readiness.directOwnerReady).toBe(true)
    expect(saved.readiness.aiWorkerReady).toBe(true)
  })

  it('bootstrapAiWorker 仅授予只读+草稿 7 项交集权限（零 :send/:merge/:delete），并按请求一键绑定全部站点策略', async () => {
    const { service, policies, bootstrapPortMock } = buildPolicyHarness()

    const res = await service.bootstrapAiWorker(
      {
        bindAllSites: true,
        enableDirectAssign: true,
        enableAiTriage: true,
      },
      OWNER_ID,
    )

    expect(bootstrapPortMock).toHaveBeenCalledWith(OWNER_ID)
    expect(res.workerId).toBe(WORKER_ID)
    expect(res.grantedPermissions).toEqual([
      'crm:inquiry:query',
      'crm:inquiry:update',
      'crm:account:query',
      'crm:opportunity:query',
      'pim:product:query',
      'order:quote:query',
      'order:quote:create',
    ])
    expect(
      res.grantedPermissions.some(code =>
        code.endsWith(':send') || code.endsWith(':merge') || code.endsWith(':delete'),
      ),
    ).toBe(false)
    expect(res.boundSiteIds).toEqual([SITE_POENY_ID, SITE_SAFETY_ID])
    expect(policies.get(SITE_SAFETY_ID)).toMatchObject({
      aiWorkerId: WORKER_ID,
      aiTriageEnabled: true,
      directOwnerId: OWNER_ID,
      directAssignEnabled: true,
    })
  })
})

describe('CrmInquiryService 手动触发 AI 预审（triggerAiTriage）与一键采纳（adoptAiTriage）', () => {
  it('triggerAiTriage 校验站点范围后派发 AI 预审并置 RUNNING；adoptAiTriage 懒补建客户上下文、去重合并标签并写 AI_TRIAGE_ADOPTED 审计', async () => {
    const inquiry = Object.assign(new CrmInquiryEntity(), {
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261225-0100',
      siteId: SITE_POENY_ID,
      sourceType: 1,
      accountId: null as string | null,
      contactId: null as string | null,
      opportunityId: null as string | null,
      ownerId: OWNER_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      validityStatus: CRM_VALIDITY_STATUS.PENDING,
      invalidReason: null,
      locale: 'en',
      receivedAt: new Date('2026-12-25T10:00:00Z'),
      sourceSnapshot: {
        submittedContact: {
          fullName: 'Lucas Meyer',
          email: 'lucas.meyer@gmail.com',
        },
      },
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.READY,
      aiTriageTaskId: 'old-task',
      aiTriageSnapshot: {
        analyzedAt: '2026-12-25T10:02:00Z',
        spamRisk: 'LOW',
        intentScore: 86,
        suggestedValidity: CRM_VALIDITY_STATUS.VALID,
        validityReason: '欧洲礼品渠道采购商，定制保温杯诉求清晰',
        suggestedTier: CRM_CUSTOMER_TIER.B,
        suggestedTags: ['礼品批发', 'OEM定制'],
        suggestedIndustry: '企业礼品与户外饮具渠道',
        buyerProfileSummary: '德国企业礼品定制采购商，关注 316 不锈钢保温杯激光刻字。',
        draftReplySubject: 'Re: Custom Vacuum Flask OEM Inquiry',
        draftReplyBodyHtml: '<p>Dear Lucas,</p>',
      },
    })

    const account = Object.assign(new CrmAccountEntity(), {
      id: ACCOUNT_ID,
      accountNo: 'ACC-20261225-0100',
      companyName: 'Meyer Gift GmbH',
      customerTier: CRM_CUSTOMER_TIER.UNRATED,
      tags: ['OEM定制', '欧洲市场'],
      industry: null,
      aiProfileSummary: null,
    })

    const contact = Object.assign(new CrmContactEntity(), {
      id: CONTACT_ID,
      accountId: ACCOUNT_ID,
      fullName: 'Lucas Meyer',
      primaryEmail: 'lucas.meyer@gmail.com',
    })

    const opportunity = Object.assign(new CrmOpportunityEntity(), {
      id: OPP_ID,
      oppNo: 'OPP-20261225-0100',
      accountId: ACCOUNT_ID,
      primaryContactId: CONTACT_ID,
      originSiteId: SITE_POENY_ID,
      ownerId: OWNER_ID,
      stage: CRM_OPPORTUNITY_STAGE.NEW,
    })

    const savedLogs: Partial<CrmActivityLogEntity>[] = []
    const qbExecute = jest.fn(() => Promise.resolve({ affected: 1 }))
    const qbWhere = jest.fn().mockReturnValue({ execute: qbExecute })
    const qbSet = jest.fn().mockReturnValue({ where: qbWhere })
    const qbUpdate = jest.fn().mockReturnValue({ set: qbSet })
    const inquiryRepo = {
      findOne: jest.fn(() => Promise.resolve(inquiry)),
      save: jest.fn((e: CrmInquiryEntity) => Promise.resolve(e)),
      createQueryBuilder: jest.fn(() => ({ update: qbUpdate })),
    }
    const accountRepo = {
      findOne: jest.fn(() => Promise.resolve(account)),
      save: jest.fn((e: CrmAccountEntity) => Promise.resolve(e)),
    }
    const policyRepo = {
      findOne: jest.fn(() => Promise.resolve(Object.assign(new CrmSiteIntakePolicyEntity(), {
        siteId: SITE_POENY_ID,
        directOwnerId: OWNER_ID,
        aiTriageEnabled: true,
        aiWorkerId: WORKER_ID,
      }))),
    }
    const logRepo = {
      create: jest.fn((e: Partial<CrmActivityLogEntity>) => e as CrmActivityLogEntity),
      save: jest.fn((e: CrmActivityLogEntity) => {
        savedLogs.push(e)
        return Promise.resolve(e)
      }),
    }

    const manager = {
      getRepository: (target: unknown) => {
        if (target === CrmInquiryEntity)
          return inquiryRepo
        if (target === CrmAccountEntity)
          return accountRepo
        if (target === CrmSiteIntakePolicyEntity)
          return policyRepo
        if (target === CrmActivityLogEntity)
          return logRepo
        return null
      },
    }
    const dataSource = {
      transaction: <T>(cb: (em: unknown) => Promise<T>) => cb(manager),
      getRepository: manager.getRepository,
    }
    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      assertRecordAccess: jest.fn(() => Promise.resolve()),
    }
    const contextEnsureService = {
      ensureInquiryCrmContext: jest.fn(() => {
        inquiry.accountId = ACCOUNT_ID
        inquiry.contactId = CONTACT_ID
        inquiry.opportunityId = OPP_ID
        return Promise.resolve({ inquiry, account, contact, opportunity })
      }),
    }
    const aiTriagePortRegistry = new CrmAiTriagePortRegistry()
    const dispatchMock = jest.fn(() => Promise.resolve({ taskId: 'new-triage-task-1' }))
    aiTriagePortRegistry.register({
      dispatchInquiryTriage: dispatchMock,
    })

    const inquiryService = new CrmInquiryService(
      inquiryRepo as never,
      { find: () => Promise.resolve([]) } as never,
      { find: () => Promise.resolve([]) } as never,
      { findOne: () => Promise.resolve(opportunity) } as never,
      {} as never,
      { findOne: () => Promise.resolve(null) } as never,
      {} as never,
      dataSource as never,
      siteScopeService as never,
      { getUserPermissionCodes: () => Promise.resolve([CRM_PERMISSION_CODES.INQUIRY_UPDATE]) } as never,
      {} as never,
      {} as never,
      {} as never,
      contextEnsureService as never,
      new CrmMailPortRegistry(),
      new CrmQuotePortRegistry(),
      accountRepo as never,
      aiTriagePortRegistry,
    )

    const triggered = await inquiryService.triggerAiTriage(INQUIRY_ID, OWNER_ID, {})
    expect(siteScopeService.assertRecordAccess).toHaveBeenCalled()
    expect(dispatchMock).toHaveBeenCalledWith(
      {
        inquiryId: INQUIRY_ID,
        siteId: SITE_POENY_ID,
        workerId: WORKER_ID,
        ownerUserId: OWNER_ID,
      },
      undefined,
    )
    expect(triggered).toEqual({
      inquiryId: INQUIRY_ID,
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
      aiTriageTaskId: 'new-triage-task-1',
    })
    // triggerAiTriage 必须使用按列局部 UPDATE，绝不调用整行 save(inquiry)
    expect(qbUpdate).toHaveBeenCalledWith(CrmInquiryEntity)
    expect(qbSet).toHaveBeenCalledWith({
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.RUNNING,
      aiTriageTaskId: 'new-triage-task-1',
    })
    expect(qbWhere).toHaveBeenCalledWith(
      'id = :id AND deleted_at IS NULL AND ai_triage_status <> :readyStatus',
      { id: INQUIRY_ID, readyStatus: CRM_AI_TRIAGE_STATUS.READY },
    )
    expect(inquiryRepo.save).not.toHaveBeenCalled()

    // 模拟预审完成后一键采纳画像、分级、标签与有效性
    inquiry.aiTriageStatus = CRM_AI_TRIAGE_STATUS.READY
    const adopted = await inquiryService.adoptAiTriage(
      INQUIRY_ID,
      {
        companyName: 'Meyer Gift GmbH',
        adoptValidity: true,
      },
      OWNER_ID,
    )

    expect(contextEnsureService.ensureInquiryCrmContext).toHaveBeenCalledWith(
      INQUIRY_ID,
      OWNER_ID,
      { preferredCompanyName: 'Meyer Gift GmbH' },
      expect.anything(),
    )
    expect(account.customerTier).toBe(CRM_CUSTOMER_TIER.B)
    expect(account.tags).toEqual(['OEM定制', '欧洲市场', '礼品批发'])
    expect(account.industry).toBe('企业礼品与户外饮具渠道')
    expect(account.aiProfileSummary).toContain('德国企业礼品定制采购商')
    expect(inquiry.validityStatus).toBe(CRM_VALIDITY_STATUS.VALID)
    expect(adopted.accountSummary?.customerTier).toBe(CRM_CUSTOMER_TIER.B)
    expect(savedLogs.some(log => log.activityType === 'AI_TRIAGE_ADOPTED')).toBe(true)
  })

  it('adoptAiTriage 在 adoptProfile=false（采纳标记公共邮箱垃圾询盘为无效）时不触发懒补建客户主档与商机', async () => {
    const spamInquiry = Object.assign(new CrmInquiryEntity(), {
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261225-0199',
      siteId: SITE_POENY_ID,
      sourceType: 1,
      accountId: null as string | null,
      contactId: null as string | null,
      opportunityId: null as string | null,
      ownerId: OWNER_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      validityStatus: CRM_VALIDITY_STATUS.PENDING,
      invalidReason: null as string | null,
      locale: 'en',
      receivedAt: new Date('2026-12-25T12:00:00Z'),
      sourceSnapshot: {
        submittedContact: {
          fullName: 'SEO Spammer',
          email: 'spam.seo.links@gmail.com',
        },
      },
      aiTriageStatus: CRM_AI_TRIAGE_STATUS.READY,
      aiTriageTaskId: 'spam-task-1',
      aiTriageSnapshot: {
        analyzedAt: '2026-12-25T12:01:00Z',
        spamRisk: 'HIGH',
        intentScore: 5,
        suggestedValidity: CRM_VALIDITY_STATUS.INVALID,
        validityReason: '典型外链推销垃圾广告，与保温杯采购无关',
        suggestedTier: CRM_CUSTOMER_TIER.D,
        suggestedTags: ['垃圾推销'],
        buyerProfileSummary: '外链广告群发账号',
        draftReplySubject: '',
        draftReplyBodyHtml: '',
      },
    })

    const savedLogs: Partial<CrmActivityLogEntity>[] = []
    const inquiryRepo = {
      findOne: jest.fn(() => Promise.resolve(spamInquiry)),
      save: jest.fn((e: CrmInquiryEntity) => Promise.resolve(e)),
    }
    const accountRepo = {
      findOne: jest.fn(() => Promise.resolve(null)),
      save: jest.fn(),
    }
    const logRepo = {
      create: jest.fn((e: Partial<CrmActivityLogEntity>) => e as CrmActivityLogEntity),
      save: jest.fn((e: CrmActivityLogEntity) => {
        savedLogs.push(e)
        return Promise.resolve(e)
      }),
    }
    const manager = {
      getRepository: (target: unknown) => {
        if (target === CrmInquiryEntity)
          return inquiryRepo
        if (target === CrmAccountEntity)
          return accountRepo
        if (target === CrmActivityLogEntity)
          return logRepo
        return null
      },
    }
    const dataSource = {
      transaction: <T>(cb: (em: unknown) => Promise<T>) => cb(manager),
      getRepository: manager.getRepository,
    }
    const siteScopeService = {
      assertSiteAccess: jest.fn(() => Promise.resolve()),
      assertRecordAccess: jest.fn(() => Promise.resolve()),
    }
    const contextEnsureService = {
      ensureInquiryCrmContext: jest.fn(),
    }

    const inquiryService = new CrmInquiryService(
      inquiryRepo as never,
      { find: () => Promise.resolve([]) } as never,
      { find: () => Promise.resolve([]) } as never,
      { findOne: () => Promise.resolve(null) } as never,
      {} as never,
      { findOne: () => Promise.resolve(null) } as never,
      {} as never,
      dataSource as never,
      siteScopeService as never,
      { getUserPermissionCodes: () => Promise.resolve([CRM_PERMISSION_CODES.INQUIRY_UPDATE]) } as never,
      {} as never,
      {} as never,
      {} as never,
      contextEnsureService as never,
      new CrmMailPortRegistry(),
      new CrmQuotePortRegistry(),
      accountRepo as never,
    )

    const result = await inquiryService.adoptAiTriage(
      INQUIRY_ID,
      {
        adoptProfile: false,
        adoptValidity: true,
      },
      OWNER_ID,
    )

    expect(siteScopeService.assertRecordAccess).toHaveBeenCalled()
    expect(contextEnsureService.ensureInquiryCrmContext).not.toHaveBeenCalled()
    expect(accountRepo.save).not.toHaveBeenCalled()
    expect(spamInquiry.accountId).toBeNull()
    expect(spamInquiry.contactId).toBeNull()
    expect(spamInquiry.opportunityId).toBeNull()
    expect(spamInquiry.validityStatus).toBe(CRM_VALIDITY_STATUS.INVALID)
    expect(spamInquiry.invalidReason).toBe('典型外链推销垃圾广告，与保温杯采购无关')
    expect(result.accountSummary).toBeNull()
    expect(savedLogs).toEqual([
      expect.objectContaining({
        accountId: null,
        opportunityId: null,
        inquiryId: INQUIRY_ID,
        activityType: 'AI_TRIAGE_ADOPTED',
      }),
    ])
  })
})

describe('MailCrmPortService.inspectSiteMailReadiness 站点邮箱链路三要素检查', () => {
  it('同时具备启用收件路由、健康物理邮箱与已验证默认发信身份时返回 ready=true，任一缺失时返回对应原因', async () => {
    const senderRepo = {
      findOne: jest.fn<() => Promise<MailSenderIdentityEntity | null>>(),
    }
    const routeRepo = {
      find: jest.fn<() => Promise<MailRouteRuleEntity[]>>(),
    }
    const mailboxRepo = {
      find: jest.fn<() => Promise<MailMailboxEntity[]>>(),
    }

    const port = new MailCrmPortService(
      {} as unknown as never,
      {} as unknown as never,
      senderRepo as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      routeRepo as never,
      mailboxRepo as never,
    )

    routeRepo.find.mockResolvedValueOnce([
      Object.assign(new MailRouteRuleEntity(), {
        id: 'route-1',
        siteId: SITE_POENY_ID,
        mailboxId: 'mb-1',
        isEnabled: true,
      }),
    ])
    senderRepo.findOne.mockResolvedValueOnce(
      Object.assign(new MailSenderIdentityEntity(), {
        id: 'sender-1',
        siteId: SITE_POENY_ID,
        mailboxId: 'mb-1',
        fromEmail: 'sales@poenyhome.com',
        isDefault: true,
        isVerified: true,
      }),
    )
    mailboxRepo.find.mockResolvedValueOnce([
      Object.assign(new MailMailboxEntity(), {
        id: 'mb-1',
        isEnabled: true,
        healthStatus: MAIL_HEALTH_STATUS.HEALTHY,
      }),
    ])

    const ok = await port.inspectSiteMailReadiness(SITE_POENY_ID)
    expect(ok).toEqual({
      ready: true,
      routeBound: true,
      mailboxHealthy: true,
      defaultSenderReady: true,
      senderEmail: 'sales@poenyhome.com',
      reason: null,
    })

    // 物理邮箱凭据错误时应报告未就绪
    routeRepo.find.mockResolvedValueOnce([
      Object.assign(new MailRouteRuleEntity(), {
        id: 'route-1',
        siteId: SITE_SAFETY_ID,
        mailboxId: 'mb-bad',
        isEnabled: true,
      }),
    ])
    senderRepo.findOne.mockResolvedValueOnce(null)
    mailboxRepo.find.mockResolvedValueOnce([
      Object.assign(new MailMailboxEntity(), {
        id: 'mb-bad',
        isEnabled: true,
        healthStatus: MAIL_HEALTH_STATUS.CREDENTIAL_ERROR,
      }),
    ])

    const unready = await port.inspectSiteMailReadiness(SITE_SAFETY_ID)
    expect(unready.ready).toBe(false)
    expect(unready.routeBound).toBe(true)
    expect(unready.mailboxHealthy).toBe(false)
    expect(unready.defaultSenderReady).toBe(false)
    expect(unready.reason).toContain('物理邮箱')
  })
})
