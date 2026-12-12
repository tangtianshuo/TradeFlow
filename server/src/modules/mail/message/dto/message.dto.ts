/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 业务邮件域 DTO 与 VO：线程分页、详情、CRM 品牌发信、UNKNOWN 核查与待归站队列裁决
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'

export class MailThreadPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '关键词（主题或收发件地址）' })
  @IsOptional()
  @IsString({ message: 'keyword 必须为字符串' })
  keyword?: string

  @ApiPropertyOptional({ description: '站点 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '投递状态：0已入站 1排队 2已接受 3退信 4失败 5UNKNOWN 6已取消' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'deliveryStatus 必须为整数' })
  deliveryStatus?: number

  @ApiPropertyOptional({ description: '商机 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'opportunityId 必须为合法 UUID' })
  opportunityId?: string
}

export interface MailAttachmentVo {
  id: string
  messageId: string
  siteId: string | null
  fileName: string
  storageKey: string
  mimeType: string | null
  fileSize: number | null
  scanStatus: number
}

export interface MailMessageVo {
  id: string
  threadId: string
  mailboxId: string
  siteId: string | null
  rfcMessageId: string | null
  inReplyTo: string | null
  direction: number
  messageKind: number
  fromAddress: string
  toAddresses: string[]
  ccAddresses: string[]
  subject: string
  bodyText: string | null
  bodyHtmlSanitized: string | null
  routingEvidence: Record<string, unknown>
  deliveryStatus: number
  sentOrReceivedAt: number
  attachments?: MailAttachmentVo[]
}

export interface MailThreadVo {
  id: string
  siteId: string | null
  siteName?: string | null
  accountId: string | null
  companyName?: string | null
  contactId: string | null
  contactName?: string | null
  opportunityId: string | null
  oppNo?: string | null
  ownerId: string | null
  ownerName?: string | null
  subject: string
  lastMessageAt: number
  messageCount: number
  latestDeliveryStatus?: number
  hasUnknownDelivery?: boolean
  createTime: number
}

export interface MailThreadDetailVo extends MailThreadVo {
  messages: MailMessageVo[]
}

export class MailSendMessageDto {
  @ApiPropertyOptional({ description: '既有线程 ID（缺省时按 inReplyTo 归并或新建线程）' })
  @IsOptional()
  @IsUUID('4', { message: 'threadId 必须为合法 UUID' })
  threadId?: string

  @ApiProperty({ description: '归属站点 ID' })
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId: string

  @ApiProperty({ description: '品牌发信身份 ID' })
  @IsUUID('4', { message: 'senderIdentityId 必须为合法 UUID' })
  senderIdentityId: string

  @ApiPropertyOptional({ description: '关联商机 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'opportunityId 必须为合法 UUID' })
  opportunityId?: string

  @ApiProperty({ description: '收件人地址数组', type: [String] })
  @IsArray({ message: 'toAddresses 必须为数组' })
  @ArrayNotEmpty({ message: '收件人地址不能为空' })
  @ArrayMaxSize(50, { message: '收件人数量不能超过 50' })
  @IsEmail({}, { message: '收件人地址格式不正确', each: true })
  toAddresses: string[]

  @ApiPropertyOptional({ description: '抄送地址数组', type: [String] })
  @IsOptional()
  @IsArray({ message: 'ccAddresses 必须为数组' })
  @ArrayMaxSize(50, { message: '抄送数量不能超过 50' })
  @IsEmail({}, { message: '抄送地址格式不正确', each: true })
  ccAddresses?: string[]

  @ApiProperty({ description: '邮件主题' })
  @IsString({ message: 'subject 必须为字符串' })
  @MinLength(1, { message: '邮件主题不能为空' })
  @MaxLength(500, { message: '邮件主题长度不能超过 500' })
  subject: string

  @ApiProperty({ description: 'HTML 正文' })
  @IsString({ message: 'bodyHtml 必须为字符串' })
  @MinLength(1, { message: '邮件正文不能为空' })
  bodyHtml: string

  @ApiPropertyOptional({ description: '回复指向的 Message-ID（线程归并依据）' })
  @IsOptional()
  @IsString({ message: 'inReplyTo 必须为字符串' })
  @MaxLength(255, { message: 'inReplyTo 长度不能超过 255' })
  inReplyTo?: string
}

export class MailResolveUnknownDto {
  @ApiProperty({ description: '核查结论：MARK_SENT=确认已发，REPLAY=核查未发后重放' })
  @IsIn(['MARK_SENT', 'REPLAY'], { message: 'resolution 仅支持 MARK_SENT 或 REPLAY' })
  resolution: 'MARK_SENT' | 'REPLAY'

  @ApiProperty({ description: '核查说明（必填留痕）' })
  @IsString({ message: 'note 必须为字符串' })
  @MinLength(2, { message: '核查说明至少 2 个字符' })
  @MaxLength(500, { message: '核查说明长度不能超过 500' })
  note: string
}

export class MailUnassignedPageDto extends PageParamDto {
  @ApiPropertyOptional({ description: '状态：0待认领 1已归站 2已忽略' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'status 必须为整数' })
  status?: number

  @ApiPropertyOptional({ description: '物理邮箱 ID 过滤' })
  @IsOptional()
  @IsUUID('4', { message: 'mailboxId 必须为合法 UUID' })
  mailboxId?: string
}

export interface MailUnassignedVo {
  id: string
  messageId: string
  mailboxId: string
  mailboxEmail?: string
  queueType?: number
  fromAddress?: string
  toAddresses?: string[]
  subject?: string
  reason: string
  candidateSiteIds: string[]
  status: number
  resolvedSiteId: string | null
  resolvedBy: string | null
  resolvedAt: number | null
  receivedAt?: number | null
  createTime: number
}

export class MailUnassignedResolveDto {
  @ApiProperty({ description: '处理动作：ASSIGN_SITE=归站转CRM，ARCHIVE_SENT=确认业务归档，IGNORE=忽略' })
  @IsIn(['ASSIGN_SITE', 'ARCHIVE_SENT', 'IGNORE'], {
    message: 'action 仅支持 ASSIGN_SITE / ARCHIVE_SENT / IGNORE',
  })
  action: 'ASSIGN_SITE' | 'ARCHIVE_SENT' | 'IGNORE'

  @ApiPropertyOptional({ description: '归站目标站点 ID（ASSIGN_SITE 必填）' })
  @IsOptional()
  @IsUUID('4', { message: 'siteId 必须为合法 UUID' })
  siteId?: string

  @ApiPropertyOptional({ description: '归站负责人用户 ID' })
  @IsOptional()
  @IsUUID('4', { message: 'ownerId 必须为合法 UUID' })
  ownerId?: string

  @ApiPropertyOptional({ description: '处理备注' })
  @IsOptional()
  @IsString({ message: 'note 必须为字符串' })
  @MaxLength(300, { message: '备注长度不能超过 300' })
  note?: string
}
