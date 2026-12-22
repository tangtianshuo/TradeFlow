/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 获客看板维度行快照实体（growth_board_stat）：每行 = 来源 × 维度类型 × 维度键 × 统计月 × 币种
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../../common/orm/base.entity'
import type { GrowthBoardDimType } from '../board.constants'

/**
 * 维度行制设计（获客看板设计 §5.1）：
 * - currency = '' 的行为计数行（承载全部计数与清洗审计列）；
 * - currency = ISO 4217 的行为金额行（承载该币种清洗后金额合计）；
 * - 全窗口维度（buyer / supplier）stat_month 用哨兵 'ALL'（PG 唯一索引中 NULL 互不冲突会破坏幂等）。
 */
@Entity('growth_board_stat')
@Index('uk_growth_board_stat', ['sourceCode', 'dimType', 'statMonth', 'dimKey', 'currency'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('ix_growth_board_query', ['dimType', 'sourceCode', 'statMonth'])
export class GrowthBoardStatEntity extends BaseEntity {
  /** 统计月 'YYYY-MM'；全窗口维度（buyer / supplier）用哨兵 'ALL' */
  @Column({ type: 'varchar', length: 7 })
  statMonth: string

  /** 维度类型六值（CHECK 约束同迁移） */
  @Column({ type: 'varchar', length: 24 })
  dimType: GrowthBoardDimType

  /** 来源码；授标环行恒 'ALL' */
  @Column({ type: 'varchar', length: 64 })
  sourceCode: string

  /** 品类体系 CPV / NAICS / NONE / ...（仅 category_month 行；他行空串） */
  @Column({ type: 'varchar', length: 32, default: '' })
  scheme: string

  /** 维度键单列编码：month 行 ''；country_month 行国别码；category_month 行 {scheme}:{前缀组}；buyer / supplier 行归一化名 */
  @Column({ type: 'varchar', length: 300, default: '' })
  dimKey: string

  /** 展示名：买方 / 供应商原名、国别中文名；品类行留空（标签由前端静态词典渲染） */
  @Column({ type: 'varchar', length: 300, default: '' })
  dimName: string

  /** '' = 计数行；ISO 4217 = 金额行（CHECK：currency = '' OR currency ~ '^[A-Z]{3}$'） */
  @Column({ type: 'varchar', length: 3, default: '' })
  currency: string

  /** 计数行 = 全部流程数；金额行 = 该币种有清洗后正金额的流程数 */
  @Column({ type: 'integer', default: 0 })
  processCount: number

  /** 核心获客池口径计数（有分类码且正金额，仅计数行承载） */
  @Column({ type: 'integer', default: 0 })
  qualifyingCount: number

  /** 授标数（仅 award_month / supplier 行） */
  @Column({ type: 'integer', default: 0 })
  awardCount: number

  /** 该币种清洗后金额合计（仅金额行；整数分累加后落两位小数，PG numeric 读出为 string） */
  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  amountTotal: string

  /** 金额缺失流程数（仅计数行；缺失率 = 此列 / process_count，分母口径显式） */
  @Column({ type: 'integer', default: 0 })
  amountMissingCount: number

  /** ≥100 亿截尾计数（仅计数行） */
  @Column({ type: 'integer', default: 0 })
  amountTrimmedCount: number

  /** 零 / 负剔除计数（仅计数行） */
  @Column({ type: 'integer', default: 0 })
  amountZeroNegCount: number

  /** <1000 微值计数（仅计数行） */
  @Column({ type: 'integer', default: 0 })
  amountMicroCount: number

  /** 最近活跃月 'YYYY-MM'（仅 buyer / supplier 行；选品活跃度信号） */
  @Column({ type: 'varchar', length: 7, default: '' })
  lastActivityMonth: string

  /** 近 3 个完整自然月计数（仅 buyer / supplier 行），命名策略不会自动在数字 3 前补下划线 */
  @Column({ name: 'recent_3m_count', type: 'integer', default: 0 })
  recent3mCount: number

  /** 快照窗口起点（行冗余，接口 meta 直读） */
  @Column({ type: 'date' })
  snapshotWindowStart: string

  /** 快照窗口末日（含当日） */
  @Column({ type: 'date' })
  snapshotWindowEnd: string

  /** 重算时刻 */
  @Column({ type: 'timestamptz' })
  snapshotComputedAt: Date

  /** 平台快照版本（末页 meta） */
  @Column({ type: 'varchar', length: 64, nullable: true })
  snapshotVersion: string | null

  /** 品类桶保留的完整原码样本（仅 category_month 计数行承载，钻取代表码唯一归源依据） */
  @Column({ type: 'jsonb', nullable: true })
  sampleCodes: string[] | null
}
