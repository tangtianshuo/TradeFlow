/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板周期任务来源（mailbox 范式）：每日 UTC 日切按来源幂等入队流程环 + 授标环，与手动触发共用幂等键格式
 */
import { Injectable } from '@nestjs/common'

import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import { boardSyncIdempotencyKey } from './board-sync.service'
import { BOARD_AWARDS_CONNECTION_KEY, BOARD_SOURCES } from './board.constants'
import type { PeriodicTaskDraft, OutboxPeriodicSource } from '../../../worker/periodic-task.interface'
import { formatUtcDate } from '../gsc/gsc-sync.handler'

/**
 * 每日 UTC 00:00 后首个调度轮入队（北京时间约 08:00），每轮草稿经 outbox 幂等键唯一约束去重，仅当日首轮真实入队。
 * 来源清单是本地静态常量，listDueTasks 每分钟被调零 IO 成本——严禁在此调用 getDatasets 等外部 API（周期源必须轻量）。
 */
@Injectable()
export class BoardSyncPeriodicSource implements OutboxPeriodicSource {
  readonly name = 'board-sync'

  listDueTasks(now: Date): Promise<PeriodicTaskDraft[]> {
    const day = formatUtcDate(now)
    const sources = BOARD_SOURCES.filter(source => source.enabled)
    return Promise.resolve([
      // 授标环（全源；幂等键键段 'awards' 与手动触发同格式，同日互斥去重）
      {
        taskType: GROWTH_OUTBOX_TASKS.BOARD_SYNC,
        idempotencyKey: boardSyncIdempotencyKey('awards', day),
        connectionKey: BOARD_AWARDS_CONNECTION_KEY,
        isOutbound: false,
        payload: { syncKind: 'awards' },
      },
      // 流程环逐来源（同键串行：board-sync:{sourceCode}，周期与手动互斥同源）
      ...sources.map(source => ({
        taskType: GROWTH_OUTBOX_TASKS.BOARD_SYNC,
        idempotencyKey: boardSyncIdempotencyKey(source.sourceCode, day),
        connectionKey: `board-sync:${source.sourceCode}`,
        isOutbound: false,
        payload: { syncKind: 'process', sourceCode: source.sourceCode },
      })),
    ])
  }
}
