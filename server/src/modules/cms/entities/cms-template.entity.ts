/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点模板实体（cms_template）：维护设计 Token 与默认页面/区块蓝图及版本演进
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_ENABLE_STATUS } from '../cms.constants'
import type { TemplatePageSchema } from '../cms.constants'

@Entity('cms_template')
@Index('uk_cms_template_code', ['code'], { unique: true, where: 'deleted_at IS NULL' })
export class CmsTemplateEntity extends BaseEntity {
  /** 模板唯一编码 */
  @Column({ type: 'varchar', length: 64 })
  code: string

  /** 模板名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string

  /** 适用行业与场景说明 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null

  /** 模板版本号 */
  @Column({ type: 'integer', default: 1 })
  templateVersion: number

  /** 预设配色、字体、圆角等设计 Token */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  themeTokens: Record<string, unknown>

  /** 默认页面与区块蓝图 JSON */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  defaultPagesSchema: TemplatePageSchema[]

  /** 状态：1=启用，0=停用 */
  @Column({ type: 'smallint', default: CMS_ENABLE_STATUS.ENABLED })
  status: number
}
