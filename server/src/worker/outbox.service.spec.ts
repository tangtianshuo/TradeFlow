import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { OutboxTaskEntity, OutboxTaskStatus } from './entities/outbox-task.entity'
import { OutboxService } from './outbox.service'

function makeTask(overrides: Partial<OutboxTaskEntity> = {}): OutboxTaskEntity {
  const task = new OutboxTaskEntity()
  task.id = overrides.id ?? 'task-1'
  task.taskType = overrides.taskType ?? 'mail.smtp.send'
  task.idempotencyKey = overrides.idempotencyKey ?? 'idem-1'
  task.connectionKey = overrides.connectionKey ?? null
  task.isOutbound = overrides.isOutbound ?? false
  task.payload = overrides.payload ?? {}
  task.status = overrides.status ?? OutboxTaskStatus.PENDING
  task.attempts = overrides.attempts ?? 0
  task.maxAttempts = overrides.maxAttempts ?? 5
  task.nextRunAt = overrides.nextRunAt ?? new Date('2026-12-11T00:00:00Z')
  task.leaseOwner = overrides.leaseOwner ?? null
  task.leaseUntil = overrides.leaseUntil ?? null
  task.lastError = overrides.lastError ?? null
  task.result = overrides.result ?? null
  task.resolvedAt = overrides.resolvedAt ?? null
  return task
}

