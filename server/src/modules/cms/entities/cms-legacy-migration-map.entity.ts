/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 历史系统迁移映射实体（cms_legacy_migration_map）：记录 Payload 旧 ID 与 TradeFlow UUID 映射，保障幂等重跑与审计
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { CmsLegacyEntityType } from '../cms.constants'

@Entity('cms_legacy_migration_map')
@Index('idx_cms_legacy_map_lookup', ['legacyInstance', 'entityType', 'legacyId', 'siteId'])
@Index('idx_cms_legacy_map_target', ['entityType', 'targetId'])
export class CmsLegacyMigrationMapEntity extends BaseEntity {
  /** 来源实例标识（如 sentra-payload-prod） */
  @Column({ type: 'varchar', length: 64 })
  legacyInstance: string

  /** 实体类型：site / category / product / sku / site_product / media / inquiry / external_link */
  @Column({ type: 'varchar', length: 32 })
  entityType: CmsLegacyEntityType

  /** 旧系统原始 ID（数字或字符串） */
  @Column({ type: 'varchar', length: 120 })
  legacyId: string

  /** 所属站点 ID（站点级实体及询盘必填，全局产品/SKU 可为空） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** TradeFlow 目标实体 UUID */
  @Column({ type: 'uuid' })
  targetId: string

  /** 来源记录版本或更新时间标记 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  sourceVersion: string | null

  /** 来源载荷 SHA-256 摘要（用于幂等跳过与变更检测） */
  @Column({ type: 'varchar', length: 64 })
  sourceHash: string

  /** 导入批次号 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  importBatchId: string | null
}
