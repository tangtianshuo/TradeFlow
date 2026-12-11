/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Worker 任务处理器注册表：按 taskType 分发持久化任务，允许业务模块注册各自处理器
 */
import { Injectable } from '@nestjs/common'

import type { OutboxTaskEntity } from './entities/outbox-task.entity'

export type OutboxTaskOutcome
  = | { outcome: 'succeeded', result?: Record<string, unknown> }
    | { outcome: 'unknown', reason: string }

export interface OutboxTaskHandler {
  readonly taskType: string
  handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome>
}

@Injectable()
export class WorkerHandlerRegistry {
  private readonly handlers = new Map<string, OutboxTaskHandler>()

  /** 注册任务处理器，重复注册同一 taskType 时启动期立即抛错（fail-fast） */
  register(handler: OutboxTaskHandler): void {
    if (this.handlers.has(handler.taskType))
      throw new Error(`重复注册 Outbox 任务处理器：${handler.taskType}`)
    this.handlers.set(handler.taskType, handler)
  }

  get(taskType: string): OutboxTaskHandler | undefined {
    return this.handlers.get(taskType)
  }

  listTaskTypes(): string[] {
    return [...this.handlers.keys()]
  }
}
