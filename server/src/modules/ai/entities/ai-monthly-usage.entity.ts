/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: 员工月度调用用量与短期独占调用凭证
 */
import { Column, Entity, PrimaryColumn } from 'typeorm'

@Entity('ai_monthly_usage')
export class AiMonthlyUsageEntity {
  @PrimaryColumn('uuid')
  workerId: string

  @PrimaryColumn('date')
  monthStart: string

  @Column('bigint', { default: 0 })
  tokens: string

  @Column('uuid', { nullable: true })
  claimId: string | null

  @Column('timestamptz', { nullable: true })
  claimUntil: Date | null
}
