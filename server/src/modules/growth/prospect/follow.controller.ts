/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 智能跟单、意向复核及获客成效接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser, type AuthUser } from '../../../common/decorators/current-user.decorator'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { FollowMetrics } from './follow-metrics'
import { FollowQuery, MetricsQuery, ReviewReply, GenerateFollow, SaveFollow, SendFollow } from './follow.dto'
import { FollowService } from './follow.service'

@ApiTags('增长运营-智能跟单')
@Controller('growth/prospects/follow')
export class FollowController {
  constructor(
    private readonly service: FollowService,
    private readonly reports: FollowMetrics,
  ) {}

  @ApiOperation({ summary: '本人开发信跟进队列' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: FollowQuery) {
    return this.service.list(u.id, q)
  }

  @ApiOperation({ summary: '站点转化和用量' })
  @RequirePermissions(P.PROSPECT_METRICS)
  @Get('metrics')
  metrics(@CurrentUser() u: AuthUser, @Query() q: MetricsQuery) {
    return this.reports.metrics(u.id, q)
  }

  @ApiOperation({ summary: '查看原文、需求与建议' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Get(':id')
  view(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.view(u.id, id)
  }

  @ApiOperation({ summary: '校准最近来信的采购意向' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Post(':id/review')
  review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: ReviewReply) {
    return this.service.review(u.id, id, q)
  }

  @ApiOperation({ summary: '起草二次开发信' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Post(':id/generate')
  generate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: GenerateFollow) {
    return this.service.generate(u.id, id, q)
  }

  @ApiOperation({ summary: '保存二次开发信' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Put(':id')
  save(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: SaveFollow) {
    return this.service.save(u.id, id, q)
  }

  @ApiOperation({ summary: '确认并排队二次开发信' })
  @RequirePermissions(P.PROSPECT_FOLLOW)
  @Post(':id/send')
  send(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: SendFollow) {
    return this.service.save(u.id, id, q)
  }
}
