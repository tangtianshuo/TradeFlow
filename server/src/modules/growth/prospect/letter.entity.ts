/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 获客开发信的加密草稿、联系人绑定与邮件关联
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('growth_prospect_letter')
@Index('uk_letter_editor', ['operatorId', 'prospectId', 'candidateId'], { unique: true })
@Index('ix_letter_contact', ['siteId', 'contactId'])
export class ProspectLetter extends BaseEntity {
  @Column('uuid') operatorId: string
  @Column('uuid') siteId: string
  @Column('uuid') prospectId: string
  @Column('uuid') candidateId: string
  @Column('uuid') accountId: string
  @Column('uuid') contactId: string
  @Column('integer', { default: 0 }) secondRevision: number
  @Column('text', { nullable: true, select: false }) secondEncrypted: string | null
  @Column('uuid', { nullable: true }) secondAnchorId: string | null
  @Column('uuid', { nullable: true }) secondMessageId: string | null
  @Column('integer', { default: 3 }) secondDays: number
  @Column('varchar', { length: 36, nullable: true }) quoteGroupNo: string | null
  @Column('text', { nullable: true, select: false }) pricingEncrypted: string | null
  @Column('integer') revision: number
  @Column('text') encrypted: string
  @Column('integer', { default: 3 }) followDays: number
  @Column('uuid', { nullable: true }) messageId: string | null
}
