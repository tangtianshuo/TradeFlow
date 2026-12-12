/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板控制器：四大面板聚合查询、受控下钻分页与手工快照重算入口
 */
import { Body, Controller, Get, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { AnalyticsDashboardService } from './analytics.service'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { ANALYTICS_PERMISSION_CODES } from '../permissions'
import { AnalyticsSnapshotService } from '../snapshot/analytics-snapshot.service'
// 注意：作为 @Query()/@Body() 元类型的 DTO 类必须值导入（import type 会在运行时擦除，
// design:paramtypes 退化为 Object，ValidationPipe 的 whitelist 将拒绝全部字段）
import { AnalyticsDrilldownDto, AnalyticsQueryDto, AnalyticsSnapshotRebuildDto } from './dto/analytics.dto'
import type {
  AnalyticsDrilldownRowVo,
  AnalyticsFinanceVo,
  AnalyticsFunnelVo,
  AnalyticsLifecycleVo,
  AnalyticsOpsHealthVo,
  AnalyticsSnapshotRebuildResultVo,
} from './dto/analytics.dto'

@ApiTags('经营看板')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly dashboardService: AnalyticsDashboardService,
    private readonly snapshotService: AnalyticsSnapshotService,
  ) {}

  @ApiOperation({ summary: '站群发布、DNS/TLS、邮箱异常与待归站积压总览' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY)
  @Get('ops-health')
  async getOpsHealth(
    @Query() dto: AnalyticsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalyticsOpsHealthVo> {
    return this.dashboardService.getOpsHealth(dto, user.id)
  }

  @ApiOperation({ summary: '获客漏斗、可核实首复时延与分栏来源分布' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY)
  @Get('funnel')
  async getFunnel(
    @Query() dto: AnalyticsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalyticsFunnelVo> {
    return this.dashboardService.getFunnel(dto, user.id)
  }

  @ApiOperation({ summary: '订单成交、交付、实收、应收、退款与权限受控的成本毛利' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY)
  @Get('finance')
  async getFinance(
    @Query() dto: AnalyticsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalyticsFinanceVo> {
    return this.dashboardService.getFinance(dto, user.id)
  }

  @ApiOperation({ summary: '售后关闭率、定向推荐触达效果与双口径复购对比' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.DASHBOARD_QUERY)
  @Get('lifecycle')
  async getLifecycle(
    @Query() dto: AnalyticsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalyticsLifecycleVo> {
    return this.dashboardService.getLifecycle(dto, user.id)
  }

  @ApiOperation({ summary: '受控下钻分页查询源明细（严格受站点与成本权限过滤）' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.DASHBOARD_DRILLDOWN)
  @Get('drilldown')
  async getDrilldown(
    @Query() dto: AnalyticsDrilldownDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    return this.dashboardService.getDrilldown(dto, user.id)
  }

  @ApiOperation({ summary: '手工触发指定日期区间日聚合快照重算' })
  @RequirePermissions(ANALYTICS_PERMISSION_CODES.SNAPSHOT_REBUILD)
  @OperateLog('经营看板', '重算聚合快照')
  @Post('snapshots/rebuild')
  async rebuildSnapshots(
    @Body() dto: AnalyticsSnapshotRebuildDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalyticsSnapshotRebuildResultVo> {
    return this.snapshotService.rebuildRange(dto, user.id)
  }
}
