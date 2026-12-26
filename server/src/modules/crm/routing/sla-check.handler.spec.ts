import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { DataSource, EntityManager } from 'typeorm'
import type { Repository } from 'typeorm'

import type { CrmRoutingService } from './routing.service'
import { CrmSlaCheckHandler } from './sla-check.handler'
import type { NotificationService } from '../../notification/notification.service'
import { CRM_ASSIGNMENT_STATUS, CRM_VALIDITY_STATUS } from '../crm.constants'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmSlaPolicyEntity } from '../entities/crm-sla-policy.entity'

function makeInquiry(overrides: Partial<CrmInquiryEntity> = {}): CrmInquiryEntity {
  const inquiry = new CrmInquiryEntity()
  inquiry.id = overrides.id ?? 'inq-1'
  inquiry.siteId = overrides.siteId ?? 'site-1'
  inquiry.inquiryNo = overrides.inquiryNo ?? 'INQ-20261213-000001'
  inquiry.assignmentStatus = overrides.assignmentStatus ?? CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
  inquiry.validityStatus = overrides.validityStatus ?? CRM_VALIDITY_STATUS.PENDING
  inquiry.ownerId = overrides.ownerId !== undefined ? overrides.ownerId : 'sales-old'
  inquiry.opportunityId = overrides.opportunityId ?? 'opp-1'
  inquiry.acceptDeadlineAt = overrides.acceptDeadlineAt ?? new Date('2026-12-13T07:00:00Z')
  return inquiry
}

function makePolicy(autoReassign = true): CrmSlaPolicyEntity {
  return {
    id: 'policy-1',
    siteId: 'site-1',
    isEnabled: true,
    autoReassignOnAcceptTimeout: autoReassign,
    warnBeforeMinutes: 15,
    escalateUserId: 'supervisor-1',
  } as unknown as CrmSlaPolicyEntity
}

