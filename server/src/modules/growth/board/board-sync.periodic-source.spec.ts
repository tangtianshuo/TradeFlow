import { describe, expect, it, jest } from '@jest/globals'
import type { ConfigService } from '@nestjs/config'
import type { DataSource, Repository } from 'typeorm'

import { BoardFetchService } from './board-fetch.service'
import { BoardSyncPeriodicSource } from './board-sync.periodic-source'
import { boardSyncIdempotencyKey } from './board-sync.service'
import { BoardSyncService } from './board-sync.service'
import { DatahubClientService } from '../../datahub-client/datahub-client.service'
import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import { formatUtcDate } from '../gsc/gsc-sync.handler'
import { GrowthBoardSyncLogEntity } from './entities/growth-board-sync-log.entity'
import type { OutboxService } from '../../../worker/outbox.service'

describe('获客看板周期任务源（§4.3 mailbox 范式）', () => {
  it('幂等键与手动触发 service 生成的键逐字符一致（周期 + 手动互斥去重的前提）', async () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-12-20T08:30:00Z'))
    try {
      // 手动触发：真实 service + mock 依赖，捕获 enqueue 收到的幂等键
      const isConfigured = jest.fn(() => true)
      const datahubClient = { isConfigured, searchProcesses: jest.fn(), searchAwards: jest.fn() }
      const enqueue = jest.fn((input: { idempotencyKey: string }) =>
        Promise.resolve({
          task: { id: `task-${input.idempotencyKey}` },
          deduplicated: false,
        }))
      const service = new BoardSyncService(
        {} as unknown as Repository<GrowthBoardSyncLogEntity>,
        {} as unknown as DataSource,
        datahubClient as unknown as DatahubClientService,
        new BoardFetchService(datahubClient as unknown as DatahubClientService, { get: () => undefined } as unknown as ConfigService),
        { enqueue } as unknown as OutboxService,
      )
      const manual = await service.triggerSync({})
      const manualKeys = manual.tasks.map(task => task.idempotencyKey)

      const source = new BoardSyncPeriodicSource()
      const drafts = await source.listDueTasks(new Date())
      const periodicKeys = drafts.map(draft => draft.idempotencyKey)

      const day = formatUtcDate(new Date())
      // 条数 = enabled 来源数（3）+ 授标环（1）
      expect(periodicKeys).toHaveLength(4)
      // 授标环：键段 'awards' + connectionKey 分域 + 任务类型
      expect(drafts[0]).toMatchObject({
        taskType: GROWTH_OUTBOX_TASKS.BOARD_SYNC,
        idempotencyKey: boardSyncIdempotencyKey('awards', day),
        connectionKey: 'board-sync:awards',
        payload: { syncKind: 'awards' },
      })
      // 与手动触发的键集合逐字符一致（同日互斥去重）
      expect(periodicKeys.sort()).toEqual([...manualKeys].sort())
      expect(periodicKeys).toContain(`growth:board:sync:awards:${day}`)
      expect(periodicKeys).toContain(`growth:board:sync:ocp-gb-fts:${day}`)
    }
    finally {
      jest.useRealTimers()
    }
  })

  it('跨日推进键变化：仅当日首轮真实入队的前提', async () => {
    const source = new BoardSyncPeriodicSource()
    const day1 = await source.listDueTasks(new Date('2026-12-20T08:30:00Z'))
    const day2 = await source.listDueTasks(new Date('2026-12-21T08:30:00Z'))

    expect(day1[0].idempotencyKey).toBe('growth:board:sync:awards:2026-12-20')
    expect(day2[0].idempotencyKey).toBe('growth:board:sync:awards:2026-12-21')
    expect(day1[0].idempotencyKey).not.toBe(day2[0].idempotencyKey)
  })

  it('停用来源不入队：周期清单只含 enabled 来源（listDueTasks 零 IO，不触外部 API）', async () => {
    const source = new BoardSyncPeriodicSource()
    const drafts = await source.listDueTasks(new Date('2026-12-20T08:30:00Z'))

    const keys = drafts.map(draft => draft.idempotencyKey)
    expect(keys).toContain('growth:board:sync:ocp-gb-fts:2026-12-20')
    expect(keys).toContain('growth:board:sync:ocp-gb-cf:2026-12-20')
    expect(keys).toContain('growth:board:sync:ocp-de-bmi:2026-12-20')
    expect(keys.join('\n')).not.toContain('gr-diavgis')
    expect(keys.join('\n')).not.toContain('us-usaspending')
  })
})
