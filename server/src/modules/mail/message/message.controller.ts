/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 业务邮件控制器：线程分页与详情、CRM 品牌发信、撤销排队、UNKNOWN 核查与待归站队列裁决
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import type {
  MailMessageVo,
  MailThreadDetailVo,
  MailThreadVo,
  MailUnassignedVo,
} from './dto/message.dto'
import {
  MailResolveUnknownDto,
  MailSendMessageDto,
  MailThreadPageDto,
  MailUnassignedPageDto,
  MailUnassignedResolveDto,
} from './dto/message.dto'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { MAIL_PERMISSION_CODES } from '../permissions'
import { MailMessageService } from './message.service'

@ApiTags('邮件中心-业务邮件')
@ApiBearerAuth()
@Controller('mail')
export class MailMessageController {
  constructor(private readonly messageService: MailMessageService) {}

  @ApiOperation({ summary: '分页查询业务邮件线程（按数据范围过滤）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_QUERY)
  @Get('threads')
  async getThreadPage(
    @Query() dto: MailThreadPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<MailThreadVo>> {
    return this.messageService.getThreadPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取邮件线程详情（含消息时间线与附件）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_QUERY)
  @Get('threads/:id')
  async getThreadDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MailThreadDetailVo> {
    return this.messageService.getThreadDetail(id, user.id)
  }

  @ApiOperation({ summary: 'CRM 品牌对客发信（入队 Outbox，发送前复核抑制与撤销）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_SEND)
  @OperateLog('业务邮件', '品牌发信')
  @Post('messages/send')
  async sendMessage(
    @Body() dto: MailSendMessageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailMessageVo> {
    return this.messageService.send(dto, user.id)
  }

  @ApiOperation({ summary: '在实际投递前撤销排队中邮件' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_SEND)
  @OperateLog('业务邮件', '撤销排队邮件')
  @Post('messages/:id/cancel')
  async cancelMessage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.messageService.cancel(id, user.id)
  }

  @ApiOperation({ summary: '人工核查 UNKNOWN 投递结果（确认已发或重放）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_RESOLVE_UNKNOWN)
  @OperateLog('业务邮件', 'UNKNOWN 投递核查')
  @Post('messages/:id/resolve-unknown')
  async resolveUnknown(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: MailResolveUnknownDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.messageService.resolveUnknown(id, dto, user.id)
  }

  @ApiOperation({ summary: '分页查询待归站与待确认 Client Sent 队列' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_QUERY)
  @Get('unassigned')
  async getUnassignedPage(
    @Query() dto: MailUnassignedPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<MailUnassignedVo>> {
    return this.messageService.getUnassignedPage(dto, user.id)
  }

  @ApiOperation({ summary: '人工确认归站、归档 Sent 或忽略' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MESSAGE_TRIAGE)
  @OperateLog('待归站队列', '人工归站裁决')
  @Post('unassigned/:id/resolve')
  async resolveUnassigned(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: MailUnassignedResolveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.messageService.resolveUnassigned(id, dto, user.id)
  }
}
