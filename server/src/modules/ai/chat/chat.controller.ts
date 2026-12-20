/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 会话控制器：单聊创建、会话分页、消息分页与发送（发送同步等待轻对话回复）
 */
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiChatService } from './chat.service'
import { ConversationCreateDto, ConversationGroupCreateDto, ConversationPageDto, MessagePageDto, MessageSendDto } from './dto/chat.dto'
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
}
