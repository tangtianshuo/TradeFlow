/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 推广活动、追踪链接与归因汇总管理端控制器
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES } from '../permissions'
import { GrowthCampaignService } from './campaign.service'
import {
  AttributionSummaryQueryDto,
  CampaignCreateDto,
  CampaignPageDto,
  CampaignUpdateDto,
  TrackingLinkCreateDto,
  TrackingLinkPageDto,
} from './dto/campaign.dto'
import type {
  AttributionSummaryVo,
  CampaignVo,
  TrackingLinkVo,
} from './dto/campaign.dto'

@ApiTags('增长运营-活动与归因')
@Controller('growth')
export class GrowthCampaignController {
  constructor(private readonly campaignService: GrowthCampaignService) {}

  @ApiOperation({ summary: '分页查询推广活动' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_QUERY)
  @Get('campaigns')
  async getCampaignPage(
    @Query() dto: CampaignPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<CampaignVo>> {
    return this.campaignService.getCampaignPage(dto, user.id)
  }

  @ApiOperation({ summary: '创建推广活动' })
  @OperateLog('增长运营', '新增推广活动')
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_CREATE)
  @Post('campaigns')
  async createCampaign(
    @Body() dto: CampaignCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CampaignVo> {
    return this.campaignService.createCampaign(dto, user.id)
  }

  @ApiOperation({ summary: '更新推广活动' })
  @OperateLog('增长运营', '更新推广活动')
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_UPDATE)
  @Put('campaigns/:id')
  async updateCampaign(
    @Param('id') id: string,
    @Body() dto: CampaignUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CampaignVo> {
    return this.campaignService.updateCampaign(id, dto, user.id)
  }

  @ApiOperation({ summary: '分页查询 UTM 追踪链接' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_QUERY)
  @Get('tracking-links')
  async getTrackingLinkPage(
    @Query() dto: TrackingLinkPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<TrackingLinkVo>> {
    return this.campaignService.getTrackingLinkPage(dto, user.id)
  }

  @ApiOperation({ summary: '生成标准 UTM 追踪链接' })
  @OperateLog('增长运营', '生成追踪链接')
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_CREATE)
  @Post('tracking-links')
  async createTrackingLink(
    @Body() dto: TrackingLinkCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TrackingLinkVo> {
    return this.campaignService.createTrackingLink(dto, user.id)
  }

  @ApiOperation({ summary: '删除追踪链接' })
  @OperateLog('增长运营', '删除追踪链接')
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_UPDATE)
  @Delete('tracking-links/:id')
  async deleteTrackingLink(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ deleted: true }> {
    return this.campaignService.deleteTrackingLink(id, user.id)
  }

  @ApiOperation({ summary: '按站点、活动与渠道查询引导点击与可核实来源汇总' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.CAMPAIGN_QUERY)
  @Get('attribution/summary')
  async getAttributionSummary(
    @Query() dto: AttributionSummaryQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AttributionSummaryVo> {
    return this.campaignService.getAttributionSummary(dto, user.id)
  }
}
