/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点域名与证书状态实体（cms_site_domain）：全局域名唯一、单主域部分唯一及 DNS/TLS 状态观测
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { CMS_DNS_STATUS, CMS_TLS_STATUS } from '../cms.constants'

@Entity('cms_site_domain')
@Index('uk_cms_site_domain_host', ['host'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uk_cms_site_primary_domain', ['siteId'], {
  unique: true,
  where: 'is_primary = true AND deleted_at IS NULL',
})
export class CmsSiteDomainEntity extends BaseEntity {
  /** 所属站点（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 归一化小写域名（如 www.brand.com） */
  @Column({ type: 'varchar', length: 255 })
  host: string

  /** 是否为主域（每站至多 1 个） */
  @Column({ type: 'boolean', default: false })
  isPrimary: boolean

  /** DNS 验证状态：0=待验证，1=已验证，2=解析异常 */
  @Column({ type: 'smallint', default: CMS_DNS_STATUS.PENDING })
  dnsStatus: number

  /** TLS 证书状态：0=未签发，1=有效，2=即将到期，3=异常 */
  @Column({ type: 'smallint', default: CMS_TLS_STATUS.UNISSUED })
  tlsStatus: number

  /** TLS 证书到期时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  tlsExpiresAt: Date | null

  /** 最近探测时刻 */
  @Column({ type: 'timestamptz', nullable: true })
  lastCheckedAt: Date | null

  /** 最近探测诊断信息 */
  @Column({ type: 'text', nullable: true })
  lastCheckError: string | null
}
