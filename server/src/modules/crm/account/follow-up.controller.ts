/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 跟进小记与联系人维护控制器（/api/crm/follow-ups 与 /api/crm/contacts/:contactId）
 */
import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import { CrmAccountService } from './account.service'
import {
  ContactUpdateDto,
  FollowUpCreateDto,
} from './dto/account.dto'
import type {
  ContactVo,
  FollowUpVo,
} from './dto/account.dto'
import { CrmFollowUpService } from './follow-up.service'

@ApiTags('CRM-跟进小记与联系人维护')
@ApiBearerAuth()
@Controller('crm')
export class CrmFollowUpController {
  constructor(
    private readonly followUpService: CrmFollowUpService,
    private readonly accountService: CrmAccountService,
  ) {}

  @ApiOperation({ summary: '登记人工跟进小记（可选推进商机阶段与生成跟进待办）' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_UPDATE)
  @OperateLog('商机管理', '登记跟进小记')
  @Post('follow-ups')
  async createFollowUp(
    @Body() dto: FollowUpCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<FollowUpVo> {
    return this.followUpService.createFollowUp(dto, user.id)
  }

  @ApiOperation({ summary: '编辑联系人信息、主联系人标记与多渠道身份' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_UPDATE)
  @OperateLog('客户管理', '编辑联系人')
  @Put('contacts/:contactId')
  async updateContact(
    @Param('contactId', new ParseUUIDPipe({ version: '4' })) contactId: string,
    @Body() dto: ContactUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ContactVo> {
    return this.accountService.updateContact(contactId, dto, user.id)
  }

  @ApiOperation({ summary: '软删除联系人并释放其渠道身份唯一占位' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_UPDATE)
  @OperateLog('客户管理', '删除联系人')
  @Delete('contacts/:contactId')
  async deleteContact(
    @Param('contactId', new ParseUUIDPipe({ version: '4' })) contactId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ deleted: true }> {
    return this.accountService.deleteContact(contactId, user.id)
  }
}
