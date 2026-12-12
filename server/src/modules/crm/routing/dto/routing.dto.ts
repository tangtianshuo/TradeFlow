/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分单规则、工作日历、SLA 策略与离职交接 DTO 与出参 VO 定义
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

import type { WorkShiftWindow } from '../../crm.constants'

export class RoutingRuleItemDto {
  @ApiPropertyOptional({ description: '规则 ID（更新既有规则时传入）' })
  @IsOptional()
  @IsUUID('4', { message: '规则 ID 必须为合法 UUID' })
  id?: string

  @ApiProperty({ description: '规则名称' })
  @IsString({ message: '规则名称不能为空' })
  @MaxLength(100, { message: '规则名称长度不能超过 100 个字符' })
  name: string

  @ApiProperty({ description: '优先级（升序，越小越优先）' })
  @Type(() => Number)
  @IsInt({ message: '优先级必须为整数' })
  @Min(1, { message: '优先级最小为 1' })
  priority: number

  @ApiPropertyOptional({ description: '适用站点 ID 列表（空为全站）' })
  @IsOptional()
  @IsArray({ message: 'siteIds 必须为数组' })
  @IsUUID('4', { each: true, message: 'siteIds 必须为合法 UUID' })
  siteIds?: string[]

  @ApiPropertyOptional({ description: '适用语种列表' })
  @IsOptional()
  @IsArray({ message: 'locales 必须为数组' })
  @IsString({ each: true, message: '语种必须为字符串' })
  locales?: string[]

  @ApiPropertyOptional({ description: '适用国家 ISO 码列表' })
  @IsOptional()
  @IsArray({ message: 'countries 必须为数组' })
  @IsString({ each: true, message: '国家编码必须为字符串' })
  countries?: string[]

  @ApiProperty({ description: '分单模式：1=指定，2=轮转，3=公海' })
  @Type(() => Number)
  @IsIn([1, 2, 3], { message: '分单模式仅支持 1(指定)、2(轮转)、3(公海)' })
  routingMode: number

  @ApiPropertyOptional({ description: '目标销售人员 ID 列表' })
  @IsOptional()
  @IsArray({ message: 'targetUserIds 必须为数组' })
  @IsUUID('4', { each: true, message: '目标用户 ID 必须为合法 UUID' })
  targetUserIds?: string[]

  @ApiPropertyOptional({ description: '是否启用', default: true })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export class RoutingRuleBatchUpsertDto {
  @ApiProperty({ description: '分单规则列表', type: [RoutingRuleItemDto] })
  @IsArray({ message: 'rules 必须为数组' })
  @ValidateNested({ each: true })
  @Type(() => RoutingRuleItemDto)
  rules: RoutingRuleItemDto[]
}

export interface RoutingRuleVo {
  id: string
  name: string
  priority: number
  siteIds: string[]
  locales: string[]
  countries: string[]
  routingMode: number
  targetUserIds: string[]
  isEnabled: boolean
  createTime: Date
  updateTime: Date
}

export class WorkShiftDto implements WorkShiftWindow {
  @ApiProperty({ description: '开始时刻 HH:mm', example: '09:00' })
  @IsString({ message: '开始时刻不能为空' })
  @Matches(/^\d{1,2}:\d{2}$/, { message: '开始时刻格式须为 HH:mm' })
  start: string

  @ApiProperty({ description: '结束时刻 HH:mm', example: '18:00' })
  @IsString({ message: '结束时刻不能为空' })
  @Matches(/^\d{1,2}:\d{2}$/, { message: '结束时刻格式须为 HH:mm' })
  end: string
}

export class SlaPolicyUpsertDto {
  @ApiProperty({ description: '营业时区（IANA）', example: 'Asia/Shanghai' })
  @IsString({ message: '时区不能为空' })
  @MaxLength(64, { message: '时区长度不能超过 64' })
  timezone: string

  @ApiProperty({ description: '每周工作日（ISO 1=周一..7=周日）', example: [1, 2, 3, 4, 5] })
  @IsArray({ message: 'workDays 必须为数组' })
  @ArrayMinSize(1, { message: '至少配置 1 个工作日' })
  @Type(() => Number)
  @IsInt({ each: true, message: '工作日必须为整数' })
  @Min(1, { each: true, message: '工作日范围为 1-7' })
  @Max(7, { each: true, message: '工作日范围为 1-7' })
  workDays: number[]

