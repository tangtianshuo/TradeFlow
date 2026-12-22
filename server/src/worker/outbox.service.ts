/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Outbox 持久化任务服务：支持同库事务幂等入队、租约原子抢占、连接级隔离、退避重试与异常恢复
 */
import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, Repository } from 'typeorm'

import { OutboxTaskEntity, OutboxTaskStatus } from './entities/outbox-task.entity'

export interface EnqueueOutboxTaskInput {
  taskType: string
  idempotencyKey: string
  payload: Record<string, unknown>
  connectionKey?: string | null
  isOutbound?: boolean
  maxAttempts?: number
  nextRunAt?: Date
}

export interface EnqueueOutboxTaskResult {
  task: OutboxTaskEntity
  deduplicated: boolean
}

export interface ClaimOutboxBatchOptions {
  workerId: string
  limit: number
  leaseMs: number
  skipOutbound?: boolean
  now?: Date
}

/** 指数退避上限：1 小时 */
const MAX_BACKOFF_MS = 60 * 60 * 1000
/** 基础退避间隔：1 秒 */
const BASE_BACKOFF_MS = 1000

@Injectable()
export class OutboxService {
  constructor(
    @InjectRepository(OutboxTaskEntity)
    private readonly taskRepo: Repository<OutboxTaskEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  /**
   * 幂等入队：可传入业务事务的 EntityManager 保证与业务写同事务提交；
   * 相同有效 idempotencyKey 重复入队时返回既有任务且 deduplicated=true。
   */
  async enqueue(
    input: EnqueueOutboxTaskInput,
    manager?: EntityManager,
  ): Promise<EnqueueOutboxTaskResult> {
    const repo = manager ? manager.getRepository(OutboxTaskEntity) : this.taskRepo
    const maxAttempts = input.maxAttempts ?? this.configService.get<number>('worker.maxAttempts') ?? 5
    const nextRunAt = input.nextRunAt ?? new Date()

    const insertResult = await repo
      .createQueryBuilder()
      .insert()
      .into(OutboxTaskEntity)
      .values({
        taskType: input.taskType,
        idempotencyKey: input.idempotencyKey,
        connectionKey: input.connectionKey ?? null,
        isOutbound: input.isOutbound ?? false,
        payload: input.payload as never,
        status: OutboxTaskStatus.PENDING,
        attempts: 0,
        maxAttempts,
        nextRunAt,
      })
      .orIgnore()
      .execute()

    const inserted = insertResult.identifiers.some(id => id && Object.keys(id).length > 0)
    const task = await repo.findOneByOrFail({ idempotencyKey: input.idempotencyKey })
    return {
      task,
      deduplicated: !inserted,
    }
  }

  /**
   * 原子抢占可执行任务批次：
   * - 包含到期的 PENDING 任务与租约超时的 PROCESSING 任务
   * - 同一非空 connection_key 在库内或同批内最多仅允许 1 条 PROCESSING 任务
   * - skipOutbound=true 时跳过 is_outbound=true 任务（恢复演练暂停投递）
   */
  async claimBatch(options: ClaimOutboxBatchOptions): Promise<OutboxTaskEntity[]> {
    const now = options.now ?? new Date()
    const leaseUntil = new Date(now.getTime() + options.leaseMs)
    const outboundFilter = options.skipOutbound ? 'AND t.is_outbound = false' : ''

    const sql = `
      WITH candidates AS (
        SELECT
          t.id,
          ROW_NUMBER() OVER (
            PARTITION BY COALESCE(t.connection_key, t.id::text)
            ORDER BY t.next_run_at ASC, t.create_time ASC
          ) AS conn_rank
        FROM worker_outbox_tasks t
        WHERE t.deleted_at IS NULL
          ${outboundFilter}
          AND (
            (t.status = $1 AND t.next_run_at <= $3)
            OR (t.status = $2 AND t.lease_until < $3)
          )
          AND (
            t.connection_key IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM worker_outbox_tasks active
              WHERE active.deleted_at IS NULL
                AND active.connection_key = t.connection_key
                AND active.status = $2
                AND active.lease_until >= $3
                AND active.id <> t.id
            )
          )
      ),
      picked AS (
        SELECT t.id
        FROM worker_outbox_tasks t
        INNER JOIN candidates c ON c.id = t.id AND c.conn_rank = 1
        ORDER BY t.next_run_at ASC, t.create_time ASC
        LIMIT $4
        FOR UPDATE OF t SKIP LOCKED
      )
      UPDATE worker_outbox_tasks target
      SET
        status = $2,
        lease_owner = $5,
        lease_until = $6,
        update_time = $3
      FROM picked
      WHERE target.id = picked.id
      RETURNING target.*
    `

    const result = await this.dataSource.query<unknown>(sql, [
      OutboxTaskStatus.PENDING,
      OutboxTaskStatus.PROCESSING,
      now,
      options.limit,
      options.workerId,
      leaseUntil,
    ])

    // TypeORM 的 dataSource.query 对 UPDATE 语句返回 [rows, affected] 复合结构而非纯行数组，
    // 须取首段才是 RETURNING 行集；误将复合结构当行集映射会产出全字段为空的幽灵任务
    const rows: Record<string, unknown>[]
      = Array.isArray(result) && result.length === 2
        && Array.isArray(result[0]) && typeof result[1] === 'number'
        ? (result[0] as Record<string, unknown>[])
        : Array.isArray(result)
          ? (result as Record<string, unknown>[])
          : []

    return rows.map(row => this.mapRawRow(row))
  }

  /**
   * 续期执行中任务的租约（心跳）：仅当前持有者可续，防止长任务在执行期间
   * 被其他 Worker 按租约超时重新认领造成重复执行。租约漂移（返回 false）时调用方应停止续期。
   */
  async extendLease(id: string, leaseOwner: string, leaseMs: number, now?: Date): Promise<boolean> {
    const base = now ?? new Date()
    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({ leaseUntil: new Date(base.getTime() + leaseMs) })
      .where('id = :id AND status = :status AND lease_owner = :leaseOwner', {
        id,
        status: OutboxTaskStatus.PROCESSING,
        leaseOwner,
      })
      .execute()

    return (res.affected ?? 0) > 0
  }

  /** 标记任务执行成功（校验 leaseOwner 防止租约漂移后误覆盖） */
  async markSucceeded(
    id: string,
    leaseOwner: string,
    result?: Record<string, unknown>,
  ): Promise<boolean> {
    const now = new Date()
    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.SUCCEEDED,
        result: (result ?? null) as never,
        lastError: null,
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: now,
      })
      .where('id = :id AND status = :status AND lease_owner = :leaseOwner', {
        id,
        status: OutboxTaskStatus.PROCESSING,
        leaseOwner,
      })
      .execute()

