/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: ESP 投递/退订/退信 Webhook 公开回调控制器：免登录免签名全局豁免、限流与提供商级强验签
 */
import { Body, Controller, Headers, Param, Post } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { MailCampaignService } from './campaign.service'
import type { MailEspWebhookResultVo } from './dto/campaign.dto'
import { Public } from '../../../common/decorators/public.decorator'
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'

@ApiTags('邮件中心-ESP回调')
@Public()
@SkipSignature()
@RateLimit({ keyPrefix: 'mail:esp-webhook', limit: 300, windowMs: 60_000 })
@Controller('public/mail')
export class MailEspWebhookPublicController {
  constructor(private readonly campaignService: MailCampaignService) {}

  @ApiOperation({ summary: 'ESP 投递/退订/退信回调（按提供商验签，乱序幂等）' })
  @Post('esp-webhook/:provider')
  async handleEspWebhook(
    @Param('provider') provider: string,
    @Headers('x-esp-signature') signature: string | undefined,
    @Headers('x-esp-timestamp') timestampHeader: string | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<MailEspWebhookResultVo> {
    const timestamp = timestampHeader ? Number(timestampHeader) : NaN
    return this.campaignService.handleEspWebhook({
      provider,
      body,
      signature: signature ?? null,
      timestamp: Number.isFinite(timestamp) ? timestamp : null,
    })
  }
}
