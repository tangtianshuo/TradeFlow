/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘私有附件实体（crm_inquiry_attachment）：落私有前缀并由 Worker 扫描通过后方可受控下载
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_ATTACHMENT_SCAN_STATUS } from '../crm.constants'

@Entity('crm_inquiry_attachment')
@Index('idx_crm_inquiry_att_inquiry', ['inquiryId'])
@Index('idx_crm_inquiry_att_key', ['storageKey'])
export class CrmInquiryAttachmentEntity extends BaseEntity {
  /** 所属询盘 ID */
  @Column({ type: 'uuid' })
  inquiryId: string

  /** 所属站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** 原始文件名 */
  @Column({ type: 'varchar', length: 200 })
  fileName: string

  /** 私有对象存储键（private/crm/inquiries/{siteId}/{inquiryId}/{attId}） */
  @Column({ type: 'varchar', length: 300 })
  storageKey: string

  /** MIME 类型 */
  @Column({ type: 'varchar', length: 100 })
  mimeType: string

  /** 文件大小（字节，bigint） */
  @Column({ type: 'bigint' })
  fileSize: string

  /** 安全扫描状态：0=待扫描，1=安全，2=隔离 */
  @Column({ type: 'smallint', default: CRM_ATTACHMENT_SCAN_STATUS.PENDING })
  scanStatus: number

  /** 扫描详情/隔离原因 */
  @Column({ type: 'varchar', length: 300, nullable: true })
  scanDetail: string | null
}
