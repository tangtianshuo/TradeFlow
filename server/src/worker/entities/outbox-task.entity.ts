/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: PG Outbox 持久化任务实体：支持事务入队、幂等键、连接级并发隔离、租约抢占与退避重试
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../common/orm/base.entity'

/** 任务状态码（遵循数据库建表规约：状态存码不存串 smallint） */
export enum OutboxTaskStatus {
  /** 待执行 / 等待退避重试 */
  PENDING = 0,
  /** 已被某 Worker 持有租约执行中 */
  PROCESSING = 1,
  /** 执行成功 */
  SUCCEEDED = 2,
  /** 人工/终态失败记录（保留枚举语义，自动重试耗尽进 DEAD） */
  FAILED = 3,
  /** 外部投递结果未知：禁止自动重试，须先核查防止重发 */
  UNKNOWN = 4,
  /** 超过最大重试次数，进入后台异常队列待人工处理 */
  DEAD = 5,
  /** 已人工取消（如备份恢复演练时清理历史待发任务） */
  CANCELLED = 6,
}

@Entity('worker_outbox_tasks')
@Index('uk_worker_outbox_idempotency_key', ['idempotencyKey'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_worker_outbox_claim', ['status', 'nextRunAt'])
@Index('idx_worker_outbox_conn', ['connectionKey', 'status'])
export class OutboxTaskEntity extends BaseEntity {
  /** 任务类型标识，如 mail.imap.sync / mail.smtp.send / wecom.notify */
  @Column({ type: 'varchar', length: 80 })
  taskType: string

  /** 业务幂等键：同一有效幂等键仅入队一次 */
  @Column({ type: 'varchar', length: 160 })
  idempotencyKey: string

  /** 连接级隔离键（如 mailbox:<id>）：同一时刻最多仅一个任务处于执行中 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  connectionKey: string | null

  /** 是否属于对外投递任务（恢复演练开启 PAUSE_OUTBOUND 时跳过） */
  @Column({ type: 'boolean', default: false })
  isOutbound: boolean

  /** 任务载荷 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  payload: Record<string, unknown>

  /** 当前状态 */
  @Column({ type: 'smallint', default: OutboxTaskStatus.PENDING })
  status: OutboxTaskStatus

  /** 已尝试执行次数 */
  @Column({ type: 'integer', default: 0 })
  attempts: number

  /** 最大重试次数 */
  @Column({ type: 'integer', default: 5 })
  maxAttempts: number

  /** 下次允许被抢占执行的时刻 */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  nextRunAt: Date

  /** 当前持有租约的 Worker 实例标识 */
  @Column({ type: 'varchar', length: 100, nullable: true })
  leaseOwner: string | null

  /** 租约到期时间 */
  @Column({ type: 'timestamptz', nullable: true })
  leaseUntil: Date | null

  /** 最近一次失败或未知原因 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 成功执行结果摘要 */
  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, unknown> | null

  /** 终态完结时间（成功 / 死信 / 未知 / 取消） */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null
}
