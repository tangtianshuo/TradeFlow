/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 离职交接明细实体（crm_handover_item）：逐对象记录客户、商机、询盘、待办及邮箱线程移交结果
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_HANDOVER_ITEM_STATUS } from '../crm.constants'

@Entity('crm_handover_item')
@Index('idx_crm_handover_item_batch', ['batchId', 'objectType'])
export class CrmHandoverItemEntity extends BaseEntity {
  /** 所属交接批次 ID */
  @Column({ type: 'uuid' })
  batchId: string

  /** 对象类型（ACCOUNT / OPPORTUNITY / INQUIRY / TODO / AFTER_SALES_TASK / MAIL_THREAD / MAIL_ROUTE 等） */
  @Column({ type: 'varchar', length: 40 })
  objectType: string

  /** 目标对象 ID */
  @Column({ type: 'uuid' })
  objectId: string

  /** 执行状态：1=成功，2=跳过，3=失败 */
  @Column({ type: 'smallint', default: CRM_HANDOVER_ITEM_STATUS.SUCCEEDED })
  status: number

  /** 执行明细说明 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  detail: string | null
}
