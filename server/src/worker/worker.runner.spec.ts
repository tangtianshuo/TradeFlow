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
  }
  let registry: WorkerHandlerRegistry
  let configService: { get: jest.Mock }
  let runner: WorkerRunner

  beforeEach(() => {
    outboxService = {
      claimBatch: jest.fn<() => Promise<OutboxTaskEntity[]>>().mockResolvedValue([]),
      markSucceeded: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
      markFailed: jest.fn<() => Promise<OutboxTaskStatus | null>>().mockResolvedValue(OutboxTaskStatus.PENDING),
      markUnknown: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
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
})