describe('CrmSlaCheckHandler 超时自动改派', () => {
  let inquiryRepo: { find: jest.Mock<() => Promise<CrmInquiryEntity[]>> }
  let oppRepo: { find: jest.Mock }
  let policyRepo: { find: jest.Mock<() => Promise<CrmSlaPolicyEntity[]>> }
  let txRepos: Record<string, {
    update: jest.Mock<(criteria?: unknown, patch?: unknown) => Promise<{ affected: number }>>
    save: jest.Mock<(entity?: unknown) => Promise<unknown>>
    create?: jest.Mock<(entity?: Record<string, unknown>) => Record<string, unknown>>
    createQueryBuilder?: jest.Mock
  }>
  let routingService: { resolveRouting: jest.Mock, computeDeadlines: jest.Mock }
  let notificationService: { dispatchNotification: jest.Mock }
  let dataSource: { transaction: jest.Mock }
  let handler: CrmSlaCheckHandler

  function buildManager(): EntityManager {
    const entityRepo = (name: string) => txRepos[name] ?? { update: jest.fn(), save: jest.fn() }
    return {
      getRepository: (target: { name: string }) => entityRepo(target.name),
    } as unknown as EntityManager
  }

  beforeEach(() => {
    inquiryRepo = { find: jest.fn<() => Promise<CrmInquiryEntity[]>>().mockResolvedValue([]) }
    oppRepo = { find: jest.fn<() => Promise<CrmOpportunityEntity[]>>().mockResolvedValue([]) }
    policyRepo = { find: jest.fn<() => Promise<CrmSlaPolicyEntity[]>>().mockResolvedValue([makePolicy()]) }
    const updateOk = () => Promise.resolve({ affected: 1 })
    txRepos = {
      CrmInquiryEntity: {
        update: jest.fn<() => Promise<{ affected: number }>>().mockImplementation(updateOk),
        save: jest.fn(),
      },
      CrmOpportunityEntity: {
        update: jest.fn<() => Promise<{ affected: number }>>().mockImplementation(updateOk),
        save: jest.fn(),
      },
      CrmTodoEntity: {
        update: jest.fn<() => Promise<{ affected: number }>>().mockImplementation(updateOk),
        save: jest.fn(),
        createQueryBuilder: jest.fn(() => ({
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          execute: jest.fn(() => Promise.resolve({ affected: 1 })),
        })),
      },
      CrmActivityLogEntity: {
        update: jest.fn<() => Promise<{ affected: number }>>().mockImplementation(updateOk),
        create: jest.fn((entity: Record<string, unknown>) => entity),
        save: jest.fn((entity: unknown) => Promise.resolve(entity)),
      },
    }
    routingService = {
      resolveRouting: jest.fn(() => Promise.resolve({ ownerId: 'sales-new', routeKind: 'ROUND_ROBIN' })),
      computeDeadlines: jest.fn(() => Promise.resolve({ acceptDeadlineAt: new Date('2026-12-13T08:30:00Z') })),
    }
    notificationService = { dispatchNotification: jest.fn(() => Promise.resolve({})) }
    dataSource = {
      transaction: jest.fn((cb: (manager: EntityManager) => Promise<unknown>) => cb(buildManager())),
    }
    handler = new CrmSlaCheckHandler(
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      policyRepo as unknown as Repository<CrmSlaPolicyEntity>,
      dataSource as unknown as DataSource,
      routingService as unknown as CrmRoutingService,
      notificationService as unknown as NotificationService,
    )
  })

  it('扫描与改派之间已被认领时应放弃改派，不覆盖新负责人也不通知', async () => {
    const inquiry = makeInquiry({ acceptDeadlineAt: new Date('2026-12-12T00:00:00Z') })
    inquiryRepo.find.mockResolvedValueOnce([inquiry])
    // 期间销售已认领：条件更新（原负责人 + 待接单）不命中
    txRepos.CrmInquiryEntity.update.mockResolvedValueOnce({ affected: 0 })

    const outcome = await handler.handle({ payload: { now: '2026-12-13T08:00:00Z' } } as never)

    expect(outcome.outcome).toBe('succeeded')
    const claimCriteria = (txRepos.CrmInquiryEntity.update.mock.calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
    ])[0]
    // 条件更新锁定原负责人与待接单状态
    expect(claimCriteria.ownerId).toBe('sales-old')
    expect(claimCriteria.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT)
    // 放弃改派：商机、待办均不变动，也不向新负责人发改派通知（超时催办由扫描循环保留）
    expect(txRepos.CrmOpportunityEntity.update).not.toHaveBeenCalled()
    expect(txRepos.CrmTodoEntity.update).not.toHaveBeenCalled()
    const reassignNotifies = (notificationService.dispatchNotification.mock.calls as unknown as [[Record<string, unknown>]])
      .filter(([input]) => input.eventType === 'INQUIRY_REASSIGNED')
    expect(reassignNotifies).toHaveLength(0)
  })

  it('超时且仍待接单时应改派给新负责人并推进商机、待办与通知', async () => {
    inquiryRepo.find.mockResolvedValueOnce([
      makeInquiry({ acceptDeadlineAt: new Date('2026-12-12T00:00:00Z') }),
    ])

    const outcome = await handler.handle({ payload: { now: '2026-12-13T08:00:00Z' } } as never)

    expect(outcome.outcome).toBe('succeeded')
    const [, patch] = txRepos.CrmInquiryEntity.update.mock.calls[0] as unknown as [
      Record<string, unknown>,
      { ownerId: string, assignmentStatus: number },
    ]
    expect(patch.ownerId).toBe('sales-new')
    expect(patch.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT)
    expect(txRepos.CrmOpportunityEntity.update).toHaveBeenCalledWith(
      { id: 'opp-1' },
      { ownerId: 'sales-new' },
    )
    // 待办迁移走 createQueryBuilder 条件更新链
    expect(txRepos.CrmTodoEntity.createQueryBuilder).toHaveBeenCalled()
    expect(notificationService.dispatchNotification).toHaveBeenCalledWith(expect.objectContaining({
      recipientUserId: 'sales-new',
      eventType: 'INQUIRY_REASSIGNED',
      deepLinkPath: '/crm/inquiry?inquiryId=inq-1',
    }))
  })

  it('无负责人的待接单询盘应跳过不改派', async () => {
    inquiryRepo.find.mockResolvedValueOnce([makeInquiry({ ownerId: null })])

    await handler.handle({ payload: { now: '2026-12-13T08:00:00Z' } } as never)

    expect(routingService.resolveRouting).not.toHaveBeenCalled()
    expect(txRepos.CrmInquiryEntity.update).not.toHaveBeenCalled()
  })
})
