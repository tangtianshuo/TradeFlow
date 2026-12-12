/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 文案草稿实体（growth_ai_draft）：记录产品/站点/语种输入快照、AI 原始输出、人工降级编辑与采纳回写目标
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import {
  GROWTH_AI_DRAFT_STATUS,
  GROWTH_AI_DRAFT_TYPE,
  GROWTH_AI_SOURCE_TYPE,
  type GrowthDraftContentPayload,
} from '../growth.constants'

@Entity('growth_ai_draft')
@Index('idx_growth_ai_draft_site_status', ['siteId', 'status'])
@Index('idx_growth_ai_draft_product', ['productId'])
export class GrowthAiDraftEntity extends BaseEntity {
  /** 目标站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 关联 PIM 产品（逻辑外键 pim_product.id） */
  @Column({ type: 'uuid', nullable: true })
  productId: string | null

  /** 输入依据的不可变 SKU 版本 ID（逻辑外键 pim_sku_version.id） */
  @Column({ type: 'uuid', nullable: true })
  skuVersionId: string | null

  /** 使用的 AI 提供商配置（逻辑外键 growth_ai_provider.id） */
  @Column({ type: 'uuid', nullable: true })
  providerId: string | null

  /** 目标语种（非 DB ENUM） */
  @Column({ type: 'varchar', length: 16, default: 'en' })
  locale: string

  /** 草稿类型：1=产品详情，2=SEO Meta，3=社媒推广包 */
  @Column({ type: 'smallint', default: GROWTH_AI_DRAFT_TYPE.PRODUCT_DETAIL })
  draftType: number

  /** 来源类型：1=AI 生成，2=AI+人工修订，3=纯人工降级撰写 */
  @Column({ type: 'smallint', default: GROWTH_AI_SOURCE_TYPE.AI_GENERATED })
  sourceType: number

  /** 提示词上下文与关键词输入快照 */
  @Column({ type: 'jsonb', default: () => '\'{}\'::jsonb' })
  promptInputs: Record<string, unknown>

  /** 模型原始结构化输出（title/summary/body/seo/posts） */
  @Column({ type: 'jsonb', nullable: true })
  aiOutput: GrowthDraftContentPayload | null

  /** 人工审核与降级编辑后的最终内容 */
  @Column({ type: 'jsonb', nullable: true })
  finalContent: GrowthDraftContentPayload | null

  /** 状态：0=排队中，1=AI已生成，2=AI失败待人工，3=人工已编辑，4=已采纳应用 */
  @Column({ type: 'smallint', default: GROWTH_AI_DRAFT_STATUS.QUEUED })
  status: number

  /** 生成失败原因 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 已采纳目标记录（如 pim_site_product:<id> 或 cms_page_block:<id>） */
  @Column({ type: 'varchar', length: 80, nullable: true })
  appliedTarget: string | null

  /** 采纳应用时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  appliedAt: Date | null
}
