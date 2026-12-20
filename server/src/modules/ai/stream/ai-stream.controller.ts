/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 流通道控制器：票据签发（JWT 鉴权）与 SSE 订阅端点（票据即凭证，@Public 豁免 JWT）
 */
import { Controller, Get, Post, Query, Res } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { Public } from '../../../common/decorators/public.decorator'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiStreamService } from './ai-stream.service'

@ApiTags('AI员工-实时通道')
@Controller('ai/stream')
export class AiStreamController {
  constructor(private readonly streamService: AiStreamService) {}

  @ApiOperation({ summary: '签发一次性流通道票据（60s 有效）' })
  @RequirePermissions(AI_PERMISSION_CODES.CHAT_QUERY)
  @Post('ticket')
  issueTicket(@CurrentUser() user: AuthUser): { ticket: string } {
    return this.streamService.issueTicket(user.id)
  }

  @ApiOperation({ summary: 'SSE 订阅（票据即凭证）' })
  @Public()
  @Get()
  async subscribe(@Query('ticket') ticket: string, @Res() res: Response): Promise<void> {
    const userId = this.streamService.consumeTicket(ticket ?? '')
    await this.streamService.ensureListening()
    if (!res.destroyed)
      this.streamService.subscribe(userId, res)
  }
}
