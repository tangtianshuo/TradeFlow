/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 收件路由与品牌发信身份控制器：路由查询、清单批量绑定（含冲突检测）、路由删除与发信身份维护
 */
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import type {
  MailRouteBatchBindResultVo,
  MailRouteRuleVo,
  MailSenderIdentityVo,
} from './dto/route.dto'
import {
  MailRouteBatchBindDto,
  MailRouteListDto,
  MailSenderIdentityCreateDto,
  MailSenderIdentityListDto,
} from './dto/route.dto'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { MAIL_PERMISSION_CODES } from '../permissions'
import { MailRouteService } from './route.service'

@ApiTags('邮件中心-收件路由与发信身份')
@ApiBearerAuth()
@Controller('mail')
export class MailRouteController {
  constructor(private readonly routeService: MailRouteService) {}

  @ApiOperation({ summary: '查询站点收件路由规则' })
  @RequirePermissions(MAIL_PERMISSION_CODES.ROUTE_QUERY)
  @Get('routes')
  async getRoutes(@Query() dto: MailRouteListDto): Promise<MailRouteRuleVo[]> {
    return this.routeService.getRoutes(dto)
  }

  @ApiOperation({ summary: '批量绑定物理邮箱与站点别名路由（含冲突检测与身份就绪检查）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.ROUTE_MANAGE)
  @OperateLog('收件路由', '批量绑定路由')
  @Post('routes/batch-bind')
  async batchBind(
    @Body() dto: MailRouteBatchBindDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailRouteBatchBindResultVo> {
    return this.routeService.batchBind(dto, user.id)
  }

  @ApiOperation({ summary: '删除站点收件路由' })
  @RequirePermissions(MAIL_PERMISSION_CODES.ROUTE_MANAGE)
  @OperateLog('收件路由', '删除路由')
  @Delete('routes/:id')
  async deleteRoute(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.routeService.deleteRoute(id, user.id)
  }

  @ApiOperation({ summary: '查询站点品牌发信身份' })
  @RequirePermissions(MAIL_PERMISSION_CODES.ROUTE_QUERY)
  @Get('sender-identities')
  async getSenderIdentities(@Query() dto: MailSenderIdentityListDto): Promise<MailSenderIdentityVo[]> {
    return this.routeService.getSenderIdentities(dto)
  }

  @ApiOperation({ summary: '新增站点品牌发信身份（From 与 Reply-To）' })
  @RequirePermissions(MAIL_PERMISSION_CODES.ROUTE_MANAGE)
  @OperateLog('品牌发信身份', '新增发信身份')
  @Post('sender-identities')
  async createSenderIdentity(
    @Body() dto: MailSenderIdentityCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MailSenderIdentityVo> {
    return this.routeService.createSenderIdentity(dto, user.id)
  }
}
