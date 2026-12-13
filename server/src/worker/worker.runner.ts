/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立 Worker 执行器：轮询抢占 Outbox 任务、支持 PAUSE_OUTBOUND 恢复安全开关与优雅停机
 */

import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { hostname } from 'node:os'

import type { OutboxTaskEntity } from './entities/outbox-task.entity'
import { OutboxService } from './outbox.service'
import { WorkerHandlerRegistry } from './worker-handler.registry'

@Injectable()
export class WorkerRunner implements OnApplicationShutdown {
  private readonly logger = new Logger(WorkerRunner.name)
  readonly workerId = `${hostname()}-${process.pid}`

  private timer: ReturnType<typeof setTimeout> | null = null
  private stopping = false
  private activePoll: Promise<number> | null = null

  constructor(
    private readonly outboxService: OutboxService,
    private readonly registry: WorkerHandlerRegistry,
    private readonly configService: ConfigService,
  ) {}

  /** 启动周期轮询（防重入：同一时间最多一个 pollOnce 在执行） */
  start(): void {
    if (this.timer !== null || this.stopping)
      return

    const pauseOutbound = this.configService.get<boolean>('worker.pauseOutbound') ?? false
    if (pauseOutbound) {
      this.logger.warn('WORKER_PAUSE_OUTBOUND=true：对外投递通道已暂停，仅消费入站/内部任务')
    }

    this.scheduleNext(0)
  }

