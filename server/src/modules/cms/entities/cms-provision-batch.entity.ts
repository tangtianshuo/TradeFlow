/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量建站批次实体（cms_provision_batch）：按 clientBatchKey 幂等控制与统计汇总
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_PROVISION_BATCH_STATUS } from '../cms.constants'

@Entity('cms_provision_batch')
@Index('uk_cms_provision_batch_key', ['clientBatchKey'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CmsProvisionBatchEntity extends BaseEntity {
  /** 客户端幂等批次键 */
  @Column({ type: 'varchar', length: 120 })
  clientBatchKey: string

  /** 使用的模板 ID（逻辑外键 cms_template.id） */
  @Column({ type: 'uuid' })
  templateId: string

  /** 使用的产品集合 ID（逻辑外键 cms_collection.id） */
  @Column({ type: 'uuid', nullable: true })
  collectionId: string | null

  /** 批建语言列表 */
  @Column({ type: 'jsonb' })
  locales: string[]

  /** 批次状态：0=处理中，1=全部成功，2=部分成功，3=全部失败 */
  @Column({ type: 'smallint', default: CMS_PROVISION_BATCH_STATUS.PROCESSING })
  status: number

  /** 站点总数 */
  @Column({ type: 'integer', default: 0 })
  totalCount: number

  /** 成功数 */
  @Column({ type: 'integer', default: 0 })
  successCount: number

  /** 失败数 */
  @Column({ type: 'integer', default: 0 })
  failedCount: number
}
