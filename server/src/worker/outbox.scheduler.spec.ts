import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { ConfigService } from '@nestjs/config'

import { OutboxSchedulerService } from './outbox.scheduler'
import type { OutboxService } from './outbox.service'
import type { OutboxPeriodicSource, PeriodicTaskDraft } from './periodic-task.interface'

function makeSource(name: string, drafts: PeriodicTaskDraft[] | ((now: Date) => PeriodicTaskDraft[])): OutboxPeriodicSource {
  return {
    name,
    listDueTasks: (now: Date) =>
      Promise.resolve(typeof drafts === 'function' ? drafts(now) : drafts),
  }
}

describe('OutboxSchedulerService', () => {
  let outboxService: {
    enqueue: jest.Mock<() => Promise<{ task: unknown, deduplicated: boolean }>>
  }

  function buildService(sources: OutboxPeriodicSource[]): OutboxSchedulerService {
    const configService = { get: jest.fn(() => undefined) }
    return new OutboxSchedulerService(
      outboxService as unknown as OutboxService,
      configService as unknown as ConfigService,
      sources,
    )
  }

  beforeEach(() => {
    outboxService = {
      enqueue: jest.fn<() => Promise<{ task: unknown, deduplicated: boolean }>>().mockResolvedValue({ task: {}, deduplicated: false }),
    }
  })

  it('应聚合各来源草稿并逐条幂等入队', async () => {
    const service = buildService([
      makeSource('a', [
        { taskType: 'crm.sla.check', idempotencyKey: 'crm:sla:cron:20261213T0800', payload: { now: 'x' } },
        { taskType: 'crm.recommendation.scan_due', idempotencyKey: 'crm:reco:cron:20261213', payload: {} },
      ]),
      makeSource('b', [
        { taskType: 'mail.imap.sync', idempotencyKey: 'mail:imap:mb-1:2026-12-13T08:00', connectionKey: 'mailbox:mb-1' },
      ]),
    ])

    const enqueued = await service.scheduleOnce(new Date('2026-12-13T08:00:00Z'))
    expect(enqueued).toBe(3)
    expect(outboxService.enqueue).toHaveBeenCalledTimes(3)
    expect(outboxService.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      taskType: 'mail.imap.sync',
      idempotencyKey: 'mail:imap:mb-1:2026-12-13T08:00',
      connectionKey: 'mailbox:mb-1',
      isOutbound: false,
    }))
  })

  it('重复幂等键的草稿不应计入本轮新增', async () => {
    outboxService.enqueue.mockResolvedValue({ task: {}, deduplicated: true })
    const service = buildService([
      makeSource('dedup', [{ taskType: 'growth.gsc.sync', idempotencyKey: 'growth:gsc:cron:20261213' }]),
    ])

    expect(await service.scheduleOnce()).toBe(0)
  })

  it('单个来源抛错不应阻断其他来源入队', async () => {
    const failing: OutboxPeriodicSource = {
      name: 'broken',
      listDueTasks: () => Promise.reject(new Error('db down')),
    }
    const service = buildService([
      failing,
      makeSource('ok', [{ taskType: 'order.receivable.overdue_check', idempotencyKey: 'order:ar:check:20261213' }]),
    ])

    expect(await service.scheduleOnce()).toBe(1)
    expect(outboxService.enqueue).toHaveBeenCalledTimes(1)
  })
})
