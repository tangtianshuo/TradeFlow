/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘产品快照行实体（crm_inquiry_item）：冻结 PIM SKU 不可变版本快照并兼容无 SKU 自定义咨询
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('crm_inquiry_item')
@Index('idx_crm_inquiry_item_inquiry', ['inquiryId'])
export class CrmInquiryItemEntity extends BaseEntity {
  /** 所属询盘 ID（逻辑外键 crm_inquiry.id） */
  @Column({ type: 'uuid' })
  inquiryId: string

  /** 共享产品 ID（可空） */
  @Column({ type: 'uuid', nullable: true })
  productId: string | null

  /** SKU ID（可空） */
  @Column({ type: 'uuid', nullable: true })
  skuId: string | null

  /** 冻结的不可变 SKU 版本快照 ID（逻辑外键 pim_sku_version.id） */
  @Column({ type: 'uuid', nullable: true })
  skuVersionId: string | null

  /** 冻结时的 SKU 编码快照 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  skuCodeSnapshot: string | null

  /** 冻结时的产品名称快照 */
  @Column({ type: 'varchar', length: 200, nullable: true })
  productNameSnapshot: string | null

  /** 冻结时的规格快照 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  specSnapshot: Record<string, unknown>

  /** 询价数量（PG numeric 读出为 string） */
  @Column({ type: 'numeric', precision: 14, scale: 4, nullable: true })
  quantity: string | null

  /** 计量单位 */
  @Column({ type: 'varchar', length: 32, nullable: true })
  unit: string | null

  /** 买家自定义需求文本 */
  @Column({ type: 'text', nullable: true })
  customRequirement: string | null
}
