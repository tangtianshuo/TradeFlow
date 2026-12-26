import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_ACCOUNT_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_CUSTOMER_TIER,
  CRM_FOLLOW_UP_CHANNEL,
  CRM_IDENTITY_TYPE,
  CRM_INQUIRY_SOURCE,
  CRM_OPPORTUNITY_STAGE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmAccountService } from './account.service'
import { CrmContextEnsureService } from './crm-context-ensure.service'
import { CrmFollowUpController } from './follow-up.controller'
import { CrmFollowUpService } from './follow-up.service'

const SITE_ID = '00000000-0000-4000-8000-000000000201'
const USER_ID = '00000000-0000-4000-8000-000000000011'

interface InMemoryStore<T extends { id: string }> {
  rows: T[]
  repo: {
    findOne: jest.Mock<(opts?: { where?: Record<string, unknown> }) => Promise<T | null>>
    find: jest.Mock<(opts?: { where?: Record<string, unknown> | Record<string, unknown>[] }) => Promise<T[]>>
    create: jest.Mock<(data?: Partial<T>) => T>
    save: jest.Mock<(entity: T | T[]) => Promise<T | T[]>>
    update: jest.Mock<(criteria: Record<string, unknown>, patch: Partial<T>) => Promise<{ affected: number }>>
    softDelete: jest.Mock<(criteria: string | Record<string, unknown>) => Promise<{ affected: number }>>
    softRemove: jest.Mock<(entity: T | T[]) => Promise<T | T[]>>
  }
}

function matchesWhere<T extends object>(row: T, where?: Record<string, unknown>): boolean {
  if (!where)
    return true
  return Object.entries(where).every(([k, expected]) => {
    const actual = (row as Record<string, unknown>)[k]
    if (expected && typeof expected === 'object' && '_type' in (expected as Record<string, unknown>)) {
      const op = expected as { _type: string, _value?: unknown }
      if (op._type === 'isNull')
        return actual === null || actual === undefined
      if (op._type === 'in' && Array.isArray(op._value))
        return op._value.includes(actual)
    }
    return actual === expected
  })
}

function createInMemoryRepo<T extends { id: string }>(prefix: string): InMemoryStore<T> {
  let seq = 1
  const rows: T[] = []

  const findMatching = (where?: Record<string, unknown> | Record<string, unknown>[]) => {
    if (!where)
      return [...rows]
    if (Array.isArray(where))
      return rows.filter(row => where.some(clause => matchesWhere(row, clause)))
    return rows.filter(row => matchesWhere(row, where))
  }

  const removeMatching = (criteria: string | Record<string, unknown>): number => {
    const before = rows.length
    const keep = typeof criteria === 'string'
      ? rows.filter(r => r.id !== criteria)
      : rows.filter(r => !matchesWhere(r, criteria))
    rows.length = 0
    rows.push(...keep)
    return before - rows.length
  }

  const repo = {
    findOne: jest.fn((opts?: { where?: Record<string, unknown> }) => {
      const hit = findMatching(opts?.where)[0]
      return Promise.resolve(hit ?? null)
    }),
    find: jest.fn((opts?: { where?: Record<string, unknown> | Record<string, unknown>[] }) => {
      return Promise.resolve(findMatching(opts?.where))
    }),
    create: jest.fn((data?: Partial<T>) => ({
      id: `00000000-0000-4000-8000-${prefix}${String(seq++).padStart(8, '0')}`,
      createTime: new Date('2026-12-25T10:00:00.000Z'),
      updateTime: new Date('2026-12-25T10:00:00.000Z'),
      ...data,
    }) as unknown as T),
    save: jest.fn((entity: T | T[]) => {
      const saveOne = (item: T): T => {
        const idx = rows.findIndex(r => r.id === item.id)
        if (idx >= 0)
          rows[idx] = item
        else
          rows.push(item)
        return item
      }
      return Promise.resolve(Array.isArray(entity) ? entity.map(saveOne) : saveOne(entity))
    }),
    update: jest.fn((criteria: Record<string, unknown>, patch: Partial<T>) => {
      let affected = 0
      for (const row of rows) {
        if (matchesWhere(row, criteria)) {
          Object.assign(row, patch)
          affected++
        }
      }
      return Promise.resolve({ affected })
    }),
    softDelete: jest.fn((criteria: string | Record<string, unknown>) => {
      return Promise.resolve({ affected: removeMatching(criteria) })
    }),
    softRemove: jest.fn((entity: T | T[]) => {
      const items = Array.isArray(entity) ? entity : [entity]
      for (const item of items)
        removeMatching(item.id)
      return Promise.resolve(entity)
    }),
  }

  return { rows, repo }
}

