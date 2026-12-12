import { describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { UserEntity } from '../../system/entities/user.entity'
import { CrmHandoverHookRegistry } from '../crm-ports.registry'
import { CRM_HANDOVER_ITEM_STATUS } from '../crm.constants'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmAfterSalesTaskEntity } from '../entities/crm-after-sales-task.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmHandoverBatchEntity } from '../entities/crm-handover-batch.entity'
import { CrmHandoverItemEntity } from '../entities/crm-handover-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../entities/crm-recommendation-task.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmHandoverService } from './handover.service'
import { calcSlaDeadline, calcWorkDurationSeconds } from './sla.utils'

describe('工作日历 SLA 计算与离职交接服务', () => {
  describe('calcSlaDeadline 与 calcWorkDurationSeconds', () => {
    it('应自动扣除下班时段、午休时段与周末节假日后再累计 SLA 时长', () => {
      const calendar = {
        timezone: 'Asia/Shanghai',
        workDays: [1, 2, 3, 4, 5],
        workShifts: [
          { start: '09:00', end: '12:00' },
          { start: '13:30', end: '18:00' },
        ],
        holidays: ['2026-12-14'], // 2026-12-14 周一为节假日
      }

      // 2026-12-11（周五）17:30 CST = 09:30 UTC，剩余 30 分钟上班，需要 120 分钟：
      // 周五消耗 30 分钟 -> 周六/周日休息 -> 周一(12-14)节假日跳过 -> 周二(12-15) 09:00 CST 开始消耗剩余 90 分钟 -> 10:30 CST (02:30 UTC)
      const startAt = new Date('2026-12-11T09:30:00.000Z')
      const deadline = calcSlaDeadline(startAt, 120, calendar)
      expect(deadline.toISOString()).toBe('2026-12-15T02:30:00.000Z')
    })

    it('同日跨午休时段应精确跳过非营业时间窗口', () => {
      const calendar = {
        timezone: 'UTC',
        workDays: [1, 2, 3, 4, 5],
        workShifts: [
          { start: '09:00', end: '12:00' },
          { start: '13:30', end: '18:00' },
        ],
        holidays: [],
      }

      // 周一 11:30 UTC + 90 分钟 => 上午消耗 30 分钟，跳过 12:00-13:30 午休，下午 13:30 + 60 分钟 = 14:30 UTC
      const startAt = new Date('2026-12-14T11:30:00.000Z')
      const deadline = calcSlaDeadline(startAt, 90, calendar)
      expect(deadline.toISOString()).toBe('2026-12-14T14:30:00.000Z')

      const durationSec = calcWorkDurationSeconds(startAt, deadline, calendar)
      expect(durationSec).toBe(90 * 60)
    })
  })

  describe('CrmHandoverService 一键离职交接', () => {
    const FROM_USER = '00000000-0000-4000-8000-000000000011'
    const TO_USER = '00000000-0000-4000-8000-000000000012'
    const OPERATOR = '00000000-0000-4000-8000-000000000001'

    function createQbMock<T>(rows: T[]) {
      return {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn<() => Promise<T[]>>().mockResolvedValue(rows),
      }
    }

    it('移交人与接手人为同一人时应拒绝并抛 HANDOVER_SAME_USER_FORBIDDEN', async () => {
      const hookRegistry = new CrmHandoverHookRegistry()
      const service = new CrmHandoverService(
        {} as Repository<CrmHandoverBatchEntity>,
        {} as Repository<CrmHandoverItemEntity>,
        {} as Repository<UserEntity>,
        {} as DataSource,
        hookRegistry,
      )

      await expect(
        service.executeHandover({ fromUserId: FROM_USER, toUserId: FROM_USER }, OPERATOR),
      ).rejects.toMatchObject({
        code: CrmErrorCode.HANDOVER_SAME_USER_FORBIDDEN.code,
      })
    })

    it('执行离职交接应在单事务内停用账号、转移全部资产并触发 Mail 交接钩子', async () => {
      const fromUser = { id: FROM_USER, username: 'leaving_sales', status: true } as UserEntity
      const toUser = { id: TO_USER, username: 'successor_sales', status: true } as UserEntity

      const userRepo = {
        findOne: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(where.id === FROM_USER ? fromUser : toUser),
        ),
      }

      const txUserRepo = { save: jest.fn((u: UserEntity) => Promise.resolve(u)) }
      const txAccountRepo = {
        createQueryBuilder: jest.fn(() => createQbMock([
          { id: 'acc-1', accountNo: 'ACC-001', companyName: 'Acme' } as CrmAccountEntity,
        ])),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txContactRepo = {
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txOppRepo = {
        createQueryBuilder: jest.fn(() => createQbMock([
          { id: 'opp-1', oppNo: 'OPP-001' } as CrmOpportunityEntity,
        ])),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txInqRepo = {
        createQueryBuilder: jest.fn(() => createQbMock([
          { id: 'inq-1', inquiryNo: 'INQ-001' } as CrmInquiryEntity,
        ])),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txTodoRepo = {
        createQueryBuilder: jest.fn(() => createQbMock([
          { id: 'todo-1', title: '跟进报价' } as CrmTodoEntity,
        ])),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txAfterSalesRepo = {
        find: jest.fn<() => Promise<CrmAfterSalesTaskEntity[]>>().mockResolvedValue([]),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txRecRepo = {
        find: jest.fn<() => Promise<CrmRecommendationTaskEntity[]>>().mockResolvedValue([]),
        update: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      }
      const txBatchRepo = {
        create: jest.fn((b: Partial<CrmHandoverBatchEntity>) => ({ id: 'batch-1', ...b }) as CrmHandoverBatchEntity),
        save: jest.fn((b: CrmHandoverBatchEntity) => Promise.resolve(b)),
      }
      const txItemRepo = {
        create: jest.fn((i: Partial<CrmHandoverItemEntity>) => ({ id: `item-${Math.random()}`, ...i }) as CrmHandoverItemEntity),
        save: jest.fn((items: CrmHandoverItemEntity[]) => Promise.resolve(items)),
      }
      const txLogRepo = {
        create: jest.fn((l: Partial<CrmActivityLogEntity>) => ({ id: 'log-1', ...l }) as CrmActivityLogEntity),
        save: jest.fn((l: CrmActivityLogEntity) => Promise.resolve(l)),
      }

      const repoMap = new Map<unknown, unknown>([
        [UserEntity, txUserRepo],
        [CrmAccountEntity, txAccountRepo],
        [CrmContactEntity, txContactRepo],
        [CrmOpportunityEntity, txOppRepo],
        [CrmInquiryEntity, txInqRepo],
        [CrmTodoEntity, txTodoRepo],
        [CrmAfterSalesTaskEntity, txAfterSalesRepo],
        [CrmRecommendationTaskEntity, txRecRepo],
        [CrmHandoverBatchEntity, txBatchRepo],
        [CrmHandoverItemEntity, txItemRepo],
        [CrmActivityLogEntity, txLogRepo],
      ])

      const txManager = {
        getRepository: (entity: unknown) => repoMap.get(entity),
      } as unknown as EntityManager

      const dataSource = {
        transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) => cb(txManager)),
      } as unknown as DataSource

      const hookRegistry = new CrmHandoverHookRegistry()
      hookRegistry.register('mail.handover', () => Promise.resolve([
        {
          objectType: 'MAIL_THREAD',
          objectId: 'thread-1',
          status: CRM_HANDOVER_ITEM_STATUS.SUCCEEDED,
          detail: '邮件线程访问权已移交',
        },
      ]))

      const service = new CrmHandoverService(
        {} as Repository<CrmHandoverBatchEntity>,
        {} as Repository<CrmHandoverItemEntity>,
        userRepo as unknown as Repository<UserEntity>,
        dataSource,
        hookRegistry,
      )

      const result = await service.executeHandover(
        { fromUserId: FROM_USER, toUserId: TO_USER, handoverReason: '员工离职' },
        OPERATOR,
      )

      expect(fromUser.status).toBe(false)
      expect(txUserRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: FROM_USER, status: false }))
      expect(txAccountRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { ownerId: TO_USER })
      expect(txOppRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { ownerId: TO_USER })
      expect(txTodoRepo.update).toHaveBeenCalledWith({ id: expect.anything() }, { assigneeId: TO_USER })
      expect(result.summaryCounts).toMatchObject({
        accounts: 1,
        opportunities: 1,
        inquiries: 1,
        todos: 1,
        hookItems: 1,
      })
      expect(result.items?.some(item => item.objectType === 'MAIL_THREAD')).toBe(true)
    })
  })
})
