/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 用户站点范围实体：映射用户被授权访问的独立站 ID 集合（逻辑外键指向 cms_sites，不反向 import cms 实体）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('system_user_site_scope')
@Index('uk_system_user_site_scope_user_site', ['userId', 'siteId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('idx_system_user_site_scope_site_id', ['siteId'])
export class UserSiteScopeEntity extends BaseEntity {
  /** 用户 ID（逻辑外键 -> system_users.id） */
  @Column({ type: 'uuid' })
  userId: string

  /** 站点 ID（逻辑外键 -> cms_sites.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 是否作为用户默认工作站点 */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean

  /** 授权原因或交接备注 */
  @Column({ type: 'varchar', length: 255, nullable: true })
  remark: string | null
}
