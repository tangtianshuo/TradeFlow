/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话控制器：单聊/群聊创建、会话分页、消息分页、同步发送、SSE 流式对话与会话内一键派单
 */
import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiChatService } from './chat.service'
import {
  ConversationCreateDto,
  ConversationDispatchTaskDto,
  ConversationGroupCreateDto,
  ConversationPageDto,
  MessagePageDto,
  MessageSendDto,
} from './dto/chat.dto'
import type { ConversationVo } from './dto/chat.dto'

@ApiTags('AI员工-会话')
@Controller('ai/conversations')
export class AiChatController {
  constructor(private readonly chatService: AiChatService) {}

  @ApiOperation({ summary: '创建单聊会话（同一员工幂等复用）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_SEND)
  @Post()
  async create(@Body() dto: ConversationCreateDto, @CurrentUser() user: AuthUser): Promise<ConversationVo> {
    return this.chatService.createSingle(dto, user.id)
  }

  @ApiOperation({ summary: '创建群聊会话（至少两名员工）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_SEND)
  @Post('group')
  async createGroup(
    @Body() dto: ConversationGroupCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConversationVo> {
    return this.chatService.createGroup(dto.title ?? '', dto.workerIds, user.id)
  }

  @ApiOperation({ summary: '我的会话分页' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_QUERY)
  @Get()
  async getPage(@Query() dto: ConversationPageDto, @CurrentUser() user: AuthUser): Promise<PageResult<ConversationVo>> {
    return this.chatService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '会话消息分页（seq 倒序，取最近页）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_QUERY)
  @Get(':id/messages')
  async getMessages(
    @Param('id') id: string,
    @Query() dto: MessagePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<Record<string, unknown>>> {
    return this.chatService.getMessages(id, user.id, dto.pageNo, dto.pageSize)
  }

  @ApiOperation({ summary: '发送消息（同步等待员工回复）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_SEND)
  @Post(':id/messages')
  async send(
    @Param('id') id: string,
    @Body() dto: MessageSendDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ userMessage: Record<string, unknown>, reply: Record<string, unknown> | null }> {
    return this.chatService.sendMessage(id, dto, user.id)
  }

  @ApiOperation({ summary: '发送消息并建立请求级 SSE 流（实时返回思维链、工具步骤、类型卡片与正文增量）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_SEND)
  @Post(':id/messages/stream')
  async stream(
    @Param('id') id: string,
    @Body() dto: MessageSendDto,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    await this.chatService.streamMessage(id, dto, user.id, res)
  }

  @ApiOperation({ summary: '会话内直派后台异步任务（自动注入附件解析数据并回贴任务进度卡）' })
  @OperateLog('AI员工', '会话内派单')
  @RequirePermissions(AI_PERMISSION_CODES.TASK_CREATE)
  @Post(':id/dispatch-task')
  async dispatchTask(
    @Param('id') id: string,
    @Body() dto: ConversationDispatchTaskDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ userMessage: Record<string, unknown>, taskCard: Record<string, unknown>, taskId: string }> {
    return this.chatService.dispatchTask(id, dto, user.id)
  }
}
