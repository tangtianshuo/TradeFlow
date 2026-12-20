/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 销售待办任务实体（crm_todo）：承载待接单、待首复、跟进、售后与复购提醒，随改派与交接联动转移
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_TODO_STATUS } from '../crm.constants'

@Entity('crm_todo')
@Index('idx_crm_todo_assignee_status', ['assigneeId', 'status', 'dueAt'])
export class CrmTodoEntity extends BaseEntity {
  @Column({ type: 'uuid', nullable: true })
  mailThreadId: string | null

  /** 所属站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 关联商机 ID */
  @Column({ type: 'uuid', nullable: true })
  opportunityId: string | null

  /** 关联询盘 ID */
  @Column({ type: 'uuid', nullable: true })
  inquiryId: string | null

  /** 当前执行人（随改派/交接同步变更） */
  @Column({ type: 'uuid' })
  assigneeId: string

  /** 待办类型：1=待接单，2=待首复，3=跟进到期，4=售后任务，5=复购提醒 */
  @Column({ type: 'smallint' })
  todoType: number

  /** 待办标题 */
  @Column({ type: 'varchar', length: 200 })
  title: string

  /** 截止时间 */
  @Column({ type: 'timestamptz', nullable: true })
  dueAt: Date | null

  /** 状态：0=待处理，1=已完成，2=已取消 */
  @Column({ type: 'smallint', default: CRM_TODO_STATUS.PENDING })
  status: number

  /** 完成时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null
}
