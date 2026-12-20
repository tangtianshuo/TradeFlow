/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 智能报价工作台、询盘补建、核价和报价邮件接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiTags, ApiOperation } from '@nestjs/swagger'

import { CurrentUser, type AuthUser } from '../../../common/decorators/current-user.decorator'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { PricingSearch, PricingVersion, PricingDraft, PricingSend, RfqAnchor } from './pricing.dto'
import { PricingService } from './pricing.service'
import { SitePageDto } from './prospect.dto'

@ApiTags('增长运营-智能报价')
@Controller('growth/prospects/pricing')
@RequirePermissions(P.PROSPECT_QUOTE)
export class PricingController {
  constructor(private readonly service: PricingService) {}

  @ApiOperation({ summary: '报价与成交跟踪' })
  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: SitePageDto) {
    return this.service.list(u.id, q)
  }

  @ApiOperation({ summary: '查看需求及匹配 SKU' })
  @Get(':id')
  view(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: PricingSearch) {
    return this.service.view(u.id, id, q)
  }

  @ApiOperation({ summary: '补建询盘' })
  @Post(':id/intake')
  intake(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: RfqAnchor) {
    return this.service.convert(u.id, id, q.replyId)
  }

  @ApiOperation({ summary: '核价并生成报价单' })
  @Post(':id/draft')
  draft(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: PricingDraft) {
    return this.service.draft(u.id, id, q)
  }

  @ApiOperation({ summary: '生成报价 PDF 与邮件' })
  @Post(':id/mail')
  mail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: PricingVersion) {
    return this.service.compose(u.id, id, q)
  }

  @ApiOperation({ summary: '确认发送报价' })
  @Post(':id/send')
  send(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: PricingSend) {
    return this.service.send(u.id, id, q)
  }
}
