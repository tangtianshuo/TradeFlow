/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户公司主档实体（crm_account）：维护企业编号、邮箱域名、主负责人及合并归档状态
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CRM_ACCOUNT_STATUS, CRM_CUSTOMER_TIER } from '../crm.constants'

@Entity('crm_account')
@Index('uk_crm_account_no', ['accountNo'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_crm_account_domain', ['emailDomain'])
@Index('idx_crm_account_owner', ['ownerId'])
export class CrmAccountEntity extends BaseEntity {
  /** 企业客户编号 */
  @Column({ type: 'varchar', length: 32 })
  accountNo: string

  /** 公司名称 */
  @Column({ type: 'varchar', length: 180 })
  companyName: string

  /** 国家/地区 ISO 码 */
  @Column({ type: 'varchar', length: 8, nullable: true })
  countryCode: string | null

  /** 规范化企业邮箱域名（排除公共邮箱域） */
  @Column({ type: 'varchar', length: 120, nullable: true })
  emailDomain: string | null

  /** 客户官网 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  website: string | null

  /** 主负责人（逻辑外键 system_users.id） */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 首次建档来源站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid', nullable: true })
  primarySiteId: string | null

  /** 状态：0=停用，1=正常，2=已合并归档 */
  @Column({ type: 'smallint', default: CRM_ACCOUNT_STATUS.ACTIVE })
  status: number

  /** 被合并后的目标客户 ID */
  @Column({ type: 'uuid', nullable: true })
  mergedIntoId: string | null

  /** 客户分层等级：0=未分级，1=A 级重点，2=B 级潜力，3=C 级常规，4=D 级观察 */
  @Column({ type: 'smallint', default: CRM_CUSTOMER_TIER.UNRATED })
  customerTier: number

  /** 客户标签数组 */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  tags: string[]

  /** 客户所属行业或业务类型 */
  @Column({ type: 'varchar', length: 120, nullable: true })
  industry: string | null

  /** AI 背调沉淀的买家企业画像摘要 */
  @Column({ type: 'text', nullable: true })
  aiProfileSummary: string | null
}
