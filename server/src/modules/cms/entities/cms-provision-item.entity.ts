/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量建站明细实体（cms_provision_item）：记录单站入参快照、生成站点 ID 与失败诊断信息
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_PROVISION_ITEM_STATUS } from '../cms.constants'

@Entity('cms_provision_item')
@Index('uk_cms_provision_item_batch_code', ['batchId', 'siteCode'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CmsProvisionItemEntity extends BaseEntity {
  /** 所属批次（逻辑外键 cms_provision_batch.id） */
  @Column({ type: 'uuid' })
  batchId: string

  /** 目标站点编码 */
  @Column({ type: 'varchar', length: 64 })
  siteCode: string

  /** 目标主域 */
  @Column({ type: 'varchar', length: 255 })
  primaryHost: string

  /** 该站建站输入快照 */
  @Column({ type: 'jsonb' })
  inputPayload: Record<string, unknown>

  /** 成功后生成的 cms_site.id（逻辑外键） */
  @Column({ type: 'uuid', nullable: true })
  createdSiteId: string | null

  /** 状态：0=待执行，1=成功，2=失败 */
  @Column({ type: 'smallint', default: CMS_PROVISION_ITEM_STATUS.PENDING })
  status: number

  /** 失败诊断信息 */
  @Column({ type: 'text', nullable: true })
  errorMessage: string | null
}
