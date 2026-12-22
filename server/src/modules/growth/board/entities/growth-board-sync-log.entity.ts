/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板同步批次日志实体（growth_board_sync_log）：只插入不更新，失败 / 部分行仍记部分成果对账
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../../common/orm/base.entity'
import type { DatahubResponseMeta } from '../../../datahub-client/datahub-client.types'

/** 同步批次记录状态：success 全部月片成功 / partial 部分月片成功 / failed 任务失败 */
export type GrowthBoardSyncStatus = 'success' | 'partial' | 'failed'

@Entity('growth_board_sync_log')
@Index('ix_growth_board_sync_source', ['sourceCode', 'syncKind', 'createTime'])
export class GrowthBoardSyncLogEntity extends BaseEntity {
  /** 来源码；'ALL' 表示授标环 */
  @Column({ type: 'varchar', length: 64 })
  sourceCode: string

  /** 同步环类型（CHECK 双值） */
  @Column({ type: 'varchar', length: 16 })
  syncKind: 'process' | 'awards'

  /** 触发方式：cron 周期调度 / manual 手动触发 */
  @Column({ type: 'varchar', length: 16 })
  triggerKind: 'cron' | 'manual'

  /** 同步窗口起点 */
  @Column({ type: 'date' })
  windowStart: string

  /** 同步窗口终点（含当日） */
  @Column({ type: 'date' })
  windowEnd: string

  /** 批次状态（CHECK 三值） */
  @Column({ type: 'varchar', length: 16 })
  status: GrowthBoardSyncStatus

  /** 实拉页数（失败行也记部分成果） */
  @Column({ type: 'integer', default: 0 })
  fetchedPages: number

  /** 实拉行数 */
  @Column({ type: 'integer', default: 0 })
  fetchedRows: number

  /** 落表维度行数 */
  @Column({ type: 'integer', default: 0 })
  aggregatedRows: number

  /** 无法归月行数（防误读：接口透出缺失率） */
  @Column({ type: 'integer', default: 0 })
  dateMissingCount: number

  /** 占位供应商过滤数 */
  @Column({ type: 'integer', default: 0 })
  placeholderSupplierCount: number

  /** ≥100 亿截尾金额计数 */
  @Column({ type: 'integer', default: 0 })
  trimmedAmountCount: number

  /** 零 / 负剔除金额计数 */
  @Column({ type: 'integer', default: 0 })
  zeroNegAmountCount: number

  /** <1000 微值金额计数 */
  @Column({ type: 'integer', default: 0 })
  microAmountCount: number

  /** 失败 / 截断原因（含 source_missing / rate_limited / truncated 机器可读前缀 + 人类可读详情） */
  @Column({ type: 'text', default: '' })
  errorMessage: string

  /** 429 复位时间 */
  @Column({ type: 'timestamptz', nullable: true })
  rateLimitedResetAt: Date | null

  /** 逐来源许可 meta.license 原样落库（许可硬义务） */
  @Column({ type: 'jsonb', nullable: true })
  licenseMeta: DatahubResponseMeta['license'] | null

  /** 组合署名句 meta.attribution 原样落库（许可硬义务） */
  @Column({ type: 'text', nullable: true })
  attribution: string | null

  /** 平台快照版本 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  snapshotVersion: string | null

  /** 任务耗时毫秒（成功与失败都写） */
  @Column({ type: 'integer', nullable: true })
  durationMs: number | null

  /** 完成时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null
}
