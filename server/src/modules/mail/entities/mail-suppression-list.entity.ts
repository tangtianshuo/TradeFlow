/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 全局抑制名单实体（mail_suppression_list）：退订 / 硬退信 / 投诉 / 明确拒绝的邮箱集合
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('mail_suppression_list')
@Index('uk_mail_suppression_email', ['email'], { unique: true, where: 'deleted_at IS NULL' })
export class MailSuppressionListEntity extends BaseEntity {
  /** 抑制邮箱地址（存储规范化小写形态） */
  @Column({ type: 'varchar', length: 180 })
  email: string

  /** 原因类型：1=用户退订，2=硬退信，3=垃圾投诉，4=明确拒绝 */
  @Column({ type: 'smallint' })
  reasonType: number

  /** 来源明细（事件 ID、批次 ID、操作人等） */
  @Column({ type: 'varchar', length: 255, nullable: true })
  sourceDetail: string | null

  /** 抑制生效时刻 */
  @Column({ type: 'timestamptz' })
  suppressedAt: Date
}
