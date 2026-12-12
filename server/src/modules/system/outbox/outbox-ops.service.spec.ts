import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { Repository } from 'typeorm'

import { OutboxTaskEntity, OutboxTaskStatus } from '../../../worker/entities/outbox-task.entity'
import type { OutboxService } from '../../../worker/outbox.service'
import { SystemErrorCode } from '../error-codes'
import { OutboxOpsService } from './outbox-ops.service'

function makeTask(overrides: Partial<OutboxTaskEntity> = {}): OutboxTaskEntity {
  const task = new OutboxTaskEntity()
  task.id = overrides.id ?? '00000000-0000-4000-8000-000000000901'
  task.taskType = overrides.taskType ?? 'mail.smtp.send'
  task.idempotencyKey = overrides.idempotencyKey ?? 'idem-1'
  task.connectionKey = overrides.connectionKey ?? 'mailbox:1'
  task.isOutbound = overrides.isOutbound ?? true
  task.payload = overrides.payload ?? { mailboxId: 'mb-1', smtpPassword: 'secret', to: 'buyer@example.com' }
  task.status = overrides.status ?? OutboxTaskStatus.DEAD
  task.attempts = overrides.attempts ?? 5
  task.maxAttempts = overrides.maxAttempts ?? 5
  task.nextRunAt = overrides.nextRunAt ?? new Date('2026-12-11T00:00:00Z')
  task.leaseOwner = overrides.leaseOwner ?? null
  task.leaseUntil = overrides.leaseUntil ?? null
  task.lastError = overrides.lastError ?? 'SMTP 550'
  task.result = overrides.result ?? null
  task.resolvedAt = overrides.resolvedAt ?? null
  task.createTime = overrides.createTime ?? new Date('2026-12-11T00:00:00Z')
  task.updateTime = overrides.updateTime ?? new Date('2026-12-11T00:01:00Z')
  return task
}

