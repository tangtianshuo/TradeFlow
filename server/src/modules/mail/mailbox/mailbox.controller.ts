/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 物理邮箱控制器：健康概览列表、创建/更新、连通性测试与手动增量同步
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import type { MailMailboxTestResultVo, MailMailboxVo } from './dto/mailbox.dto'
import { MailboxListDto, MailboxSaveDto, MailboxUpdateDto } from './dto/mailbox.dto'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { MAIL_PERMISSION_CODES } from '../permissions'
import { MailMailboxService } from './mailbox.service'

@ApiTags('邮件中心-物理邮箱')
@ApiBearerAuth()
@Controller('mail/mailboxes')
export class MailMailboxController {
  constructor(private readonly mailboxService: MailMailboxService) {}

  @ApiOperation({ summary: '物理邮箱列表与健康概览' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MAILBOX_QUERY)
  @Get()
  async getList(
    @Query() dto: MailboxListDto,
  ): Promise<MailMailboxVo[]> {
    return this.mailboxService.getList(dto)
  }

  @ApiOperation({ summary: '创建物理邮箱（凭据加密入库，接口永不回显明文）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MAILBOX_MANAGE)
  @OperateLog('物理邮箱', '新增邮箱配置')
  @Post()
  async create(
    @Body() dto: MailboxSaveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailMailboxVo> {
    return this.mailboxService.create(dto, user.id)
  }

  @ApiOperation({ summary: '更新物理邮箱配置（凭据仅在显式传入时改写）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MAILBOX_MANAGE)
  @OperateLog('物理邮箱', '修改邮箱配置')
  @Put(':id')
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: MailboxUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.mailboxService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '测试 IMAP 与 SMTP 连通性并联动健康状态' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MAILBOX_MANAGE)
  @OperateLog('物理邮箱', '连通性测试')
  @Post(':id/test-connection')
  async testConnection(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<MailMailboxTestResultVo> {
    return this.mailboxService.testConnection(id)
  }

  @ApiOperation({ summary: '手动触发增量 IMAP 同步' })
  @RequirePermissions(MAIL_PERMISSION_CODES.MAILBOX_MANAGE)
  @OperateLog('物理邮箱', '手动触发同步')
  @Post(':id/sync-now')
  async syncNow(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.mailboxService.syncNow(id, user.id)
  }
}
