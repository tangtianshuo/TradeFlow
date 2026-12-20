/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工卡域 DTO 集：分页检索、创建、更新、授权入参与出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

/** AI 员工列表出参 */
export interface WorkerVo {
  id: string
  name: string
  roleDesc: string
  avatar: string | null
  ownerUserId: string
  ownerName: string | null
  username: string
  modelProviderId: string | null
  monthlyBudget: number | null
  status: boolean
  enableCodeExec: boolean
  enableTaskOrchestration: boolean
  createTime: Date
  updateTime: Date
}

/** AI 员工详情出参（附授权清单） */
export interface WorkerDetailVo extends WorkerVo {
  grantedCodes: string[]
}

export class WorkerPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配员工名称或职责描述）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(60, { message: '关键词不能超过 60 个字符' })
  keyword?: string

  @ApiPropertyOptional({ description: '启用状态（true=启用，false=停用）' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'false' ? false : value === 'true' ? true : value)
  @IsBoolean({ message: '启用状态必须为布尔值' })
  status?: boolean
}

export class WorkerCreateDto {
  @ApiProperty({ description: '员工名称', example: '询盘分诊员' })
  @IsString({ message: '员工名称必须为字符串' })
  @IsNotEmpty({ message: '员工名称不能为空' })
  @MaxLength(60, { message: '员工名称不能超过 60 个字符' })
  name: string

  @ApiPropertyOptional({ description: '是否开启代码执行能力（开启后 run_script 工具可见，脚本仍须逐次审批）' })
  @IsOptional()
  @IsBoolean({ message: '代码执行开关必须为布尔值' })
  enableCodeExec?: boolean

  @ApiPropertyOptional({ description: '是否开启任务编排（长程任务分解为子任务树，全部终态后汇总收尾）' })
  @IsOptional()
  @IsBoolean({ message: '任务编排开关必须为布尔值' })
  enableTaskOrchestration?: boolean

  @ApiPropertyOptional({ description: '职责描述（注入 AI 的人设与边界）' })
  @IsOptional()
  @IsString({ message: '职责描述必须为字符串' })
  @MaxLength(300, { message: '职责描述不能超过 300 个字符' })
  roleDesc?: string

  @ApiPropertyOptional({ description: '头像存储键' })
  @IsOptional()
  @IsString({ message: '头像存储键必须为字符串' })
  @MaxLength(300, { message: '头像存储键不能超过 300 个字符' })
  avatar?: string | null

  @ApiProperty({ description: '主人用户 ID（权限上限来源）' })
  @IsUUID('all', { message: '主人用户 ID 格式不正确' })
  ownerUserId: string

  @ApiPropertyOptional({ description: '模型配置 ID（增长运营 AI 模型；空 = 默认启用模型）' })
  @IsOptional()
  @IsUUID('all', { message: '模型配置 ID 格式不正确' })
  modelProviderId?: string | null

  @ApiPropertyOptional({ description: '月度预算（元；空或 0 = 不限）', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '月度预算必须为数字' })
  @Min(0, { message: '月度预算不能为负数' })
  monthlyBudget?: number | null

  @ApiProperty({ description: '授予的权限点清单（必须为主人权限的子集）' })
  @IsArray({ message: '权限点清单必须为数组' })
  @ArrayMinSize(0, { message: '权限点清单不能为负' })
  @ArrayMaxSize(100, { message: '权限点清单不能超过 100 项' })
  @IsString({ each: true, message: '权限点必须为字符串' })
  permissionCodes: string[]
}

export class WorkerUpdateDto {
  @ApiProperty({ description: '员工名称' })
  @IsString({ message: '员工名称必须为字符串' })
  @IsNotEmpty({ message: '员工名称不能为空' })
  @MaxLength(60, { message: '员工名称不能超过 60 个字符' })
  name: string

  @ApiPropertyOptional({ description: '是否开启代码执行能力（开启后 run_script 工具可见，脚本仍须逐次审批）' })
  @IsOptional()
  @IsBoolean({ message: '代码执行开关必须为布尔值' })
  enableCodeExec?: boolean

  @ApiPropertyOptional({ description: '是否开启任务编排（长程任务分解为子任务树，全部终态后汇总收尾）' })
  @IsOptional()
  @IsBoolean({ message: '任务编排开关必须为布尔值' })
  enableTaskOrchestration?: boolean

  @ApiPropertyOptional({ description: '职责描述' })
  @IsOptional()
  @IsString({ message: '职责描述必须为字符串' })
  @MaxLength(300, { message: '职责描述不能超过 300 个字符' })
  roleDesc?: string

  @ApiPropertyOptional({ description: '头像存储键' })
  @IsOptional()
  @IsString({ message: '头像存储键必须为字符串' })
  @MaxLength(300, { message: '头像存储键不能超过 300 个字符' })
  avatar?: string | null

  @ApiPropertyOptional({ description: '模型配置 ID' })
  @IsOptional()
  @IsUUID('all', { message: '模型配置 ID 格式不正确' })
  modelProviderId?: string | null

  @ApiPropertyOptional({ description: '月度预算（元；空或 0 = 不限）', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '月度预算必须为数字' })
  @Min(0, { message: '月度预算不能为负数' })
  monthlyBudget?: number | null

  @ApiProperty({ description: '启用状态' })
  @IsBoolean({ message: '启用状态必须为布尔值' })
  status: boolean
}

export class WorkerGrantDto {
  @ApiProperty({ description: '授予的权限点清单（全量替换，必须为主人权限的子集）' })
  @IsArray({ message: '权限点清单必须为数组' })
  @ArrayMinSize(0, { message: '权限点清单不能为负' })
  @ArrayMaxSize(100, { message: '权限点清单不能超过 100 项' })
  @IsString({ each: true, message: '权限点必须为字符串' })
  permissionCodes: string[]
}