describe('OutboxOpsService', () => {
  let selectQb: {
    select: jest.Mock
    addSelect: jest.Mock
    setParameters: jest.Mock
    getRawOne: jest.Mock<() => Promise<Record<string, unknown> | undefined>>
  }
  let updateQb: {
    update: jest.Mock
    set: jest.Mock
    where: jest.Mock
    andWhere: jest.Mock
    execute: jest.Mock<() => Promise<{ affected: number }>>
  }
  let taskRepo: {
    createQueryBuilder: jest.Mock
    findAndCount: jest.Mock<() => Promise<[OutboxTaskEntity[], number]>>
    findOne: jest.Mock<() => Promise<OutboxTaskEntity | null>>
  }
  let outboxService: {
    replayTask: jest.Mock<(id: string) => Promise<boolean>>
    cancelTask: jest.Mock<(id: string, reason?: string) => Promise<boolean>>
  }
  let configService: { get: jest.Mock<(key: string) => unknown> }
  let service: OutboxOpsService

  beforeEach(() => {
    selectQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      setParameters: jest.fn().mockReturnThis(),
      getRawOne: jest.fn<() => Promise<Record<string, unknown> | undefined>>().mockResolvedValue({
        pending: '3',
        processing: '1',
        unknown: '2',
        dead: '4',
        succeeded24h: '12',
        cancelled24h: '1',
        oldestPendingAt: '2026-12-11T01:00:00.000Z',
        oldestExceptionAt: null,
      }),
    }
    updateQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn<() => Promise<{ affected: number }>>().mockResolvedValue({ affected: 2 }),
    }
    taskRepo = {
      createQueryBuilder: jest.fn((alias?: string) => (alias ? selectQb : updateQb)),
      findAndCount: jest.fn<() => Promise<[OutboxTaskEntity[], number]>>().mockResolvedValue([[], 0]),
      findOne: jest.fn<() => Promise<OutboxTaskEntity | null>>().mockResolvedValue(null),
    }
    outboxService = {
      replayTask: jest.fn<(id: string) => Promise<boolean>>().mockResolvedValue(true),
      cancelTask: jest.fn<(id: string, reason?: string) => Promise<boolean>>().mockResolvedValue(true),
    }
    configService = {
      get: jest.fn((key: string) => (key === 'worker.pauseOutbound' ? true : undefined)),
    }
    service = new OutboxOpsService(
      taskRepo as unknown as Repository<OutboxTaskEntity>,
      outboxService as unknown as OutboxService,
      configService as unknown as ConfigService,
    )
  })

  it('getStatus 应返回 PAUSE_OUTBOUND 开关、各状态计数与毫秒级时间戳', async () => {
    const status = await service.getStatus()
    expect(status).toEqual({
      pauseOutbound: true,
      counts: {
        pending: 3,
        processing: 1,
        unknown: 2,
        dead: 4,
        succeeded24h: 12,
        cancelled24h: 1,
      },
      oldestPendingAt: new Date('2026-12-11T01:00:00.000Z').getTime(),
      oldestExceptionAt: null,
    })
  })

  it('getPage 与 getDetail 应对 payload 敏感键脱敏并保留业务上下文', async () => {
    const task = makeTask({
      payload: {
        mailboxId: 'mb-1',
        auth: { accessToken: 'tok-123', smtpPassword: 'pw' },
        nested: [{ apiKey: 'ak-1', recipient: 'a@b.com' }],
      },
    })
    taskRepo.findAndCount.mockResolvedValueOnce([[task], 1])
    taskRepo.findOne.mockResolvedValueOnce(task)

    const page = await service.getPage({ pageNo: 1, pageSize: 10, status: OutboxTaskStatus.DEAD })
    expect(page.total).toBe(1)
    expect(page.list[0].payload).toEqual({
      mailboxId: 'mb-1',
      auth: { accessToken: '******', smtpPassword: '******' },
      nested: [{ apiKey: '******', recipient: 'a@b.com' }],
    })

    const detail = await service.getDetail(task.id)
    expect(detail.lastError).toBe('SMTP 550')
    expect(detail.payload).toEqual(page.list[0].payload)
  })

  it('getDetail 任务不存在应抛 OUTBOX_TASK_NOT_EXISTS', async () => {
    await expect(service.getDetail('missing-id')).rejects.toMatchObject({
      code: SystemErrorCode.OUTBOX_TASK_NOT_EXISTS.code,
    })
  })

  it('replayTask 仅允许 DEAD 与 UNKNOWN 状态，禁止重放 PROCESSING/PENDING/SUCCEEDED', async () => {
    taskRepo.findOne.mockResolvedValueOnce(makeTask({ status: OutboxTaskStatus.DEAD }))
    await expect(service.replayTask('t1', 'admin-1')).resolves.toBeUndefined()
    expect(outboxService.replayTask).toHaveBeenCalledWith('t1')

    taskRepo.findOne.mockResolvedValueOnce(makeTask({ status: OutboxTaskStatus.UNKNOWN }))
    await expect(service.replayTask('t2', 'admin-1')).resolves.toBeUndefined()

    for (const badStatus of [
      OutboxTaskStatus.PENDING,
      OutboxTaskStatus.PROCESSING,
      OutboxTaskStatus.SUCCEEDED,
      OutboxTaskStatus.CANCELLED,
    ]) {
      taskRepo.findOne.mockResolvedValueOnce(makeTask({ status: badStatus }))
      await expect(service.replayTask('t-bad', 'admin-1')).rejects.toMatchObject({
        code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.code,
      })
    }
  })

  it('cancelTask 必须填写原因，且仅允许 PENDING / DEAD / UNKNOWN 状态', async () => {
    await expect(service.cancelTask('t1', '   ', 'admin-1')).rejects.toMatchObject({
      code: SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED.code,
    })

    taskRepo.findOne.mockResolvedValueOnce(makeTask({ status: OutboxTaskStatus.PROCESSING }))
    await expect(service.cancelTask('t1', '取消原因', 'admin-1')).rejects.toMatchObject({
      code: SystemErrorCode.OUTBOX_TASK_STATUS_INVALID.code,
    })

    taskRepo.findOne.mockResolvedValueOnce(makeTask({ status: OutboxTaskStatus.PENDING }))
    await expect(service.cancelTask('t1', '冷备恢复清理', 'admin-1')).resolves.toBeUndefined()
    expect(outboxService.cancelTask).toHaveBeenCalledWith('t1', '操作人(admin-1): 冷备恢复清理')
  })

  it('batchCancelTasks 应校验原因与条件边界并执行批量条件更新', async () => {
    await expect(
      service.batchCancelTasks({ reason: ' ', isOutbound: true }, 'admin-1'),
    ).rejects.toMatchObject({ code: SystemErrorCode.OUTBOX_CANCEL_REASON_REQUIRED.code })

    await expect(
      service.batchCancelTasks({ reason: '无条件防护' }, 'admin-1'),
    ).rejects.toThrow('至少一项筛选条件')

    const res = await service.batchCancelTasks({
      reason: '恢复演练清理历史待发',
      status: OutboxTaskStatus.PENDING,
      isOutbound: true,
    }, 'admin-1')

    expect(res).toEqual({ cancelledCount: 2 })
    expect(updateQb.andWhere).toHaveBeenCalledWith('status = :status', { status: OutboxTaskStatus.PENDING })
    expect(updateQb.andWhere).toHaveBeenCalledWith('is_outbound = :isOutbound', { isOutbound: true })
  })
})
