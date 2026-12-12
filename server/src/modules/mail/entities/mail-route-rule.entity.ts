/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点收件路由规则实体（mail_route_rule）：物理邮箱与可信收件地址（别名）到站点的绑定关系
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { MAIL_ROUTE_TYPE } from '../mail.constants'

@Entity('mail_route_rule')
@Index('uk_mail_route_address', ['recipientAddress'], { unique: true, where: 'deleted_at IS NULL' })
@Index('idx_mail_route_mailbox', ['mailboxId'])
@Index('idx_mail_route_site', ['siteId'])
export class MailRouteRuleEntity extends BaseEntity {
  /** 所属物理邮箱 ID */
  @Column({ type: 'uuid' })
  mailboxId: string

  /** 归属站点 ID（逻辑外键 cms_site.id） */
  @Column({ type: 'uuid' })
  siteId: string

  /** 可信收件地址或别名（存储规范化小写形态，全局唯一） */
  @Column({ type: 'varchar', length: 160 })
  recipientAddress: string

  /** 路由类型：1=独立主箱，2=共箱别名 */
  @Column({ type: 'smallint', default: MAIL_ROUTE_TYPE.DEDICATED })
  routeType: number

  /** 归站后默认负责人用户 ID（可选，供 CRM 受理分单参考） */
  @Column({ type: 'uuid', nullable: true })
  defaultOwnerId: string | null

  /** 启用开关 */
  @Column({ type: 'boolean', default: true })
  isEnabled: boolean
}
