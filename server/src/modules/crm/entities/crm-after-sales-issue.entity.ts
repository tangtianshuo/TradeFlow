/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 售后问题工单实体（crm_after_sales_issue）：未解决前阻断关闭售后任务并触发定向推荐第 1 重抑制
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_AFTER_SALES_ISSUE_STATUS } from '../crm.constants'

@Entity('crm_after_sales_issue')
@Index('idx_crm_after_sales_issue_task', ['taskId', 'status'])
@Index('idx_crm_after_sales_issue_account', ['accountId', 'status'])
export class CrmAfterSalesIssueEntity extends BaseEntity {
  /** 所属售后回访任务 ID */
  @Column({ type: 'uuid' })
  taskId: string

  /** 客户公司 ID */
  @Column({ type: 'uuid' })
  accountId: string

  /** 关联订单 ID */
  @Column({ type: 'uuid' })
  orderId: string

  /** 问题类型：1=质量瑕疵，2=数量短少，3=物流破损延误，4=单证/操作疑问 */
  @Column({ type: 'smallint' })
  issueType: number

  /** 严重程度：1=低，2=中，3=高，4=严重 */
  @Column({ type: 'smallint', default: 2 })
  severity: number

  /** 指派处理人 ID */
  @Column({ type: 'uuid' })
  assigneeId: string

  /** 问题描述 */
  @Column({ type: 'text' })
  description: string

  /** 处理方案与结果说明 */
  @Column({ type: 'text', nullable: true })
  resolutionNote: string | null

  /** 解决凭证私有存储键（private/crm/after-sales/...） */
  @Column({ type: 'varchar', length: 300, nullable: true })
  evidenceStorageKey: string | null

  /** 工单状态：0=待处理，1=处理中，2=已解决，3=已关闭 */
  @Column({ type: 'smallint', default: CRM_AFTER_SALES_ISSUE_STATUS.OPEN })
  status: number

  /** 解决时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null
}
