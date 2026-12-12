/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: Outbox 异常队列运维 DTO 集：状态汇总、任务分页/详情出参及重放/取消/批量取消入参
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { OutboxTaskStatus } from '../../../../worker/entities/outbox-task.entity'

function toOptionalBoolean({ value }: { value: unknown }): unknown {
  if (value === true || value === 'true')
    return true
  if (value === false || value === 'false')
    return false
  return value
}

function toOptionalStatusArray({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '')
    return undefined
  if (Array.isArray(value))
    return value.map(item => Number(item))
  if (typeof value === 'string')
    return value.split(',').map(item => Number(item.trim()))
  return [Number(value)]
}

export interface OutboxStatusCountsVo {
  pending: number
  processing: number
  unknown: number
  dead: number
  succeeded24h: number
  cancelled24h: number
}

export interface OutboxStatusVo {
  pauseOutbound: boolean
  counts: OutboxStatusCountsVo
  oldestPendingAt: number | null
  oldestExceptionAt: number | null
}

export interface OutboxTaskVo {
  id: string
  taskType: string
  idempotencyKey: string
  connectionKey: string | null
  isOutbound: boolean
  payload: Record<string, unknown>
  status: OutboxTaskStatus
  attempts: number
  maxAttempts: number
  nextRunAt: Date
  leaseOwner: string | null
  leaseUntil: Date | null
  lastError: string | null
  result: Record<string, unknown> | null
  resolvedAt: Date | null
  createTime: Date
  updateTime: Date
}

export type OutboxTaskDetailVo = OutboxTaskVo

export interface OutboxBatchCancelResultVo {
  cancelledCount: number
}

export class OutboxTaskPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '单个任务状态筛选（0..6）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '任务状态必须为整数' })
  @Min(0, { message: '任务状态不能小于 0' })
  @Max(6, { message: '任务状态不能大于 6' })
  status?: number

  @ApiPropertyOptional({ description: '多状态筛选（如 4,5）', type: [Number] })
  @IsOptional()
  @Transform(toOptionalStatusArray)
  @IsArray({ message: 'statuses 必须为数组' })
  @IsInt({ each: true, message: '状态值必须为整数' })
  @Min(0, { each: true, message: '状态值不能小于 0' })
  @Max(6, { each: true, message: '状态值不能大于 6' })
  statuses?: number[]

  @ApiPropertyOptional({ description: '任务类型标识' })
  @IsOptional()
  @IsString({ message: '任务类型必须为字符串' })
  @MaxLength(80, { message: '任务类型长度不能超过 80' })
  taskType?: string

  @ApiPropertyOptional({ description: '连接级隔离键' })
  @IsOptional()
  @IsString({ message: '连接键必须为字符串' })
  @MaxLength(120, { message: '连接键长度不能超过 120' })
  connectionKey?: string

  @ApiPropertyOptional({ description: '是否对外投递任务' })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean({ message: 'isOutbound 必须为布尔值' })
  isOutbound?: boolean

  @ApiPropertyOptional({ description: '幂等键精确筛选' })
  @IsOptional()
  @IsString({ message: '幂等键必须为字符串' })
  @MaxLength(160, { message: '幂等键长度不能超过 160' })
  idempotencyKey?: string
}

export class OutboxCancelDto {
  @ApiProperty({ description: '取消原因' })
  @IsString({ message: '取消原因必须为字符串' })
  @IsNotEmpty({ message: '取消任务必须填写原因' })
  @MaxLength(500, { message: '取消原因长度不能超过 500' })
  reason: string
}

export class OutboxBatchCancelDto {
  @ApiProperty({ description: '批量取消原因' })
  @IsString({ message: '取消原因必须为字符串' })
  @IsNotEmpty({ message: '取消任务必须填写原因' })
  @MaxLength(500, { message: '取消原因长度不能超过 500' })
  reason: string

  @ApiPropertyOptional({ description: '指定取消的任务 ID 列表', type: [String] })
  @IsOptional()
  @IsArray({ message: 'ids 必须为数组' })
  @ArrayMaxSize(500, { message: '单次最多批量取消 500 条任务' })
  @IsUUID(undefined, { each: true, message: '任务 ID 必须为合法 UUID' })
  ids?: string[]

  @ApiPropertyOptional({ description: '按状态筛选（仅支持 0=PENDING, 4=UNKNOWN, 5=DEAD）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '任务状态必须为整数' })
  @IsIn([OutboxTaskStatus.PENDING, OutboxTaskStatus.UNKNOWN, OutboxTaskStatus.DEAD], {
    message: '仅允许取消 PENDING(0)、UNKNOWN(4) 或 DEAD(5) 状态的任务',
  })
  status?: number

  @ApiPropertyOptional({ description: '按任务类型筛选' })
  @IsOptional()
  @IsString({ message: '任务类型必须为字符串' })
  @MaxLength(80, { message: '任务类型长度不能超过 80' })
  taskType?: string

  @ApiPropertyOptional({ description: '按连接隔离键筛选' })
  @IsOptional()
  @IsString({ message: '连接键必须为字符串' })
  @MaxLength(120, { message: '连接键长度不能超过 120' })
  connectionKey?: string

  @ApiPropertyOptional({ description: '按是否对外投递筛选' })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean({ message: 'isOutbound 必须为布尔值' })
  isOutbound?: boolean

  @ApiPropertyOptional({ description: '按创建时间上限筛选（含该时刻）' })
  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'createdBefore 必须为合法时间' })
  createdBefore?: Date
}