    return (res.affected ?? 0) > 0
  }

  /** 记录一次执行失败：未达上限按指数退避重回 PENDING，达到上限转入 DEAD 异常队列 */
  async markFailed(id: string, leaseOwner: string, errorMessage: string): Promise<OutboxTaskStatus | null> {
    const task = await this.taskRepo.findOneBy({ id })
    if (task?.status !== OutboxTaskStatus.PROCESSING || task.leaseOwner !== leaseOwner)
      return null

    const nextAttempts = task.attempts + 1
    const exhausted = nextAttempts >= task.maxAttempts
    const now = new Date()
    const nextStatus = exhausted ? OutboxTaskStatus.DEAD : OutboxTaskStatus.PENDING
    const backoffMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (nextAttempts - 1))

    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: nextStatus,
        attempts: nextAttempts,
        lastError: errorMessage,
        nextRunAt: exhausted ? task.nextRunAt : new Date(now.getTime() + backoffMs),
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: exhausted ? now : null,
      })
      .where('id = :id AND status = :status AND lease_owner = :leaseOwner', {
        id,
        status: OutboxTaskStatus.PROCESSING,
        leaseOwner,
      })
      .execute()

    return (res.affected ?? 0) > 0 ? nextStatus : null
  }

  /** 标记外部结果未知：冻结任务待人工核查，禁止自动重发 */
  async markUnknown(id: string, leaseOwner: string, reason: string): Promise<boolean> {
    const now = new Date()
    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.UNKNOWN,
        attempts: () => 'attempts + 1',
        lastError: reason,
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: now,
      })
      .where('id = :id AND status = :status AND lease_owner = :leaseOwner', {
        id,
        status: OutboxTaskStatus.PROCESSING,
        leaseOwner,
      })
      .execute()

    return (res.affected ?? 0) > 0
  }

  /** 人工取消任务（用于备份恢复后清理历史待发队列） */
  async cancelTask(id: string, reason?: string): Promise<boolean> {
    const now = new Date()
    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.CANCELLED,
        lastError: reason ?? null,
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: now,
      })
      .where('id = :id AND status IN (:...statuses)', {
        id,
        statuses: [OutboxTaskStatus.PENDING, OutboxTaskStatus.UNKNOWN, OutboxTaskStatus.DEAD],
      })
      .execute()

    return (res.affected ?? 0) > 0
  }

  /** 同一业务手动重试已耗尽重试次数的内部任务。条件更新保证并发点击只恢复一次。 */
  async retryDead(id: string, input: EnqueueOutboxTaskInput): Promise<boolean> {
    const res = await this.taskRepo.createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.PENDING,
        payload: input.payload as never,
        attempts: 0,
        nextRunAt: new Date(),
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: null,
        lastError: null,
      })
      .where({
        id, taskType: input.taskType, idempotencyKey: input.idempotencyKey, isOutbound: false, status: OutboxTaskStatus.DEAD,
      })
      .andWhere('deleted_at IS NULL')
      .execute()
    return res.affected === 1
  }

  /** 人工核查后重放 DEAD / UNKNOWN 任务（重置重试次数并立即入队） */
  async replayTask(id: string): Promise<boolean> {
    const res = await this.taskRepo
      .createQueryBuilder()
      .update(OutboxTaskEntity)
      .set({
        status: OutboxTaskStatus.PENDING,
        attempts: 0,
        nextRunAt: new Date(),
        leaseOwner: null,
        leaseUntil: null,
        resolvedAt: null,
      })
      .where('id = :id AND status IN (:...statuses)', {
        id,
        statuses: [OutboxTaskStatus.DEAD, OutboxTaskStatus.UNKNOWN],
      })
      .execute()

    return (res.affected ?? 0) > 0
  }

  /** 查询后台异常队列（DEAD / UNKNOWN） */
  async listExceptionTasks(limit = 50): Promise<OutboxTaskEntity[]> {
    return this.taskRepo.find({
      where: { status: In([OutboxTaskStatus.DEAD, OutboxTaskStatus.UNKNOWN]) },
      order: { updateTime: 'DESC' },
      take: limit,
    })
  }

  private mapRawRow(row: Record<string, unknown>): OutboxTaskEntity {
    const entity = new OutboxTaskEntity()
    entity.id = row.id as string
    entity.creator = (row.creator as string | null) ?? null
    entity.createTime = new Date(row.create_time as string | Date)
    entity.updater = (row.updater as string | null) ?? null
    entity.updateTime = new Date(row.update_time as string | Date)
    entity.deletedAt = row.deleted_at ? new Date(row.deleted_at as string | Date) : null
    entity.taskType = row.task_type as string
    entity.idempotencyKey = row.idempotency_key as string
    entity.connectionKey = (row.connection_key as string | null) ?? null
    entity.isOutbound = Boolean(row.is_outbound)
    entity.payload = (row.payload as Record<string, unknown>) ?? {}
    entity.status = Number(row.status)
    entity.attempts = Number(row.attempts)
    entity.maxAttempts = Number(row.max_attempts)
    entity.nextRunAt = new Date(row.next_run_at as string | Date)
    entity.leaseOwner = (row.lease_owner as string | null) ?? null
    entity.leaseUntil = row.lease_until ? new Date(row.lease_until as string | Date) : null
    entity.lastError = (row.last_error as string | null) ?? null
    entity.result = (row.result as Record<string, unknown> | null) ?? null
    entity.resolvedAt = row.resolved_at ? new Date(row.resolved_at as string | Date) : null
    return entity
  }
}