  /** 停止轮询并等待当前在途批次完成 */
  async stop(): Promise<void> {
    this.stopping = true
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.activePoll)
      await this.activePoll
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop()
  }

  /** 执行单轮抢占与分发，返回本轮认领的任务数 */
  async pollOnce(now?: Date): Promise<number> {
    if (this.stopping)
      return 0

    const batchSize = this.configService.get<number>('worker.batchSize') ?? 20
    const leaseMs = this.configService.get<number>('worker.leaseMs') ?? 60_000
    const pauseOutbound = this.configService.get<boolean>('worker.pauseOutbound') ?? false

    const tasks = await this.outboxService.claimBatch({
      workerId: this.workerId,
      limit: batchSize,
      leaseMs,
      skipOutbound: pauseOutbound,
      now,
    })

    if (tasks.length === 0)
      return 0

    await Promise.all(tasks.map(task => this.executeTask(task)))
    return tasks.length
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopping)
      return

    this.timer = setTimeout(() => {
      this.timer = null
      const run = this.pollOnce()
        .catch((err: unknown) => {
          const stack = err instanceof Error ? err.stack : String(err)
          this.logger.error('Worker 轮询异常', stack)
          return 0
        })
        .finally(() => {
          this.activePoll = null
          const pollIntervalMs = this.configService.get<number>('worker.pollIntervalMs') ?? 2000
          this.scheduleNext(pollIntervalMs)
        })
      this.activePoll = run
    }, delayMs)
  }

  private async executeTask(task: OutboxTaskEntity): Promise<void> {
    const handler = this.registry.get(task.taskType)
    if (!handler) {
      const msg = `未注册任务处理器：${task.taskType}`
      this.logger.warn(msg)
      await this.outboxService.markFailed(task.id, this.workerId, msg)
      return
    }

    const leaseMs = this.configService.get<number>('worker.leaseMs') ?? 60_000
    const heartbeat = this.startLeaseHeartbeat(task, leaseMs)
    try {
      const outcome = await handler.handle(task)
      if (outcome.outcome === 'unknown') {
        await this.persistOutcome(task, 'unknown', () => this.outboxService.markUnknown(task.id, this.workerId, outcome.reason))
        return
      }
      await this.persistOutcome(task, 'succeeded', () => this.outboxService.markSucceeded(task.id, this.workerId, outcome.result))
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      const stack = err instanceof Error ? err.stack : undefined
      this.logger.warn(`Outbox 任务执行失败 [${task.taskType}#${task.id}]：${message}`)
      if (stack)
        this.logger.debug(stack)
      // 处理器失败的重试是预期行为：写入失败时任务保持 PROCESSING，由租约超时兜底重回队列
      await this.persistFailure(task, message)
    }
    finally {
      heartbeat.stop()
    }
  }

  /**
   * 执行期间按租约 1/3 周期续期（下限 5 秒），防止长任务被其他 Worker 按租约超时重复认领。
   * 续期发现租约漂移（返回 false）即停止心跳并留错误证据——继续执行，但结果写入会被持有者校验拒绝。
   */
  private startLeaseHeartbeat(task: OutboxTaskEntity, leaseMs: number): { stop(): void } {
    const intervalMs = Math.max(5_000, Math.floor(leaseMs / 3))
    let drifted = false
    const timer = setInterval(() => {
      void this.outboxService
        .extendLease(task.id, this.workerId, leaseMs)
        .then((ok) => {
          if (!ok && !drifted) {
            drifted = true
            clearInterval(timer)
            this.logger.error(
              `Outbox 任务租约已漂移（可能被其他 Worker 接管）[${task.taskType}#${task.id}]，停止续期；结果写入将被持有者校验拒绝`,
            )
          }
        })
        .catch((err: unknown) => {
          const stack = err instanceof Error ? err.stack : String(err)
          this.logger.warn(`Outbox 任务租约续期失败（将在下轮心跳重试）[${task.taskType}#${task.id}]：${stack}`)
        })
    }, intervalMs)
    return { stop: () => clearInterval(timer) }
  }

  /**
   * 持久化「外部结果已定」的任务终态（成功 / 结果未知）：
   * 写库瞬时失败按退避重试；重试耗尽后成功结果不得降级为可重试失败（防重复外发），转 UNKNOWN 冻结待人工核查。
   */
  private async persistOutcome(
    task: OutboxTaskEntity,
    kind: 'succeeded' | 'unknown',
    apply: () => Promise<boolean>,
  ): Promise<void> {
    const maxPersistAttempts = 3
    let lastError = ''
    for (let attempt = 1; attempt <= maxPersistAttempts; attempt++) {
      try {
        const ok = await apply()
        if (ok)
          return
        // 持有者校验未通过：租约漂移，任务结果归属新持有者，禁止覆盖
        this.logger.error(
          `Outbox 任务结果写入未生效（租约漂移）[${task.taskType}#${task.id}]，外部侧结果：${kind === 'succeeded' ? '已成功' : '结果未知'}，请人工核对`,
        )
        return
      }
      catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err)
        if (attempt < maxPersistAttempts)
          await new Promise(resolve => setTimeout(resolve, 200 * 2 ** (attempt - 1)))
      }
    }

    this.logger.error(`Outbox 任务结果持久化失败（已重试 ${maxPersistAttempts} 次）[${task.taskType}#${task.id}]：${lastError}`)
    if (kind === 'succeeded') {
      try {
        const ok = await this.outboxService.markUnknown(task.id, this.workerId, `外部操作已成功但结果持久化失败：${lastError}`)
        if (!ok) {
          this.logger.error(`Outbox 任务转 UNKNOWN 未生效（租约漂移）[${task.taskType}#${task.id}]，请人工核对`)
        }
      }
      catch (err: unknown) {
        const stack = err instanceof Error ? err.stack : String(err)
        this.logger.error(`Outbox 任务转 UNKNOWN 失败，保持 PROCESSING 由租约超时兜底 [${task.taskType}#${task.id}]`, stack)
      }
    }
  }

  /** 记录处理器失败：写入失败仅留证据，任务保持 PROCESSING 由租约超时兜底重回队列 */
  private async persistFailure(task: OutboxTaskEntity, message: string): Promise<void> {
    try {
      const next = await this.outboxService.markFailed(task.id, this.workerId, message)
      if (next === null) {
        this.logger.error(`Outbox 任务失败状态写入未生效（租约漂移）[${task.taskType}#${task.id}]，将由租约超时兜底`)
      }
    }
    catch (err: unknown) {
      const stack = err instanceof Error ? err.stack : String(err)
      this.logger.error(`Outbox 任务失败状态写入异常 [${task.taskType}#${task.id}]，将由租约超时兜底：${stack}`)
    }
  }
}