describe('CRM 懒补建上下文、联系人 CRUD 与跟进小记闭环', () => {
  let accountStore: InMemoryStore<CrmAccountEntity>
  let contactStore: InMemoryStore<CrmContactEntity>
  let identityStore: InMemoryStore<CrmContactIdentityEntity>
  let inquiryStore: InMemoryStore<CrmInquiryEntity>
  let oppStore: InMemoryStore<CrmOpportunityEntity>
  let todoStore: InMemoryStore<CrmTodoEntity>
  let logStore: InMemoryStore<CrmActivityLogEntity>

  let siteScopeService: {
    assertSiteAccess: jest.Mock<SiteScopeService['assertSiteAccess']>
    assertRecordAccess: jest.Mock<SiteScopeService['assertRecordAccess']>
    getScopeContext: jest.Mock<SiteScopeService['getScopeContext']>
  }

  let contextEnsureService: CrmContextEnsureService
  let accountService: CrmAccountService
  let followUpService: CrmFollowUpService
  let followUpController: CrmFollowUpController

  beforeEach(() => {
    accountStore = createInMemoryRepo<CrmAccountEntity>('acc0')
    contactStore = createInMemoryRepo<CrmContactEntity>('cnt0')
    identityStore = createInMemoryRepo<CrmContactIdentityEntity>('idn0')
    inquiryStore = createInMemoryRepo<CrmInquiryEntity>('inq0')
    oppStore = createInMemoryRepo<CrmOpportunityEntity>('opp0')
    todoStore = createInMemoryRepo<CrmTodoEntity>('tod0')
    logStore = createInMemoryRepo<CrmActivityLogEntity>('log0')

    const repoMap = new Map<unknown, unknown>([
      [CrmAccountEntity, accountStore.repo],
      [CrmContactEntity, contactStore.repo],
      [CrmContactIdentityEntity, identityStore.repo],
      [CrmInquiryEntity, inquiryStore.repo],
      [CrmOpportunityEntity, oppStore.repo],
      [CrmTodoEntity, todoStore.repo],
      [CrmActivityLogEntity, logStore.repo],
    ])

    const manager = {
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as EntityManager

    const dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(manager)),
    } as unknown as DataSource

    siteScopeService = {
      assertSiteAccess: jest.fn<SiteScopeService['assertSiteAccess']>().mockResolvedValue(undefined),
      assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
      getScopeContext: jest.fn<SiteScopeService['getScopeContext']>(),
    }

    contextEnsureService = new CrmContextEnsureService(
      dataSource,
      siteScopeService as unknown as SiteScopeService,
    )

    accountService = new CrmAccountService(
      accountStore.repo as unknown as Repository<CrmAccountEntity>,
      contactStore.repo as unknown as Repository<CrmContactEntity>,
      logStore.repo as unknown as Repository<CrmActivityLogEntity>,
      dataSource,
      siteScopeService as unknown as SiteScopeService,
      identityStore.repo as unknown as Repository<CrmContactIdentityEntity>,
    )

    followUpService = new CrmFollowUpService(
      dataSource,
      siteScopeService as unknown as SiteScopeService,
      contextEnsureService,
    )

    followUpController = new CrmFollowUpController(followUpService, accountService)
  })

  describe('CrmContextEnsureService.ensureInquiryCrmContext', () => {
    it('Gmail 个人买家询盘（accountId 为空）应原子补建个人待补公司客户并幂等复用', async () => {
      const contact = contactStore.repo.create({
        accountId: null,
        fullName: 'Daniel Green',
        jobTitle: null,
        primaryEmail: 'daniel.green@gmail.com',
        phone: '+15551234',
        locale: 'en',
        ownerId: USER_ID,
        isPrimary: true,
      })
      await contactStore.repo.save(contact)

      const opp = oppStore.repo.create({
        oppNo: 'OPP-20261225-0001',
        title: 'Daniel Green 采购咨询',
        accountId: null,
        primaryContactId: contact.id,
        originSiteId: SITE_ID,
        ownerId: USER_ID,
        stage: CRM_OPPORTUNITY_STAGE.NEW,
        currency: 'USD',
      })
      await oppStore.repo.save(opp)

      const inquiry = inquiryStore.repo.create({
        inquiryNo: 'INQ-20261225-0001',
        siteId: SITE_ID,
        sourceType: CRM_INQUIRY_SOURCE.FORM,
        accountId: null,
        contactId: contact.id,
        opportunityId: opp.id,
        ownerId: USER_ID,
        assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
        validityStatus: CRM_VALIDITY_STATUS.PENDING,
        locale: 'en',
        countryCode: 'US',
        messageBody: 'Interested in custom bottles',
        sourceSnapshot: {
          submittedContact: {
            fullName: 'Daniel Green',
            email: 'daniel.green@gmail.com',
            phone: '+15551234',
            companyName: null,
          },
        },
        receivedAt: new Date('2026-12-25T09:00:00Z'),
      })
      await inquiryStore.repo.save(inquiry)

      const first = await contextEnsureService.ensureInquiryCrmContext(inquiry.id, USER_ID)

      expect(inquiryStore.repo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: inquiry.id },
          lock: { mode: 'pessimistic_write' },
        }),
      )
      expect(siteScopeService.assertRecordAccess).toHaveBeenCalled()
      expect(first.account.companyName).toBe('Daniel Green (个人/待补公司)')
      expect(first.account.emailDomain).toBeNull()
      expect(first.account.primarySiteId).toBe(SITE_ID)
      expect(first.account.ownerId).toBe(USER_ID)
      expect(first.contact.accountId).toBe(first.account.id)
      expect(first.opportunity.accountId).toBe(first.account.id)
      expect(first.inquiry.accountId).toBe(first.account.id)
      expect(accountStore.rows).toHaveLength(1)

      // 第二次调用必须完全幂等，不重复建客户/联系人/商机
      const second = await contextEnsureService.ensureInquiryCrmContext(inquiry.id, USER_ID)
      expect(second.account.id).toBe(first.account.id)
      expect(second.contact.id).toBe(first.contact.id)
      expect(second.opportunity.id).toBe(first.opportunity.id)
      expect(accountStore.rows).toHaveLength(1)
      expect(contactStore.rows).toHaveLength(1)
      expect(oppStore.rows).toHaveLength(1)
    })

    it('历史导入询盘（accountId / contactId / opportunityId 全空）应一次性补齐三元组并回写询盘', async () => {
      const legacyInq = inquiryStore.repo.create({
        inquiryNo: 'INQ-LEGACY-0009',
        siteId: SITE_ID,
        sourceType: CRM_INQUIRY_SOURCE.FORM,
        accountId: null,
        contactId: null,
        opportunityId: null,
        ownerId: null,
        assignmentStatus: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
        validityStatus: CRM_VALIDITY_STATUS.PENDING,
        locale: 'en',
        countryCode: 'DE',
        messageBody: 'Legacy backpack inquiry',
        sourceSnapshot: {
          importedLegacy: true,
          buyerName: 'Hans Weber',
          buyerEmail: 'hans.weber@yahoo.com',
          buyerPhone: '+49 170 123456',
          buyerCompany: null,
        },
        receivedAt: new Date('2025-05-01T08:00:00Z'),
      })
      await inquiryStore.repo.save(legacyInq)

      const ensured = await contextEnsureService.ensureInquiryCrmContext(legacyInq.id, USER_ID)

      expect(ensured.contact.fullName).toBe('Hans Weber')
      expect(ensured.contact.primaryEmail).toBe('hans.weber@yahoo.com')
      expect(ensured.account.companyName).toBe('Hans Weber (个人/待补公司)')
      expect(ensured.account.emailDomain).toBeNull()
      expect(ensured.opportunity.originSiteId).toBe(SITE_ID)
      expect(ensured.opportunity.accountId).toBe(ensured.account.id)
      expect(ensured.inquiry.accountId).toBe(ensured.account.id)
      expect(ensured.inquiry.contactId).toBe(ensured.contact.id)
      expect(ensured.inquiry.opportunityId).toBe(ensured.opportunity.id)
      expect(ensured.inquiry.ownerId).toBe(USER_ID)
      expect(identityStore.rows.some(
        i => i.identityType === CRM_IDENTITY_TYPE.EMAIL && i.identityValue === 'hans.weber@yahoo.com',
      )).toBe(true)

      // 再次调用保持幂等
      const again = await contextEnsureService.ensureInquiryCrmContext(legacyInq.id, USER_ID)
      expect(again.account.id).toBe(ensured.account.id)
      expect(accountStore.rows).toHaveLength(1)
      expect(contactStore.rows).toHaveLength(1)
      expect(oppStore.rows).toHaveLength(1)
    })
  })

  describe('客户分层扩展与联系人 CRUD', () => {
    let account: CrmAccountEntity

    beforeEach(async () => {
      account = accountStore.repo.create({
        accountNo: 'ACC-20261225-0001',
        companyName: 'Safety Pro Distribution',
        countryCode: 'US',
        emailDomain: 'safetypro.com',
        website: 'https://safetypro.com',
        ownerId: USER_ID,
        primarySiteId: SITE_ID,
        status: CRM_ACCOUNT_STATUS.ACTIVE,
        mergedIntoId: null,
        customerTier: CRM_CUSTOMER_TIER.UNRATED,
        tags: [],
        industry: null,
        aiProfileSummary: null,
      })
      await accountStore.repo.save(account)
    })

    it('支持更新客户分层、标签、行业与 AI 画像摘要', async () => {
      const vo = await accountService.update(
        account.id,
        {
          customerTier: CRM_CUSTOMER_TIER.A,
          tags: ['OEM定制', '劳保批发商', 'OEM定制'],
          industry: '工业安防设备分销',
          aiProfileSummary: '北美工业劳保渠道商，年采购量稳定。',
        },
        USER_ID,
      )

      expect(vo.customerTier).toBe(CRM_CUSTOMER_TIER.A)
      expect(vo.tags).toEqual(['OEM定制', '劳保批发商'])
      expect(vo.industry).toBe('工业安防设备分销')
      expect(vo.aiProfileSummary).toBe('北美工业劳保渠道商，年采购量稳定。')
    })

    it('联系人新增/编辑严格拦截非共享身份唯一性冲突（CONTACT_IDENTITY_CONFLICT）', async () => {
      const c1 = await accountService.createContact(
        account.id,
        {
          fullName: 'Alice Buyer',
          primaryEmail: 'Alice@SafetyPro.com',
          whatsapp: '+1 (555) 010-9999',
          isPrimary: true,
        },
        USER_ID,
      )
      expect(c1.isPrimary).toBe(true)
      expect(c1.primaryEmail).toBe('alice@safetypro.com')

      // 另一客户或另一联系人绑定同一非共享邮箱 -> 抛 CONTACT_IDENTITY_CONFLICT
      await expect(
        accountService.createContact(
          account.id,
          {
            fullName: 'Duplicate Alice',
            primaryEmail: 'alice@safetypro.com',
          },
          USER_ID,
        ),
      ).rejects.toMatchObject({
        code: CrmErrorCode.CONTACT_IDENTITY_CONFLICT.code,
      })

      // 编辑第二个联系人改为第一个联系人的 WhatsApp -> 同样抛 CONTACT_IDENTITY_CONFLICT
      const c2 = await accountService.createContact(
        account.id,
        {
          fullName: 'Bob Assistant',
          primaryEmail: 'bob@safetypro.com',
        },
        USER_ID,
      )
      await expect(
        followUpController.updateContact(
          c2.id,
          { whatsapp: '+1-555-010-9999' },
          { id: USER_ID, username: 'owner' },
        ),
      ).rejects.toMatchObject({
        code: CrmErrorCode.CONTACT_IDENTITY_CONFLICT.code,
      })
    })

    it('存在其他同客户联系人时禁止直接删除主联系人（CONTACT_PRIMARY_DELETE_FORBIDDEN），切换主联系人后可软删并释放身份占位', async () => {
      const primary = await accountService.createContact(
        account.id,
        {
          fullName: 'Primary Contact',
          primaryEmail: 'lead@safetypro.com',
          isPrimary: true,
        },
        USER_ID,
      )
      const secondary = await accountService.createContact(
        account.id,
        {
          fullName: 'Secondary Contact',
          primaryEmail: 'backup@safetypro.com',
          isPrimary: false,
        },
        USER_ID,
      )

      await expect(
        followUpController.deleteContact(primary.id, { id: USER_ID, username: 'owner' }),
      ).rejects.toMatchObject({
        code: CrmErrorCode.CONTACT_PRIMARY_DELETE_FORBIDDEN.code,
      })

      // 将 secondary 提升为主联系人，primary 自动降为非主联系人
      const promoted = await followUpController.updateContact(
        secondary.id,
        { isPrimary: true },
        { id: USER_ID, username: 'owner' },
      )
      expect(promoted.isPrimary).toBe(true)

      // 此时删除原主联系人成功，且其邮箱身份占位被释放，可重新登记
      await followUpController.deleteContact(primary.id, { id: USER_ID, username: 'owner' })
      expect(contactStore.rows.find(c => c.id === primary.id)).toBeUndefined()

      const recreated = await accountService.createContact(
        account.id,
        {
          fullName: 'Rejoined Lead',
          primaryEmail: 'lead@safetypro.com',
        },
        USER_ID,
      )
      expect(recreated.primaryEmail).toBe('lead@safetypro.com')
    })

    it('局部更新联系人（未传 identities）应保留副邮箱、第二 WhatsApp 及自定义 isSharedMailbox，显式替换主邮箱仅移除旧主邮箱', async () => {
      const created = await accountService.createContact(
        account.id,
        {
          fullName: 'Procurement Desk',
          primaryEmail: 'team@safetypro.com',
          phone: '+15550001',
          whatsapp: '+15550002',
          isPrimary: false,
          identities: [
            {
              identityType: CRM_IDENTITY_TYPE.EMAIL,
              identityValue: 'team@safetypro.com',
              isSharedMailbox: true,
            },
            {
              identityType: CRM_IDENTITY_TYPE.EMAIL,
              identityValue: 'billing-alt@safetypro.com',
              isSharedMailbox: false,
            },
            {
              identityType: CRM_IDENTITY_TYPE.WHATSAPP,
              identityValue: '+15558888',
              isSharedMailbox: false,
            },
          ],
        },
        USER_ID,
      )

      const initTeamEmail = created.identities?.find(i => i.identityValue === 'team@safetypro.com')
      expect(initTeamEmail?.isSharedMailbox).toBe(true)

      // 仅更新 jobTitle 与 isPrimary，不传 identities
      const partialUpdated = await followUpController.updateContact(
        created.id,
        {
          jobTitle: 'VP of Procurement',
          isPrimary: true,
        },
        { id: USER_ID, username: 'owner' },
      )

      expect(partialUpdated.jobTitle).toBe('VP of Procurement')
      expect(partialUpdated.isPrimary).toBe(true)
      const afterPartialValues = (partialUpdated.identities ?? []).map(i => `${i.identityType}:${i.identityValue}`)
      expect(afterPartialValues).toEqual(
        expect.arrayContaining([
          `${CRM_IDENTITY_TYPE.EMAIL}:team@safetypro.com`,
          `${CRM_IDENTITY_TYPE.EMAIL}:billing-alt@safetypro.com`,
          `${CRM_IDENTITY_TYPE.PHONE}:+15550001`,
          `${CRM_IDENTITY_TYPE.WHATSAPP}:+15550002`,
          `${CRM_IDENTITY_TYPE.WHATSAPP}:+15558888`,
        ]),
      )
      const preservedTeamEmail = partialUpdated.identities?.find(i => i.identityValue === 'team@safetypro.com')
      expect(preservedTeamEmail?.isSharedMailbox).toBe(true)

      // 显式替换主邮箱（仍不传 identities）：仅移除旧主邮箱 team@safetypro.com，副邮箱与双 WhatsApp 继续保留
      const emailReplaced = await followUpController.updateContact(
        created.id,
        {
          primaryEmail: 'director@safetypro.com',
        },
        { id: USER_ID, username: 'owner' },
      )
      const afterEmailValues = (emailReplaced.identities ?? []).map(i => `${i.identityType}:${i.identityValue}`)
      expect(afterEmailValues).not.toContain(`${CRM_IDENTITY_TYPE.EMAIL}:team@safetypro.com`)
      expect(afterEmailValues).toEqual(
        expect.arrayContaining([
          `${CRM_IDENTITY_TYPE.EMAIL}:director@safetypro.com`,
          `${CRM_IDENTITY_TYPE.EMAIL}:billing-alt@safetypro.com`,
          `${CRM_IDENTITY_TYPE.PHONE}:+15550001`,
          `${CRM_IDENTITY_TYPE.WHATSAPP}:+15550002`,
          `${CRM_IDENTITY_TYPE.WHATSAPP}:+15558888`,
        ]),
      )
    })
  })

  describe('POST /api/crm/follow-ups 跟进小记、阶段推进与待办联动', () => {
    it('按 inquiryId 登记跟进小记应自动懒补建上下文、写入 MANUAL_FOLLOW_UP、推进商机阶段并创建/更新跟进待办', async () => {
      const legacyInq = inquiryStore.repo.create({
        inquiryNo: 'INQ-20261225-0088',
        siteId: SITE_ID,
        sourceType: CRM_INQUIRY_SOURCE.FORM,
        accountId: null,
        contactId: null,
        opportunityId: null,
        ownerId: USER_ID,
        assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
        validityStatus: CRM_VALIDITY_STATUS.VALID,
        locale: 'en',
        countryCode: 'GB',
        messageBody: 'WhatsApp follow-up needed',
        sourceSnapshot: {
          submittedContact: {
            fullName: 'Oliver Twist',
            email: 'oliver.uk@gmail.com',
            whatsapp: '+447700900077',
          },
        },
        receivedAt: new Date('2026-12-25T10:00:00Z'),
      })
      await inquiryStore.repo.save(legacyInq)

      const firstRes = await followUpController.createFollowUp(
        {
          inquiryId: legacyInq.id,
          channel: CRM_FOLLOW_UP_CHANNEL.WHATSAPP,
          content: '已在 WhatsApp 确认定制 Logo 尺寸与 500 件起订量',
          nextStep: '发送正式双语 PI 报价单',
          nextFollowAt: '2026-12-27T09:00:00.000Z',
          advanceStage: CRM_OPPORTUNITY_STAGE.QUALIFYING,
        },
        { id: USER_ID, username: 'owner' },
      )

      expect(firstRes.accountId).toBeTruthy()
      expect(firstRes.opportunityId).toBeTruthy()
      expect(firstRes.stage).toBe(CRM_OPPORTUNITY_STAGE.QUALIFYING)
      expect(firstRes.todoId).toBeTruthy()

      const manualLogs = logStore.rows.filter(l => l.activityType === 'MANUAL_FOLLOW_UP')
      expect(manualLogs).toHaveLength(1)
      expect(manualLogs[0].metadata).toMatchObject({
        channel: CRM_FOLLOW_UP_CHANNEL.WHATSAPP,
      })

      expect(todoStore.rows).toHaveLength(1)
      expect(todoStore.rows[0]).toMatchObject({
        opportunityId: firstRes.opportunityId,
        todoType: CRM_TODO_TYPE.FOLLOW_UP,
        status: CRM_TODO_STATUS.PENDING,
        assigneeId: USER_ID,
      })
      expect(todoStore.rows[0].dueAt?.toISOString()).toBe('2026-12-27T09:00:00.000Z')

      // 再次登记跟进并调整 nextFollowAt：应复用更新既有未完成跟进待办，而非堆叠重复待办
      const secondRes = await followUpController.createFollowUp(
        {
          opportunityId: firstRes.opportunityId!,
          channel: CRM_FOLLOW_UP_CHANNEL.PHONE,
          content: '电话沟通运费条款，客户希望下周二复核',
          nextStep: '确认海运 CIF 报价',
          nextFollowAt: '2026-12-29T14:00:00.000Z',
          advanceStage: CRM_OPPORTUNITY_STAGE.NEGOTIATING,
        },
        { id: USER_ID, username: 'owner' },
      )

      expect(secondRes.stage).toBe(CRM_OPPORTUNITY_STAGE.NEGOTIATING)
      expect(secondRes.todoId).toBe(firstRes.todoId)
      expect(todoStore.rows).toHaveLength(1)
      expect(todoStore.rows[0].dueAt?.toISOString()).toBe('2026-12-29T14:00:00.000Z')
    })
  })
})
