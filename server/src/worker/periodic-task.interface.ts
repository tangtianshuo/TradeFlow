/*
 * 作者: Harley-xk
 * 创建: 2026-12-13
 *
 * 描述: 周期任务来源契约：业务模块声明需要周期入队的 Outbox 任务，调度器负责幂等入队
 */

/** 一个待入队的周期任务草稿（幂等键由来源按时间窗口生成，重复入队由唯一键去重） */
export interface PeriodicTaskDraft {
  taskType: string
  idempotencyKey: string
  payload?: Record<string, unknown>
  /** 同库串行键（如邮箱同步按 mailbox 隔离），与手动触发共用同一键格式 */
  connectionKey?: string | null
  isOutbound?: boolean
}

/** 周期任务来源：各业务模块提供本模块的周期任务清单，Worker 调度器定时聚合 */
export interface OutboxPeriodicSource {
  /** 来源名称，用于日志定位 */
  readonly name: string
  /** 返回当前时刻应确保入队的任务草稿（按时间窗口幂等，调度器每轮重复调用） */
  listDueTasks(now: Date): Promise<PeriodicTaskDraft[]>
}

export const OUTBOX_PERIODIC_SOURCES = 'OUTBOX_PERIODIC_SOURCES'
