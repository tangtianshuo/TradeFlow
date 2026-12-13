import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import { OutboxTaskEntity, OutboxTaskStatus } from './entities/outbox-task.entity'
import type { OutboxService } from './outbox.service'
import { WorkerHandlerRegistry } from './worker-handler.registry'
import { WorkerRunner } from './worker.runner'

function createTask(id: string, taskType = 'mail.smtp.send'): OutboxTaskEntity {
  const task = new OutboxTaskEntity()
  task.id = id
  task.taskType = taskType
  task.idempotencyKey = `key-${id}`
  task.connectionKey = null
  task.isOutbound = true
  task.payload = {}
  task.status = OutboxTaskStatus.PROCESSING
  task.attempts = 0
  task.maxAttempts = 5
  task.nextRunAt = new Date()
  return task
}

describe('WorkerRunner', () => {
  let outboxService: {
    claimBatch: jest.Mock<() => Promise<OutboxTaskEntity[]>>
    markSucceeded: jest.Mock<() => Promise<boolean>>
    markFailed: jest.Mock<() => Promise<OutboxTaskStatus | null>>
    markUnknown: jest.Mock<() => Promise<boolean>>
    extendLease: jest.Mock<() => Promise<boolean>>
  }
  let registry: WorkerHandlerRegistry
  let configService: { get: jest.Mock }
  let runner: WorkerRunner

  beforeEach(() => {
    jest.useRealTimers()
    outboxService = {
      claimBatch: jest.fn<() => Promise<OutboxTaskEntity[]>>().mockResolvedValue([]),
      markSucceeded: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
      markFailed: jest.fn<() => Promise<OutboxTaskStatus | null>>().mockResolvedValue(OutboxTaskStatus.PENDING),
      markUnknown: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
      extendLease: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
    }
    registry = new WorkerHandlerRegistry()
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'worker.batchSize')
          return 10
        if (key === 'worker.leaseMs')
          return 30_000
        if (key === 'worker.pauseOutbound')
          return false
        if (key === 'worker.pollIntervalMs')
          return 1000
        return undefined
      }),
    }
    runner = new WorkerRunner(
      outboxService as unknown as OutboxService,
      registry,
      configService as unknown as ConfigService,
    )
  })

  it('应正确分发成功、未知结果、抛错重试与未注册处理器场景', async () => {
    registry.register({
      taskType: 'ok.task',
      handle: () => Promise.resolve({ outcome: 'succeeded', result: { messageId: 'm1' } }),
    })
    registry.register({
      taskType: 'unknown.task',
      handle: () => Promise.resolve({ outcome: 'unknown', reason: 'upstream timeout' }),
    })
    registry.register({
      taskType: 'fail.task',
      handle: () => Promise.reject(new Error('network error')),
    })

    outboxService.claimBatch.mockResolvedValueOnce([
      createTask('1', 'ok.task'),
      createTask('2', 'unknown.task'),
      createTask('3', 'fail.task'),
      createTask('4', 'missing.task'),
    ])

    const count = await runner.pollOnce()
    expect(count).toBe(4)
    expect(outboxService.markSucceeded).toHaveBeenCalledWith('1', runner.workerId, { messageId: 'm1' })
    expect(outboxService.markUnknown).toHaveBeenCalledWith('2', runner.workerId, 'upstream timeout')
    expect(outboxService.markFailed).toHaveBeenCalledWith('3', runner.workerId, 'network error')
    expect(outboxService.markFailed).toHaveBeenCalledWith('4', runner.workerId, '未注册任务处理器：missing.task')
  })

  it('开启 pauseOutbound 时应向 claimBatch 传递 skipOutbound=true', async () => {
    configService.get.mockImplementation((key: string) => (key === 'worker.pauseOutbound' ? true : undefined))
    await runner.pollOnce()

    expect(outboxService.claimBatch).toHaveBeenCalledWith(expect.objectContaining({
      skipOutbound: true,
    }))
  })

  it('重复注册相同 taskType 应 fail-fast 抛错', () => {
    registry.register({ taskType: 'dup.task', handle: () => Promise.resolve({ outcome: 'succeeded' }) })
    expect(() =>
      registry.register({ taskType: 'dup.task', handle: () => Promise.resolve({ outcome: 'succeeded' }) }),
    ).toThrow('重复注册 Outbox 任务处理器')
  })

  it('长任务执行期间应按租约 1/3 周期续期，结束后停止心跳', async () => {
    jest.useFakeTimers()
    let resolveHandler: (outcome: { outcome: 'succeeded' }) => void = () => {
      throw new Error('handler promise 未就绪')
    }
    registry.register({
      taskType: 'slow.task',
      handle: () => new Promise((resolve) => {
        resolveHandler = resolve
      }),
    })
    outboxService.claimBatch.mockResolvedValueOnce([createTask('slow-1', 'slow.task')])

    const poll = runner.pollOnce()
    await jest.advanceTimersByTimeAsync(10_000)
    // leaseMs=30s，心跳间隔 10s：第一个周期到点续期一次
    expect(outboxService.extendLease).toHaveBeenCalledTimes(1)
    expect(outboxService.extendLease).toHaveBeenCalledWith('slow-1', runner.workerId, 30_000)

    await jest.advanceTimersByTimeAsync(10_000)
    expect(outboxService.extendLease).toHaveBeenCalledTimes(2)

    resolveHandler({ outcome: 'succeeded' })
    await poll
    await jest.advanceTimersByTimeAsync(30_000)
    expect(outboxService.extendLease).toHaveBeenCalledTimes(2)
    expect(outboxService.markSucceeded).toHaveBeenCalledWith('slow-1', runner.workerId, undefined)
  })

  it('租约漂移后应停止续期，结果写入返回 false 时不覆盖也不转 UNKNOWN', async () => {
    jest.useFakeTimers()
    outboxService.extendLease.mockResolvedValue(false)
    let resolveHandler: (outcome: { outcome: 'succeeded' }) => void = () => {
      throw new Error('handler promise 未就绪')
    }
    registry.register({
      taskType: 'drift.task',
      handle: () => new Promise((resolve) => {
        resolveHandler = resolve
      }),
    })
    outboxService.claimBatch.mockResolvedValueOnce([createTask('drift-1', 'drift.task')])

    const poll = runner.pollOnce()
    await jest.advanceTimersByTimeAsync(10_000)
    expect(outboxService.extendLease).toHaveBeenCalledTimes(1)

    await jest.advanceTimersByTimeAsync(20_000)
    expect(outboxService.extendLease).toHaveBeenCalledTimes(1)

    resolveHandler({ outcome: 'succeeded' })
    await poll
    expect(outboxService.markSucceeded).toHaveBeenCalledTimes(1)
    expect(outboxService.markUnknown).not.toHaveBeenCalled()
  })

  it('成功结果持久化失败应退避重试，耗尽后降级 UNKNOWN 冻结而非重回重试', async () => {
    jest.useFakeTimers()
    registry.register({
      taskType: 'persist.task',
      handle: () => Promise.resolve({ outcome: 'succeeded', result: { sent: true } }),
    })
    outboxService.claimBatch.mockResolvedValueOnce([createTask('persist-1', 'persist.task')])
    outboxService.markSucceeded
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockRejectedValueOnce(new Error('connection reset'))

    const poll = runner.pollOnce()
    await jest.advanceTimersByTimeAsync(1_000)
    await poll

    expect(outboxService.markSucceeded).toHaveBeenCalledTimes(3)
    expect(outboxService.markUnknown).toHaveBeenCalledWith(
      'persist-1',
      runner.workerId,
      expect.stringContaining('结果持久化失败'),
    )
    expect(outboxService.markFailed).not.toHaveBeenCalled()
  })

  it('处理器失败时 markFailed 写库异常不应外抛，任务交由租约超时兜底', async () => {
    registry.register({
      taskType: 'boom.task',
      handle: () => Promise.reject(new Error('handler exploded')),
    })
    outboxService.claimBatch.mockResolvedValueOnce([createTask('boom-1', 'boom.task')])
    outboxService.markFailed.mockRejectedValueOnce(new Error('write failed'))

    await expect(runner.pollOnce()).resolves.toBe(1)
    expect(outboxService.markFailed).toHaveBeenCalledWith('boom-1', runner.workerId, 'handler exploded')
  })
})
