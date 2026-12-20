/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 首封关联的客户业务回复及人工复核状态
 */
import { Column, Entity, Index } from 'typeorm'

import type { Intent } from './reply-analysis'
import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('growth_prospect_reply')
@Index('ix_prospect_reply_letter', ['letterId', 'createTime'])
export class ProspectReply extends BaseEntity {
  @Column('uuid') letterId: string
  @Column('text') intent: Intent
  @Column('text') source: 'local' | 'model' | 'manual' | 'history'
  @Column('text', { nullable: true }) analysis: string | null
}