  @ApiProperty({ description: '每日工作时段列表', type: [WorkShiftDto] })
  @IsArray({ message: 'workShifts 必须为数组' })
  @ArrayMinSize(1, { message: '至少配置 1 个工作时段' })
  @ValidateNested({ each: true })
  @Type(() => WorkShiftDto)
  workShifts: WorkShiftDto[]

  @ApiPropertyOptional({ description: '节假日列表 YYYY-MM-DD' })
  @IsOptional()
  @IsArray({ message: 'holidays 必须为数组' })
  @IsString({ each: true, message: '节假日必须为字符串' })
  holidays?: string[]

  @ApiProperty({ description: '接单 SLA 时长（工作分钟）', default: 60 })
  @Type(() => Number)
  @IsInt({ message: '接单 SLA 时长必须为整数' })
  @Min(1, { message: '接单 SLA 时长至少 1 分钟' })
  acceptTimeoutMinutes: number

  @ApiProperty({ description: '首复 SLA 时长（工作分钟）', default: 240 })
  @Type(() => Number)
  @IsInt({ message: '首复 SLA 时长必须为整数' })
  @Min(1, { message: '首复 SLA 时长至少 1 分钟' })
  firstReplyTimeoutMinutes: number

  @ApiPropertyOptional({ description: '临期提前预警分钟数', default: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '预警分钟数必须为整数' })
  @Min(1, { message: '预警分钟数至少为 1' })
  warnBeforeMinutes?: number

  @ApiPropertyOptional({ description: '接单超时是否自动改派或释入公海', default: false })
  @IsOptional()
  @IsBoolean({ message: 'autoReassignOnAcceptTimeout 必须为布尔值' })
  autoReassignOnAcceptTimeout?: boolean

  @ApiPropertyOptional({ description: '超时升级通知主管 ID' })
  @IsOptional()
  @IsUUID('4', { message: '升级主管 ID 必须为合法 UUID' })
  escalateUserId?: string | null

  @ApiPropertyOptional({ description: '是否启用', default: true })
  @IsOptional()
  @IsBoolean({ message: 'isEnabled 必须为布尔值' })
  isEnabled?: boolean
}

export interface SiteSlaPolicyVo {
  siteId: string
  timezone: string
  workDays: number[]
  workShifts: WorkShiftWindow[]
  holidays: string[]
  acceptTimeoutMinutes: number
  firstReplyTimeoutMinutes: number
  warnBeforeMinutes: number
  autoReassignOnAcceptTimeout: boolean
  escalateUserId: string | null
  isEnabled: boolean
}

export class ExecuteHandoverDto {
  @ApiProperty({ description: '离职/移交用户 ID' })
  @IsUUID('4', { message: '移交用户 ID 必须为合法 UUID' })
  fromUserId: string

  @ApiProperty({ description: '接手用户 ID' })
  @IsUUID('4', { message: '接手用户 ID 必须为合法 UUID' })
  toUserId: string

  @ApiPropertyOptional({ description: '交接原因说明' })
  @IsOptional()
  @IsString({ message: '交接原因必须为字符串' })
  @MaxLength(500, { message: '交接原因长度不能超过 500 个字符' })
  handoverReason?: string

  @ApiPropertyOptional({ description: '可选按站点范围交接' })
  @IsOptional()
  @IsArray({ message: 'siteIds 必须为数组' })
  @IsUUID('4', { each: true, message: 'siteIds 必须为合法 UUID' })
  siteIds?: string[]

  @ApiPropertyOptional({ description: '可选按指定客户 ID 交接' })
  @IsOptional()
  @IsArray({ message: 'accountIds 必须为数组' })
  @IsUUID('4', { each: true, message: 'accountIds 必须为合法 UUID' })
  accountIds?: string[]
}

export interface HandoverItemVo {
  id: string
  objectType: string
  objectId: string
  status: number
  detail: string | null
}

export interface HandoverBatchVo {
  id: string
  batchNo: string
  fromUserId: string
  toUserId: string
  operatorId: string
  status: number
  summaryCounts: Record<string, number>
  handoverReason: string | null
  executedAt: Date
  items?: HandoverItemVo[]
}
