import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { CrmInquiryService } from './inquiry.service'
import type { NotificationService } from '../../notification/notification.service'
import { UserEntity } from '../../system/entities/user.entity'
import type { PermissionService } from '../../system/permission.service'
import type { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_ASSIGNMENT_STATUS,
  CRM_MATCH_REVIEW_TYPE,
  CRM_OPPORTUNITY_STAGE,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
} from '../crm.constants'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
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
const OPP_ID = '00000000-0000-4000-8000-000000000302'
const USER_A = '00000000-0000-4000-8000-000000000011'
const USER_B = '00000000-0000-4000-8000-000000000012'
const MANAGER_ID = '00000000-0000-4000-8000-000000000001'

function createUpdateQbMock(affected: number) {
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn<() => Promise<{ affected: number }>>().mockResolvedValue({ affected }),
  }
  return qb
}

describe('CrmInquiryService 并发原子认领与改派联动', () => {
  let service: CrmInquiryService
  let inquiryRepo: {
    findOne: jest.Mock<() => Promise<CrmInquiryEntity | null>>
  }
  let itemRepo: { find: jest.Mock<() => Promise<CrmInquiryItemEntity[]>> }
  let attachmentRepo: { find: jest.Mock<() => Promise<CrmInquiryAttachmentEntity[]>> }
  let oppRepo: { find: jest.Mock<() => Promise<CrmOpportunityEntity[]>> }
  let todoRepo: { find: jest.Mock<() => Promise<CrmTodoEntity[]>> }
  let reviewRepo: { findOne: jest.Mock<() => Promise<CrmMatchReviewEntity | null>> }
  let userRepo: { findOne: jest.Mock<() => Promise<UserEntity | null>> }

  let txInqUpdateQb: ReturnType<typeof createUpdateQbMock>
  let txTodoUpdateQb: ReturnType<typeof createUpdateQbMock>
  let txInqRepo: {
    createQueryBuilder: jest.Mock
    findOneByOrFail: jest.Mock<() => Promise<CrmInquiryEntity>>
    save: jest.Mock<(e: CrmInquiryEntity) => Promise<CrmInquiryEntity>>
  }
  let txOppRepo: {
    findOne: jest.Mock<() => Promise<CrmOpportunityEntity | null>>
    save: jest.Mock<(e: CrmOpportunityEntity) => Promise<CrmOpportunityEntity>>
    update: jest.Mock<() => Promise<void>>
  }
  let txTodoRepo: {
    createQueryBuilder: jest.Mock
    create: jest.Mock<(e: Partial<CrmTodoEntity>) => CrmTodoEntity>
    save: jest.Mock<(e: CrmTodoEntity) => Promise<CrmTodoEntity>>
  }
  let txLogRepo: {
    create: jest.Mock<(e: Partial<CrmActivityLogEntity>) => CrmActivityLogEntity>
    save: jest.Mock<(e: CrmActivityLogEntity) => Promise<CrmActivityLogEntity>>
  }

  let siteScopeService: {
    assertSiteAccess: jest.Mock<SiteScopeService['assertSiteAccess']>
    assertRecordAccess: jest.Mock<SiteScopeService['assertRecordAccess']>
    getScopeContext: jest.Mock<SiteScopeService['getScopeContext']>
  }
  let permissionService: {
    getUserPermissionCodes: jest.Mock<PermissionService['getUserPermissionCodes']>
  }
  let routingService: {
    computeDeadlines: jest.Mock<CrmRoutingService['computeDeadlines']>
  }
  let notificationService: {
    dispatchNotification: jest.Mock<NotificationService['dispatchNotification']>
  }

  beforeEach(() => {
    inquiryRepo = {
      findOne: jest.fn<() => Promise<CrmInquiryEntity | null>>(),
    }
    itemRepo = { find: jest.fn<() => Promise<CrmInquiryItemEntity[]>>().mockResolvedValue([]) }
    attachmentRepo = { find: jest.fn<() => Promise<CrmInquiryAttachmentEntity[]>>().mockResolvedValue([]) }
    oppRepo = { find: jest.fn<() => Promise<CrmOpportunityEntity[]>>().mockResolvedValue([]) }
    todoRepo = { find: jest.fn<() => Promise<CrmTodoEntity[]>>().mockResolvedValue([]) }
    reviewRepo = { findOne: jest.fn<() => Promise<CrmMatchReviewEntity | null>>().mockResolvedValue(null) }
    userRepo = { findOne: jest.fn<() => Promise<UserEntity | null>>() }

    txInqUpdateQb = createUpdateQbMock(1)
    txTodoUpdateQb = createUpdateQbMock(2)

    txInqRepo = {
      createQueryBuilder: jest.fn(() => txInqUpdateQb),
      findOneByOrFail: jest.fn<() => Promise<CrmInquiryEntity>>(),
      save: jest.fn((e: CrmInquiryEntity) => Promise.resolve(e)),
    }
    txOppRepo = {
      findOne: jest.fn<() => Promise<CrmOpportunityEntity | null>>(),
      save: jest.fn((e: CrmOpportunityEntity) => Promise.resolve(e)),
      update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    }
    txTodoRepo = {
      createQueryBuilder: jest.fn(() => txTodoUpdateQb),
      create: jest.fn((e: Partial<CrmTodoEntity>) => ({ id: 'todo-new', ...e }) as CrmTodoEntity),
      save: jest.fn((e: CrmTodoEntity) => Promise.resolve(e)),
    }
    txLogRepo = {
      create: jest.fn((e: Partial<CrmActivityLogEntity>) => ({ id: 'log-1', ...e }) as CrmActivityLogEntity),
      save: jest.fn((e: CrmActivityLogEntity) => Promise.resolve(e)),
    }

    const repoMap = new Map<unknown, unknown>([
      [CrmInquiryEntity, txInqRepo],
      [CrmOpportunityEntity, txOppRepo],
      [CrmTodoEntity, txTodoRepo],
      [CrmActivityLogEntity, txLogRepo],
    ])

    const txManager = {
      getRepository: (entity: unknown) => repoMap.get(entity),
    } as unknown as EntityManager

    const dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(txManager)),
    } as unknown as DataSource

    siteScopeService = {
      assertSiteAccess: jest.fn<SiteScopeService['assertSiteAccess']>().mockResolvedValue(undefined),
      assertRecordAccess: jest.fn<SiteScopeService['assertRecordAccess']>().mockResolvedValue(undefined),
      getScopeContext: jest.fn<SiteScopeService['getScopeContext']>(),
    }

    permissionService = {
      getUserPermissionCodes: jest.fn<PermissionService['getUserPermissionCodes']>().mockResolvedValue([]),
    }

    routingService = {
      computeDeadlines: jest.fn<CrmRoutingService['computeDeadlines']>().mockResolvedValue({
        acceptDeadlineAt: new Date('2026-12-12T10:00:00Z'),
        firstReplyDeadlineAt: new Date('2026-12-12T14:00:00Z'),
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

    service = new CrmInquiryService(
      inquiryRepo as unknown as Repository<CrmInquiryEntity>,
      itemRepo as unknown as Repository<CrmInquiryItemEntity>,
      attachmentRepo as unknown as Repository<CrmInquiryAttachmentEntity>,
      oppRepo as unknown as Repository<CrmOpportunityEntity>,
      todoRepo as unknown as Repository<CrmTodoEntity>,
      reviewRepo as unknown as Repository<CrmMatchReviewEntity>,
      userRepo as unknown as Repository<UserEntity>,
      dataSource,
      siteScopeService as unknown as SiteScopeService,
      permissionService as unknown as PermissionService,
      {} as CrmIntakeService,
      routingService as unknown as CrmRoutingService,
      notificationService as unknown as NotificationService,
    )
  })

  it('并发条件认领冲突（affected=0）时应立即抛出 INQUIRY_ALREADY_CLAIMED', async () => {
    inquiryRepo.findOne.mockResolvedValue({
      id: INQUIRY_ID,
      siteId: SITE_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
      ownerId: null,
    } as CrmInquiryEntity)

    txInqUpdateQb.execute.mockResolvedValue({ affected: 0 })

    await expect(service.claimInquiry(INQUIRY_ID, USER_A)).rejects.toMatchObject({
      code: CrmErrorCode.INQUIRY_ALREADY_CLAIMED.code,
      status: 409,
    })
  })

  it('原子认领成功时应推进商机阶段至需求确认并流转待办至待首复', async () => {
    inquiryRepo.findOne.mockResolvedValue({
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261211-0001',
      siteId: SITE_ID,
      opportunityId: OPP_ID,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
      ownerId: null,
    } as CrmInquiryEntity)

    txInqUpdateQb.execute.mockResolvedValue({ affected: 1 })
    txInqRepo.findOneByOrFail.mockResolvedValue({
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261211-0001',
      siteId: SITE_ID,
      opportunityId: OPP_ID,
      ownerId: USER_A,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
      firstReplyDeadlineAt: new Date('2026-12-12T14:00:00Z'),
    } as CrmInquiryEntity)
    txOppRepo.findOne.mockResolvedValue({
      id: OPP_ID,
      ownerId: null,
      stage: CRM_OPPORTUNITY_STAGE.NEW,
    } as CrmOpportunityEntity)

    const result = await service.claimInquiry(INQUIRY_ID, USER_A)

    expect(result.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.ACCEPTED)
    expect(result.ownerId).toBe(USER_A)
    expect(txOppRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: USER_A,
        stage: CRM_OPPORTUNITY_STAGE.QUALIFYING,
      }),
    )
    expect(txTodoRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        todoType: CRM_TODO_TYPE.FIRST_REPLY,
        assigneeId: USER_A,
        status: CRM_TODO_STATUS.PENDING,
      }),
    )
  })

  it('主管改派应单事务同步更新询盘、商机负责人及全部未关闭待办归属', async () => {
    inquiryRepo.findOne.mockResolvedValue({
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261211-0001',
      siteId: SITE_ID,
      opportunityId: OPP_ID,
      ownerId: USER_A,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
    } as CrmInquiryEntity)

    userRepo.findOne.mockResolvedValue({
      id: USER_B,
      username: 'sales_b',
      status: true,
    } as UserEntity)

    const result = await service.reassignInquiry(
      INQUIRY_ID,
      { newOwnerId: USER_B, reason: '工作负载平衡改派' },
      MANAGER_ID,
    )

    expect(result.ownerId).toBe(USER_B)
    expect(result.assignmentStatus).toBe(CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT)
    expect(txOppRepo.update).toHaveBeenCalledWith({ id: OPP_ID }, { ownerId: USER_B })
    expect(txTodoUpdateQb.set).toHaveBeenCalledWith({ assigneeId: USER_B })
    expect(notificationService.dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: USER_B, bizId: INQUIRY_ID }),
      expect.anything(),
    )
  })

  it('低权限销售查看跨站争议询盘详情时应返回脱敏跨站提示而不泄露跨站明细', async () => {
    inquiryRepo.findOne.mockResolvedValue({
      id: INQUIRY_ID,
      inquiryNo: 'INQ-20261211-0009',
      siteId: SITE_ID,
      accountId: null,
      contactId: null,
      ownerId: null,
      assignmentStatus: CRM_ASSIGNMENT_STATUS.DISPUTED,
    } as CrmInquiryEntity)
    reviewRepo.findOne.mockResolvedValue({
      id: 'rev-1',
      inquiryId: INQUIRY_ID,
      reviewType: CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT,
    } as CrmMatchReviewEntity)
    permissionService.getUserPermissionCodes.mockResolvedValue(['crm:inquiry:query'])

    const detail = await service.getDetail(INQUIRY_ID, USER_A)
    expect(detail.crossSiteNotice).toBe('存在跨站关联待主管裁决')
    expect(detail.accountId).toBeNull()
  })
})
