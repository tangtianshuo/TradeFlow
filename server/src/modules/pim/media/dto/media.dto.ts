/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 图片转存与重试队列域 DTO 集：分页查询、单条/批量重试入参与任务出参契约
 */
import { ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsUUID } from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

/** 图片转存任务出参 */
export interface MediaTaskVo {
  id: string
  batchId: string | null
  skuId: string
  sourceUrl: string
  targetStorageKey: string | null
  status: number
  retryCount: number
  lastError: string | null
  outboxTaskId: string | null
  createTime: Date
  updateTime: Date
}

/** 批量重试出参 */
export interface MediaBatchRetryResultVo {
  retriedCount: number
}

export class MediaTaskPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '状态（0=待处理，1=处理中，2=成功，3=失败）' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '任务状态必须为整数' })
  @IsIn([0, 1, 2, 3], { message: '任务状态只能为 0、1、2 或 3' })
  status?: number

  @ApiPropertyOptional({ description: '来源导入批次 ID' })
  @IsOptional()
  @IsUUID('all', { message: '导入批次 ID 格式不正确' })
  batchId?: string

  @ApiPropertyOptional({ description: '目标 SKU ID' })
  @IsOptional()
  @IsUUID('all', { message: 'SKU ID 格式不正确' })
  skuId?: string
}

export class MediaTaskBatchRetryDto {
  @ApiPropertyOptional({ description: '要重试的图片任务 ID 列表' })
  @IsOptional()
  @IsArray({ message: '任务 ID 列表必须为数组' })
  @ArrayMinSize(1, { message: '至少选择一个图片任务' })
  @IsUUID('all', { each: true, message: '图片任务 ID 格式不正确' })
  ids?: string[]

  @ApiPropertyOptional({ description: '按导入批次批量重试失败任务' })
  @IsOptional()
  @IsUUID('all', { message: '导入批次 ID 格式不正确' })
  batchId?: string
}
