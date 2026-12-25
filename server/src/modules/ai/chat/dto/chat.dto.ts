/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话域 DTO 集：会话创建/分页、消息分页与发送入参、出参契约
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

/** 会话成员出参 */
export interface ConversationMemberVo {
  memberType: number
  memberId: string
  /** worker 成员的展示名（user 成员为空） */
  memberName: string | null
}

/** 会话出参 */
export interface ConversationVo {
  id: string
  type: number
  title: string
  ownerUserId: string
  lastMessageAt: number | null
  createTime: number
  workerId: string | null
  workerName: string | null
  workerRoleDesc: string | null
  workerStatus: boolean | null
}

/** 会话消息出参 */
export interface ChatMessageVo {
  id: string
  seq: number
  senderType: number
  senderId: string | null
  contentType: number
  content: Record<string, unknown>
  taskRef: string | null
  createTime: number
}

export class ConversationCreateDto {
  @ApiProperty({ description: '单聊对象员工 ID' })
  @IsUUID('all', { message: '员工 ID 格式不正确' })
  workerId: string
}

export class ConversationGroupCreateDto {
  @ApiProperty({ description: '群聊标题（可空，默认按人数生成）' })
  @IsOptional()
  @IsString({ message: '群聊标题必须为字符串' })
  @MaxLength(120, { message: '群聊标题不能超过 120 个字符' })
  title?: string

  @ApiProperty({ description: '群聊成员员工 ID 清单（至少 2 名）' })
  @IsArray({ message: '成员清单必须为数组' })
  @ArrayMinSize(2, { message: '群聊至少需要两名 AI 员工成员' })
  @IsUUID('all', { each: true, message: '员工 ID 格式不正确' })
  workerIds: string[]
}

export class ConversationPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（匹配会话标题）' })
  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  @MaxLength(60)
  keyword?: string
}

export class MessagePageDto extends PageParamDto {}

export class MessageSendDto {
  @ApiPropertyOptional({ description: '客户端消息编号，重试沿用' })
  @IsOptional()
  @Matches(/^[a-f0-9]{32}$/)
  clientMessageId?: string

  @ApiProperty({ description: '消息文本', minLength: 1, maxLength: 4000 })
  @IsString({ message: '消息内容必须为字符串' })
  @IsNotEmpty({ message: '消息内容不能为空' })
  @MinLength(1, { message: '消息内容不能为空' })
  @MaxLength(4000, { message: '消息长度不能超过 4000 个字符' })
  content: string

  @ApiPropertyOptional({ description: '随消息附带的已解析附件 ID 列表（最多 5 个）' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUUID('all', { each: true })
  attachmentIds?: string[]
}

export class ConversationDispatchTaskDto {
  @ApiPropertyOptional({ description: '任务标题（不传则自动截取目标首行）' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string

  @ApiProperty({ description: '任务目标说明', minLength: 1, maxLength: 4000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  goal: string

  @ApiPropertyOptional({ description: '关联的已解析附件 ID 列表（解析正文自动注入任务上下文）' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUUID('all', { each: true })
  attachmentIds?: string[]

  @ApiPropertyOptional({ description: '完成后是否需人工审批（默认 false）' })
  @IsOptional()
  @IsBoolean()
  requireApproval?: boolean
}
