/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 业务邮件线程实体（mail_thread）：站点与 CRM 实体（客户/联系人/商机/负责人）关联的业务邮件会话
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_thread')
@Index('idx_mail_thread_site_time', ['siteId', 'lastMessageAt'])
@Index('idx_mail_thread_owner', ['ownerId'])
export class MailThreadEntity extends BaseEntity {
  /** 归属站点 ID（入站未命中路由时暂为空，人工归站后回填） */
  @Column({ type: 'uuid', nullable: true })
  siteId: string | null

  /** 关联客户公司 ID（逻辑外键 crm_account.id） */
  @Column({ type: 'uuid', nullable: true })
  accountId: string | null

  /** 关联联系人 ID（逻辑外键 crm_contact.id） */
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null

  /** 关联商机 ID（逻辑外键 crm_opportunity.id） */
  @Column({ type: 'uuid', nullable: true })
  opportunityId: string | null

  /** 当前负责人用户 ID */
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null

  /** 线程主题（取首封邮件主题） */
  @Column({ type: 'varchar', length: 500 })
  subject: string

  /** 最近一封邮件发生时刻（列表排序键） */
  @Column({ type: 'timestamptz' })
  lastMessageAt: Date

  /** 线程内消息总数 */
  @Column({ type: 'int', default: 0 })
  messageCount: number
}
