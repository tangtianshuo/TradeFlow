/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 站点询盘受理与 AI 协同策略实体（crm_site_intake_policy）：配置单人直通负责人、AI 跟单专员与买家自动回执模板
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { CrmAutoReceiptTemplateI18n } from '../crm.constants'

@Entity('crm_site_intake_policy')
@Index('uk_crm_site_intake_policy_site', ['siteId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CrmSiteIntakePolicyEntity extends BaseEntity {
  /** 关联独立站 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 是否启用单人直通免认领 */
  @Column({ type: 'boolean', default: false })
  directAssignEnabled: boolean

  /** 直通默认负责人（逻辑外键 system_users.id） */
  @Column({ type: 'uuid', nullable: true })
  directOwnerId: string | null

  /** 是否启用新询盘 AI 自动预审草拟 */
  @Column({ type: 'boolean', default: false })
  aiTriageEnabled: boolean

  /** 绑定的 AI 跟单专员（逻辑外键 ai_workers.id） */
  @Column({ type: 'uuid', nullable: true })
  aiWorkerId: string | null

  /** 含明确 SKU/数量询盘是否允许 AI 自动创建草稿报价单 */
  @Column({ type: 'boolean', default: true })
  autoQuoteDraftEnabled: boolean

  /** 实时独立站表单提交是否发送固定模板买家确认回执 */
  @Column({ type: 'boolean', default: false })
  autoReceiptEnabled: boolean

  /** 回执发信身份（逻辑外键 mail_sender_identity.id） */
  @Column({ type: 'uuid', nullable: true })
  autoReceiptSenderIdentityId: string | null

  /** 双语固定回执主题与正文模板 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  autoReceiptTemplateI18n: CrmAutoReceiptTemplateI18n
}
