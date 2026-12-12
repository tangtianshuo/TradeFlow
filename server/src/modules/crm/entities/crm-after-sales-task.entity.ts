/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 售后回访任务实体（crm_after_sales_task）：基于订单交付幂等创建，通过部分唯一索引防重复创建
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  type AfterSalesSkuSummaryItem,
  CRM_AFTER_SALES_TASK_STATUS,
  CRM_AFTER_SALES_TASK_TYPE,
  CRM_WHOLE_ORDER_BATCH_ID,
} from '../crm.constants'

@Entity('crm_after_sales_task')
@Index('uk_crm_after_sales_dedup', ['sourceOrderId', 'fulfillmentBatchId', 'taskType'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_crm_after_sales_owner_status', ['ownerId', 'status'])
export class CrmAfterSalesTaskEntity extends BaseEntity {
  /** 客户公司 ID */
  @Column({ type: 'uuid' })
  accountId: string

  /** 主联系人 ID */
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null

  /** 来源站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 触发交付的订单 ID */
  @Column({ type: 'uuid' })
  sourceOrderId: string

  /** 触发交付的批次 ID（整单交付统一传哨兵 UUID 00000000-0000-0000-0000-000000000000 保证唯一索引幂等） */
  @Column({ type: 'uuid', default: CRM_WHOLE_ORDER_BATCH_ID })
  fulfillmentBatchId: string

  /** 售后任务类型：1=交付收货确认，2=定期使用回访 */
  @Column({ type: 'smallint', default: CRM_AFTER_SALES_TASK_TYPE.DELIVERY_CONFIRM })
  taskType: number

  /** 当前客户负责人 ID */
  @Column({ type: 'uuid' })
  ownerId: string

  /** 交付 SKU 与数量摘要快照 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  skuSummary: AfterSalesSkuSummaryItem[]

  /** 状态：0=待回访，1=处理中，2=已完成关闭，3=无反馈暂搁 */
  @Column({ type: 'smallint', default: CRM_AFTER_SALES_TASK_STATUS.PENDING })
  status: number

  /** 买家收货与使用反馈 */
  @Column({ type: 'text', nullable: true })
  feedbackSummary: string | null

  /** 下次跟进或推荐建议日期 */
  @Column({ type: 'timestamptz', nullable: true })
  nextContactAt: Date | null

  /** 任务关闭时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null
}
