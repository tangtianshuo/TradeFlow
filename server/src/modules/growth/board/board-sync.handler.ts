/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板 Outbox 任务处理器（growth.board.sync）：凭据未配置短路返回 succeeded，按载荷分派流程环 / 授标环
 */
import { Injectable, Logger } from '@nestjs/common'

import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { GROWTH_OUTBOX_TASKS } from '../growth.constants'
import { BoardSyncService } from './board-sync.service'
import type { BoardSyncTaskPayload } from './board.constants'

@Injectable()
export class GrowthBoardSyncHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(GrowthBoardSyncHandler.name)
  readonly taskType = GROWTH_OUTBOX_TASKS.BOARD_SYNC

  constructor(private readonly boardSyncService: BoardSyncService) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    // 凭据未配置短路：返回 succeeded + skipped（照 gsc-sync.handler skipped 语义，防错误重试风暴）
    if (!this.boardSyncService.isConfigured()) {
      return { outcome: 'succeeded', result: { skipped: true, reason: 'datahub 未配置' } }
    }

    const payload = (task.payload ?? {}) as BoardSyncTaskPayload
    const { syncKind, sourceCode } = payload
    if (!syncKind) throw new Error('看板同步任务载荷缺少 syncKind')
    if (syncKind === 'awards') return this.boardSyncService.syncAwards(payload)
    if (!sourceCode) throw new Error('看板同步任务载荷缺少 sourceCode')
    return this.boardSyncService.syncSource(payload)
  }
}
