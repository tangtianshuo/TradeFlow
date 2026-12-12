/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 授权群发控制器：ESP 通道查询、群发批次创建/分页/取消与抑制名单维护
 */
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { MAIL_PERMISSION_CODES } from '../permissions'
import { MailCampaignService } from './campaign.service'
import type {
  MailCampaignSendVo,
  MailEspChannelVo,
  MailSuppressionVo,
} from './dto/campaign.dto'
import {
  MailCampaignCreateDto,
  MailCampaignPageDto,
  MailSuppressionCreateDto,
  MailSuppressionPageDto,
} from './dto/campaign.dto'

@ApiTags('邮件中心-授权群发')
@ApiBearerAuth()
@Controller('mail')
export class MailCampaignController {
  constructor(private readonly campaignService: MailCampaignService) {}

  @ApiOperation({ summary: '查询可用的独立子域名 ESP 通道列表' })
  @RequirePermissions(MAIL_PERMISSION_CODES.CAMPAIGN_QUERY)
  @Get('esp-channels')
  async getEspChannels(): Promise<MailEspChannelVo[]> {
    return this.campaignService.getEspChannels()
  }

  @ApiOperation({ summary: '分页查询授权群发批次' })
  @RequirePermissions(MAIL_PERMISSION_CODES.CAMPAIGN_QUERY)
  @Get('campaigns')
  async getCampaignPage(
    @Query() dto: MailCampaignPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<MailCampaignSendVo>> {
    return this.campaignService.getCampaignPage(dto, user.id)
  }

  @ApiOperation({ summary: '创建授权群发批次（生成清单即过滤抑制名单，投递前二次核验）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.CAMPAIGN_SEND)
  @OperateLog('授权群发', '创建群发批次')
  @Post('campaigns')
  async createCampaign(
    @Body() dto: MailCampaignCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailCampaignSendVo> {
    return this.campaignService.createCampaign(dto, user.id)
  }

  @ApiOperation({ summary: '取消排队中的群发批次（排队窗口一键取消）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.CAMPAIGN_SEND)
  @OperateLog('授权群发', '取消群发批次')
  @Post('campaigns/:id/cancel')
  async cancelCampaign(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.campaignService.cancelCampaign(id, user.id)
  }

  @ApiOperation({ summary: '分页查询全局退订与退信抑制名单' })
  @RequirePermissions(MAIL_PERMISSION_CODES.SUPPRESSION_QUERY)
  @Get('suppressions')
  async getSuppressionPage(@Query() dto: MailSuppressionPageDto): Promise<PageResult<MailSuppressionVo>> {
    return this.campaignService.getSuppressionPage(dto)
  }

  @ApiOperation({ summary: '新增邮箱至抑制名单' })
  @RequirePermissions(MAIL_PERMISSION_CODES.SUPPRESSION_MANAGE)
  @OperateLog('抑制名单', '新增抑制邮箱')
  @Post('suppressions')
  async createSuppression(
    @Body() dto: MailSuppressionCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailSuppressionVo> {
    return this.campaignService.createSuppression(dto, user.id)
  }

  @ApiOperation({ summary: '从抑制名单移除' })
  @RequirePermissions(MAIL_PERMISSION_CODES.SUPPRESSION_MANAGE)
  @OperateLog('抑制名单', '移除抑制邮箱')
  @Delete('suppressions/:id')
  async deleteSuppression(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.campaignService.deleteSuppression(id, user.id)
  }
}
