/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点工作日历实体（crm_work_calendar）：按站配置时区、工作日、每日时段与节假日排除表
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import type { WorkShiftWindow } from '../crm.constants'

@Entity('crm_work_calendar')
@Index('uk_crm_work_calendar_site', ['siteId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
export class CrmWorkCalendarEntity extends BaseEntity {
  /** 站点 ID */
  @Column({ type: 'uuid' })
  siteId: string

  /** IANA 时区名称（如 Asia/Shanghai、America/New_York、UTC） */
  @Column({ type: 'varchar', length: 64, default: 'UTC' })
  timezone: string

  /** 每周工作日（ISO 星期：1=周一 .. 7=周日） */
  @Column({ type: 'jsonb', default: () => '\'[1,2,3,4,5]\'::jsonb' })
  workDays: number[]

  /** 每日营业时段数组（如 [{ start: '09:00', end: '18:00' }]） */
  @Column({ type: 'jsonb', default: () => '\'[{"start":"09:00","end":"18:00"}]\'::jsonb' })
  workShifts: WorkShiftWindow[]

  /** 节假日日期排除列表（YYYY-MM-DD） */
  @Column({ type: 'jsonb', default: () => '\'[]\'::jsonb' })
  holidays: string[]
}
