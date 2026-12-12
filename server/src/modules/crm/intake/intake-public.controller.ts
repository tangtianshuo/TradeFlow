/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 公开独立站询盘表单控制器（POST /api/public/crm/inquiries）：免登录、免签名、限流受理
 */
import { Body, Controller, Post } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { PublicInquirySubmitDto } from './dto/intake.dto'
import type { PublicInquirySubmitVo } from './dto/intake.dto'
import { CrmIntakeService } from './intake.service'
import { Public } from '../../../common/decorators/public.decorator'
import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'

@ApiTags('CRM-公开表单受理')
@Public()
@SkipSignature()
@RateLimit({ keyPrefix: 'crm:public-inquiries', limit: 30, windowMs: 60_000 })
@Controller('public/crm')
export class CrmIntakePublicController {
  constructor(private readonly intakeService: CrmIntakeService) {}

  @ApiOperation({ summary: '独立站多 SKU 询盘表单受理（含幂等键、双触点冻结与私有附件扫描）' })
  @Post('inquiries')
  async submitInquiry(@Body() dto: PublicInquirySubmitDto): Promise<PublicInquirySubmitVo> {
    return this.intakeService.submitPublicInquiry(dto)
  }
}
