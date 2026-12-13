/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 周期任务调度器：定时聚合各业务模块声明的周期任务草稿并幂等入队（SLA 扫描、补货提醒、邮箱收信等）
 */
import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common'
import { Inject } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { OutboxService } from './outbox.service'
import { OUTBOX_PERIODIC_SOURCES } from './periodic-task.interface'
import type { OutboxPeriodicSource } from './periodic-task.interface'

@Injectable()
export class OutboxSchedulerService implements OnApplicationShutdown {
  private readonly logger = new Logger(OutboxSchedulerService.name)
  private timer: ReturnType<typeof setInterval> | null = null
  private stopping = false

  constructor(
    private readonly outboxService: OutboxService,
    private readonly configService: ConfigService,
    @Inject(OUTBOX_PERIODIC_SOURCES)
    private readonly sources: OutboxPeriodicSource[],
  ) {}

  start(): void {
    if (this.timer !== null || this.stopping)
      return

    this.logger.log(`周期任务调度器已启动（来源：${this.sources.map(source => source.name).join('、') || '无'}）`)
    const intervalMs = this.configService.get<number>('worker.scheduleIntervalMs') ?? 60_000
    // 立即执行一轮再按间隔轮转：worker 重启后当期窗口任务尽快补齐
    void this.scheduleOnce()
    this.timer = setInterval(() => void this.scheduleOnce(), intervalMs)
  }

  onApplicationShutdown(): void {
    this.stopping = true
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** 执行一轮聚合入队：单个来源失败不影响其他来源 */
  async scheduleOnce(now?: Date): Promise<number> {
    if (this.stopping)
      return 0

    const at = now ?? new Date()
    let enqueued = 0
    for (const source of this.sources) {
      try {
        const drafts = await source.listDueTasks(at)
        for (const draft of drafts) {
          const { deduplicated } = await this.outboxService.enqueue({
            taskType: draft.taskType,
            idempotencyKey: draft.idempotencyKey,
            payload: draft.payload ?? {},
            connectionKey: draft.connectionKey ?? null,
            isOutbound: draft.isOutbound ?? false,
          })
          if (!deduplicated)
            enqueued++
        }
      }
      catch (err: unknown) {
        const stack = err instanceof Error ? err.stack : String(err)
        this.logger.error(`周期任务来源「${source.name}」聚合入队失败：${stack}`)
      }
    }
    if (enqueued > 0)
      this.logger.log(`本轮周期任务入队 ${enqueued} 个`)
    return enqueued
  }
}
