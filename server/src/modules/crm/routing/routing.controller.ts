/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: CRM 分单规则与 SLA 工作日历配置控制器
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import {
  RoutingRuleBatchUpsertDto,
  SlaPolicyUpsertDto,
} from './dto/routing.dto'
import type {
  RoutingRuleVo,
  SiteSlaPolicyVo,
} from './dto/routing.dto'
import { CrmRoutingService } from './routing.service'

@ApiTags('CRM-分单与SLA配置')
@ApiBearerAuth()
@Controller('crm')
export class CrmRoutingController {
  constructor(private readonly routingService: CrmRoutingService) {}

  @ApiOperation({ summary: '获取分单规则列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.ROUTING_MANAGE)
  @Get('routing-rules')
  async listRoutingRules(): Promise<RoutingRuleVo[]> {
    return this.routingService.listRoutingRules()
  }

  @ApiOperation({ summary: '批量更新分单规则配置' })
  @RequirePermissions(CRM_PERMISSION_CODES.ROUTING_MANAGE)
  @OperateLog('分单配置', '更新分单规则')
  @Put('routing-rules')
  async upsertRoutingRules(
    @Body() dto: RoutingRuleBatchUpsertDto,
  ): Promise<RoutingRuleVo[]> {
    return this.routingService.upsertRoutingRules(dto)
  }

  @ApiOperation({ summary: '获取站点工作日历与 SLA 策略列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.SLA_MANAGE)
  @Get('sla-policies')
  async listSlaPolicies(@CurrentUser() user: AuthUser): Promise<SiteSlaPolicyVo[]> {
    return this.routingService.listSlaPolicies(user.id)
  }

  @ApiOperation({ summary: '配置指定站点工作日历与 SLA 策略' })
  @RequirePermissions(CRM_PERMISSION_CODES.SLA_MANAGE)
  @OperateLog('SLA配置', '更新站点工作日历与SLA策略')
  @Put('sla-policies/:siteId')
  async upsertSlaPolicy(
    @Param('siteId', new ParseUUIDPipe({ version: '4' })) siteId: string,
    @Body() dto: SlaPolicyUpsertDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteSlaPolicyVo> {
    return this.routingService.upsertSlaPolicy(siteId, dto, user.id)
  }
}
