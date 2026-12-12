/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 公开引导点击采集控制器：免登录、免签名、滑动窗口限流采集 WhatsApp/邮箱等引导点击事件
 */
import { Body, Controller, Post } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { GrowthCampaignService } from './campaign.service'
import { PublicLeadClickDto } from './dto/campaign.dto'
import type { PublicLeadClickResultVo } from './dto/campaign.dto'
import { Public } from '../../../common/decorators/public.decorator'
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'

@ApiTags('增长运营-公开引导采集')
@Public()
@SkipSignature()
@RateLimit({ keyPrefix: 'growth:lead-clicks', limit: 60, windowMs: 60_000 })
@Controller('public/growth')
export class GrowthLeadClickPublicController {
  constructor(private readonly campaignService: GrowthCampaignService) {}

  @ApiOperation({ summary: '记录独立站非表单引导入口点击事件（不创建 CRM 询盘）' })
  @Post('lead-clicks')
  async recordLeadClick(@Body() dto: PublicLeadClickDto): Promise<PublicLeadClickResultVo> {
    return this.campaignService.recordPublicLeadClick(dto)
  }
}
