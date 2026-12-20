/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 审批单实体：不可逆动作与产出采纳的审批快照（阶段一为产出采纳，阶段三扩展至运行中动作冻结）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { AI_APPROVAL_STATUS } from '../ai.constants'

@Entity('ai_approvals')
@Index('idx_ai_approvals_status', ['status'])
@Index('idx_ai_approvals_task', ['taskId'])
export class AiApprovalEntity extends BaseEntity {
  /** 所属任务 id */
  @Column({ type: 'uuid' })
  taskId: string

  /** 承接员工 id（冗余便于按员工查询） */
  @Column({ type: 'uuid' })
  workerId: string

  /** 动作 / 产出快照（审批卡片展示内容：将执行的动作或草稿全文） */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  actionSnapshot: Record<string, unknown>

  /** 截图存储引用（阶段三 computer use 冻结现场；阶段一为空） */
  @Column({ type: 'varchar', length: 300, nullable: true })
  screenshotRef: string | null

  /** 审批状态（AI_APPROVAL_STATUS） */
  @Column({ type: 'smallint', default: AI_APPROVAL_STATUS.PENDING })
  status: number

  /** 审批人（主人；系统超时取消时为空） */
  @Column({ type: 'uuid', nullable: true })
  approverId: string | null

  /** 决议时间 */
  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null

  /** 审批意见 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  comment: string | null
}
