/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务域 DTO 集：分页检索、派单入参与详情（含事件流、审批单）出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { AI_TASK_STATUS, AI_TASK_TRIGGER } from '../../ai.constants'

/** 任务会话事件出参 */
export interface TaskEventVo {
  id: string
  seq: number
  eventType: number
  payload: Record<string, unknown>
  createTime: Date
}

/** 任务审批单出参 */
export interface TaskApprovalVo {
  id: string
  actionSnapshot: Record<string, unknown>
  screenshotRef: string | null
  status: number
  approverId: string | null
  decidedAt: Date | null
  comment: string | null
  createTime: Date
}

/** AI 任务列表出参 */
export interface TaskVo {
  id: string
  workerId: string
  workerName: string
  title: string
  goal: string
  status: number
  triggerType: number
  bizRef: string | null
  requireApproval: boolean
  orchestration: boolean
  parentTaskId: string | null
  planOrder: number | null
  resultSummary: string | null
  tokenInput: number
  tokenOutput: number
  stepCount: number
  finishedAt: Date | null
  lastError: string | null
  createTime: Date
  updateTime: Date
}

/** 编排子任务摘要（父任务详情附带） */
export interface TaskChildVo {
  id: string
  title: string
  planOrder: number
  status: number
  resultSummary: string | null
}

/** AI 任务详情出参（附事件流、审批单与编排子任务树） */
export interface TaskDetailVo extends TaskVo {
  events: TaskEventVo[]
  approvals: TaskApprovalVo[]
  children: TaskChildVo[]
}

export class TaskPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '承接员工 ID' })
  @IsOptional()
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId?: string

  @ApiPropertyOptional({ description: `任务状态（${AI_TASK_STATUS.DRAFT}=草稿，${AI_TASK_STATUS.PLANNING}=规划中，${AI_TASK_STATUS.RUNNING}=执行中，${AI_TASK_STATUS.AWAITING_APPROVAL}=待审批，${AI_TASK_STATUS.COMPLETED}=已完成，${AI_TASK_STATUS.FAILED}=已失败，${AI_TASK_STATUS.CANCELLED}=已取消）` })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '任务状态必须为整数' })
  @IsIn(Object.values(AI_TASK_STATUS), { message: '任务状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: `触发源（${AI_TASK_TRIGGER.MANUAL}=手动，${AI_TASK_TRIGGER.CRON}=定时，${AI_TASK_TRIGGER.EVENT}=事件）` })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '触发源必须为整数' })
  @IsIn(Object.values(AI_TASK_TRIGGER), { message: '触发源取值不合法' })
  triggerType?: number

  @ApiPropertyOptional({ description: '关键词（匹配标题或目标）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(100, { message: '关键词不能超过 100 个字符' })
  keyword?: string
}

export class TaskCreateDto {
  @ApiProperty({ description: '承接员工 ID' })
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId: string

  @ApiProperty({ description: '任务标题', example: '起草询盘回复' })
  @IsString({ message: '任务标题必须为字符串' })
  @IsNotEmpty({ message: '任务标题不能为空' })
  @MaxLength(200, { message: '任务标题不能超过 200 个字符' })
  title: string

  @ApiProperty({ description: '任务目标（AI 执行的主指令）' })
  @IsString({ message: '任务目标必须为字符串' })
  @IsNotEmpty({ message: '任务目标不能为空' })
  @MaxLength(5000, { message: '任务目标不能超过 5000 个字符' })
  goal: string

  @ApiPropertyOptional({ description: '产出是否需主人审批采纳（默认 false）' })
  @IsOptional()
  @IsBoolean({ message: '审批标记必须为布尔值' })
  requireApproval?: boolean

  @ApiPropertyOptional({ description: '来源业务标识（如 inquiry:<id>）' })
  @IsOptional()
  @IsString({ message: '来源业务标识必须为字符串' })
  @MaxLength(160, { message: '来源业务标识不能超过 160 个字符' })
  bizRef?: string | null
}
