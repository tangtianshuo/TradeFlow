/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 外贸单证实体（order_document）：PI/CI/PL/BL 等单证归档与放单状态
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  ORDER_DOC_RELEASE_STATUS,
  ORDER_DOCUMENT_TYPE,
} from '../order.constants'

@Entity('order_document')
@Index('idx_order_document_order_type', ['orderId', 'docType'])
@Index('idx_order_document_batch', ['batchId'])
export class OrderDocumentEntity extends BaseEntity {
  /** 所属销售订单 ID（逻辑外键 order_sales_order.id） */
  @Column({ type: 'uuid' })
  orderId: string

  /** 关联履约批次 ID（按批单证如装箱单，整单级为 null） */
  @Column({ type: 'uuid', nullable: true })
  batchId: string | null

  /** 单证类型：1=PI，2=CI，3=PL，4=提单 BL，5=产地证/其他 */
  @Column({ type: 'smallint', default: ORDER_DOCUMENT_TYPE.PI })
  docType: number

  /** 原始文件名 */
  @Column({ type: 'varchar', length: 200 })
  fileName: string

  /** 私有存储键（private/order/documents/...） */
  @Column({ type: 'varchar', length: 300 })
  storageKey: string

  /** 放单状态：0=待审核，1=待放单，2=已放单 */
  @Column({ type: 'smallint', default: ORDER_DOC_RELEASE_STATUS.PENDING_REVIEW })
  releaseStatus: number

  /** 放单操作人 */
  @Column({ type: 'uuid', nullable: true })
  releasedBy: string | null

  /** 放单时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  releasedAt: Date | null
}
