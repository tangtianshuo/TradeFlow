/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 审批域 DTO 集：审批单分页检索与决议入参、出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { AI_APPROVAL_STATUS } from '../../ai.constants'

/** AI 审批单出参 */
export interface ApprovalVo {
  id: string
  taskId: string
  taskTitle: string
  workerId: string
  workerName: string
  actionSnapshot: Record<string, unknown>
  screenshotRef: string | null
  status: number
  approverId: string | null
  decidedAt: Date | null
  comment: string | null
  createTime: Date
}

export class ApprovalPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: `审批状态（${AI_APPROVAL_STATUS.PENDING}=待审，${AI_APPROVAL_STATUS.APPROVED}=已批准，${AI_APPROVAL_STATUS.REJECTED}=已拒绝；默认查待审）` })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '审批状态必须为整数' })
  @IsIn(Object.values(AI_APPROVAL_STATUS), { message: '审批状态取值不合法' })
  status?: number

  @ApiPropertyOptional({ description: '归属员工 ID' })
  @IsOptional()
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId?: string
}

export class ApprovalHandleDto {
  @ApiProperty({ description: '决议动作（approve=批准，reject=拒绝）' })
  @IsIn(['approve', 'reject'], { message: '决议动作只能为 approve 或 reject' })
  action: 'approve' | 'reject'

  @ApiPropertyOptional({ description: '审批意见' })
  @IsOptional()
  @IsString({ message: '审批意见必须为字符串' })
  @MaxLength(300, { message: '审批意见不能超过 300 个字符' })
  comment?: string
}