describe('OutboxService', () => {
  let insertQb: {
    insert: jest.Mock
    into: jest.Mock
    values: jest.Mock
    orIgnore: jest.Mock
    execute: jest.Mock
  }
  let updateQb: {
    update: jest.Mock
    set: jest.Mock
    andWhere: jest.Mock
    where: jest.Mock
    execute: jest.Mock<() => Promise<{ affected: number }>>
  }
  let repo: {
    createQueryBuilder: jest.Mock
    findOneByOrFail: jest.Mock<() => Promise<OutboxTaskEntity>>
    findOneBy: jest.Mock<() => Promise<OutboxTaskEntity | null>>
    find: jest.Mock<() => Promise<OutboxTaskEntity[]>>
  }
  let dataSource: { query: jest.Mock<(sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>> }
  let configService: { get: jest.Mock }
  let service: OutboxService

  beforeEach(() => {
    insertQb = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn<() => Promise<{ identifiers: unknown[] }>>().mockResolvedValue({ identifiers: [{ id: 'task-1' }] }),
    }
    updateQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn<() => Promise<{ affected: number }>>().mockResolvedValue({ affected: 1 }),
    }
    let qbMode: 'insert' | 'update' = 'insert'
    repo = {
      createQueryBuilder: jest.fn(() => {
        if (qbMode === 'update')
          return updateQb
        qbMode = 'update'
        return insertQb
      }),
      findOneByOrFail: jest.fn<() => Promise<OutboxTaskEntity>>().mockResolvedValue(makeTask()),
      findOneBy: jest.fn<() => Promise<OutboxTaskEntity | null>>().mockResolvedValue(
        makeTask({ status: OutboxTaskStatus.PROCESSING, leaseOwner: 'w-1', attempts: 0, maxAttempts: 2 }),
      ),
      find: jest.fn<() => Promise<OutboxTaskEntity[]>>().mockResolvedValue([]),
    }
    dataSource = {
      query: jest.fn<() => Promise<Record<string, unknown>[]>>().mockResolvedValue([]),
    }
    configService = {
      get: jest.fn((key: string) => (key === 'worker.maxAttempts' ? 5 : undefined)),
    }
    service = new OutboxService(
      repo as unknown as Repository<OutboxTaskEntity>,
      dataSource as unknown as DataSource,
      configService as unknown as ConfigService,
    )
  })

  it('事务入队应复用传入 EntityManager，重复幂等键应标记 deduplicated=true', async () => {
    const txTask = makeTask({ id: 'tx-1', idempotencyKey: 'k-tx' })
    const txInsertQb = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn<() => Promise<{ identifiers: unknown[] }>>().mockResolvedValue({ identifiers: [{}] }),
    }
    const txRepo = {
      createQueryBuilder: jest.fn(() => txInsertQb),
      findOneByOrFail: jest.fn<() => Promise<OutboxTaskEntity>>().mockResolvedValue(txTask),
    }
    const getRepository = jest.fn(() => txRepo)
    const manager = { getRepository } as unknown as EntityManager

    const res = await service.enqueue({
      taskType: 'mail.smtp.send',
      idempotencyKey: 'k-tx',
      payload: { quoteId: 'q1' },
      isOutbound: true,
    }, manager)

    expect(getRepository).toHaveBeenCalledWith(OutboxTaskEntity)
    expect(res.deduplicated).toBe(true)
    expect(res.task.id).toBe('tx-1')
  })

  it('claimBatch 应下发 SKIP LOCKED 与连接隔离 SQL，skipOutbound=true 时过滤对外任务', async () => {
    dataSource.query.mockResolvedValue([
      {
        id: 't-raw',
        creator: null,
        create_time: '2026-12-11T00:00:00Z',
        updater: null,
        update_time: '2026-12-11T00:00:00Z',
        deleted_at: null,
        task_type: 'mail.imap.sync',
        idempotency_key: 'imap-1',
        connection_key: 'mailbox:1',
        is_outbound: false,
        payload: { mailboxId: '1' },
        status: OutboxTaskStatus.PROCESSING,
        attempts: 0,
        max_attempts: 5,
        next_run_at: '2026-12-11T00:00:00Z',
        lease_owner: 'worker-1',
        lease_until: '2026-12-11T00:01:00Z',
        last_error: null,
        result: null,
        resolved_at: null,
      },
    ])

    const claimed = await service.claimBatch({
      workerId: 'worker-1',
      limit: 10,
      leaseMs: 60_000,
      skipOutbound: true,
    })

    const [sql] = dataSource.query.mock.calls[0]
    expect(sql).toContain('FOR UPDATE OF t SKIP LOCKED')
    expect(sql).toContain('AND t.is_outbound = false')
    expect(sql).toContain('PARTITION BY COALESCE(t.connection_key, t.id::text)')
    expect(claimed).toHaveLength(1)
    expect(claimed[0].taskType).toBe('mail.imap.sync')
    expect(claimed[0].connectionKey).toBe('mailbox:1')
  })

  it('claimBatch 应解包 TypeORM 对 UPDATE 语句的 [rows, affected] 复合返回（无到期任务时不得产出幽灵任务）', async () => {
    // 真实驱动形态：UPDATE 命中 0 行时返回 [[], 0]；误当行集映射会产出 2 个全空「幽灵任务」
    dataSource.query.mockResolvedValue([[], 0] as unknown as Record<string, unknown>[])

    const claimed = await service.claimBatch({
      workerId: 'worker-1',
      limit: 10,
      leaseMs: 60_000,
    })

    expect(claimed).toHaveLength(0)
  })

  it('claimBatch 认领到任务时应丢弃复合返回中的 affected 计数段，仅返回真实行集', async () => {
    const rawRow = {
      id: 't-real',
      creator: null,
      create_time: '2026-12-11T00:00:00Z',
      updater: null,
      update_time: '2026-12-11T00:00:00Z',
      deleted_at: null,
      task_type: 'cms.domain.verify',
      idempotency_key: 'dom-1',
      connection_key: null,
      is_outbound: false,
      payload: { domainId: 'd-1' },
      status: OutboxTaskStatus.PROCESSING,
      attempts: 0,
      max_attempts: 5,
      next_run_at: '2026-12-11T00:00:00Z',
      lease_owner: 'worker-1',
      lease_until: '2026-12-11T00:01:00Z',
      last_error: null,
      result: null,
      resolved_at: null,
    }
    dataSource.query.mockResolvedValue([[rawRow], 1] as unknown as Record<string, unknown>[])

    const claimed = await service.claimBatch({
      workerId: 'worker-1',
      limit: 10,
      leaseMs: 60_000,
    })

    expect(claimed).toHaveLength(1)
    expect(claimed[0].id).toBe('t-real')
    expect(claimed[0].taskType).toBe('cms.domain.verify')
  })

  it('markFailed 未达最大次数应回退 PENDING 并计算退避，耗尽应进 DEAD', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    repo.findOneBy.mockResolvedValueOnce(
      makeTask({ status: OutboxTaskStatus.PROCESSING, leaseOwner: 'w-1', attempts: 0, maxAttempts: 2 }),
    )
    const first = await service.markFailed('task-1', 'w-1', 'temporary timeout')
    expect(first).toBe(OutboxTaskStatus.PENDING)
    expect(updateQb.set).toHaveBeenCalledWith(expect.objectContaining({
      status: OutboxTaskStatus.PENDING,
      attempts: 1,
    }))

    repo.findOneBy.mockResolvedValueOnce(
      makeTask({ status: OutboxTaskStatus.PROCESSING, leaseOwner: 'w-1', attempts: 1, maxAttempts: 2 }),
    )
    const second = await service.markFailed('task-1', 'w-1', 'permanent error')
    expect(second).toBe(OutboxTaskStatus.DEAD)
  })

  it('租约不匹配时 markFailed 应返回 null，markUnknown 应冻结为 UNKNOWN', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    repo.findOneBy.mockResolvedValueOnce(
      makeTask({ status: OutboxTaskStatus.PROCESSING, leaseOwner: 'other-worker' }),
    )
    expect(await service.markFailed('task-1', 'w-1', 'err')).toBeNull()

    expect(await service.markUnknown('task-1', 'w-1', 'SMTP socket timeout')).toBe(true)
    expect(updateQb.set).toHaveBeenCalledWith(expect.objectContaining({
      status: OutboxTaskStatus.UNKNOWN,
      lastError: 'SMTP socket timeout',
    }))
  })

  it('失败重试仅允许同类型、同幂等键的非外发死信任务', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    const input = { taskType: 'growth.board.sync', idempotencyKey: 'day-key', payload: { triggerKind: 'manual' } }
    expect(await service.retryDead('task-1', input)).toBe(true)
    expect(updateQb.where).toHaveBeenCalledWith({
      id: 'task-1', taskType: input.taskType, idempotencyKey: input.idempotencyKey, isOutbound: false, status: OutboxTaskStatus.DEAD,
    })
    expect(updateQb.set).toHaveBeenCalledWith(expect.objectContaining({ attempts: 0, status: OutboxTaskStatus.PENDING, payload: input.payload }))
  })

  it('应支持人工取消与重放异常任务', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    expect(await service.cancelTask('task-1', '恢复演练取消')).toBe(true)
    expect(await service.replayTask('task-1')).toBe(true)
  })

  it('extendLease 应仅由当前持有者续期并推进租约到期时间', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    const now = new Date('2026-12-13T08:00:00Z')

    expect(await service.extendLease('task-1', 'w-1', 60_000, now)).toBe(true)
    expect(updateQb.set).toHaveBeenCalledWith({
      leaseUntil: new Date('2026-12-13T08:01:00.000Z'),
    })
    expect(updateQb.where).toHaveBeenCalledWith('id = :id AND status = :status AND lease_owner = :leaseOwner', {
      id: 'task-1',
      status: OutboxTaskStatus.PROCESSING,
      leaseOwner: 'w-1',
    })
  })

  it('租约漂移后 extendLease 应返回 false 供调用方停止心跳', async () => {
    repo.createQueryBuilder.mockReturnValue(updateQb)
    updateQb.execute.mockResolvedValueOnce({ affected: 0 })
    expect(await service.extendLease('task-1', 'w-1', 60_000)).toBe(false)
  })
})
