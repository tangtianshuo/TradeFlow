/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 报价版本主表实体（order_quote）：同商机多版本报价，正式发出后版本冻结、变更派生新版本
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { ORDER_QUOTE_STATUS } from '../order.constants'

@Entity('order_quote')
@Index('uk_order_quote_group_ver', ['quoteGroupNo', 'versionNo'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_order_quote_site_status', ['siteId', 'status'])
@Index('idx_order_quote_opportunity', ['opportunityId'])
export class OrderQuoteEntity extends BaseEntity {
  /** 同商机报价组编号（组内版本递增） */
  @Column({ type: 'varchar', length: 36 })
  quoteGroupNo: string

  /** 自增版本号（组内从 1 单调递增） */
  @Column({ type: 'integer' })
  versionNo: number

  /** 关联商机 ID（逻辑外键 crm_opportunity.id） */
  @Column({ type: 'uuid' })
  opportunityId: string

  /** 所属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 买家客户 ID（逻辑外键 crm_account.id，可空） */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 报价负责人 */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 贸易术语（FOB/CIF/EXW/DDP 等） */
  @Column({ type: 'varchar', length: 16 })
  incoterm: string

  /** 贸易术语交货地名 */
  @Column({ type: 'varchar', length: 120 })
  namedPlace: string

  /** 付款条款描述 */
  @Column({ type: 'varchar', length: 255 })
  paymentTerms: string

  /** 交货周期（天） */
  @Column({ type: 'integer' })
  leadTimeDays: number

  /** 报价有效期截止时刻 */
  @Column({ type: 'timestamptz' })
  validUntil: Date

  /** 报价币种 */
  @Column({ type: 'varchar', length: 8 })
  currency: string

  /** 运费 */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  freightAmount: string

  /** 打样费 */
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 })
  sampleFee: string

  /** 整单合计金额（行小计 + 运费 + 打样费） */
  @Column({ type: 'numeric', precision: 16, scale: 2, default: 0 })
  totalAmount: string

  /** 预估毛利率（0~1；null = 未评估，不参与异常审批阈值判定） */
  @Column({ type: 'numeric', precision: 7, scale: 4, nullable: true })
  estimatedMarginRate: string | null

  /** 版本状态：0草稿 1待审批 2待发送 3已正式发出 4已替代 5已过期 6已撤回 */
  @Column({ type: 'smallint', default: ORDER_QUOTE_STATUS.DRAFT })
  status: number

  /** 双语 PDF / PI 私有存储键 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  pdfStorageKey: string | null

  /** PDF 文件 SHA-256 校验值（生成时计算回写） */
  @Column({ type: 'varchar', length: 64, nullable: true })
  pdfSha256: string | null

  /** 关联发送凭证（Mail 模块邮件消息 ID） */
  @Column({ type: 'uuid', nullable: true })
  mailMessageId: string | null

  /** 正式发出时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null

  /** 版本冻结时刻（正式发出时与 PDF 一并冻结） */
  @Column({ type: 'timestamptz', nullable: true })
  frozenAt: Date | null
}
