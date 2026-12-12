/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 站点授权连接实体（growth_gsc_connection）：每站单连接、加密 OAuth/SA 凭据与同步健康状态
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { GROWTH_GSC_AUTH_TYPE, GROWTH_GSC_SYNC_STATUS } from '../growth.constants'

@Entity('growth_gsc_connection')
@Index('uk_growth_gsc_conn_site', ['siteId'], { unique: true, where: 'deleted_at IS NULL' })
export class GrowthGscConnectionEntity extends BaseEntity {
  /** 绑定站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** GSC Property（如 sc-domain:brand.com） */
  @Column({ type: 'varchar', length: 255 })
  propertyUri: string

  /** 授权类型：1=OAuth Refresh Token，2=Service Account JSON */
  @Column({ type: 'smallint', default: GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN })
  authType: number

  /** AES-256-GCM 加密凭据 */
  @Column({ type: 'text' })
  credentialsEncrypted: string

  /** 同步状态：0=待同步，1=正常，2=授权/同步异常 */
  @Column({ type: 'smallint', default: GROWTH_GSC_SYNC_STATUS.PENDING })
  syncStatus: number

  /** 最近成功同步时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null

  /** 已同步到的最新指标日期 */
  @Column({ type: 'date', nullable: true })
  lastSyncDate: string | null

  /** 最近失败诊断 */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 是否启用定期同步 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
