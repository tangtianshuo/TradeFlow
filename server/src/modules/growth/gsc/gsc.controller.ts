/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 站点授权管理、同步触发、聚合指标查询与 SEO 待办管理控制器
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES } from '../permissions'
import {
  GscConnectionListQueryDto,
  GscConnectionUpsertDto,
  GscMetricsPageDto,
  GscSyncTriggerDto,
  SeoTodoPageDto,
  SeoTodoUpdateDto,
} from './dto/gsc.dto'
import type {
  GscConnectionVo,
  GscPageMetricVo,
  GscSyncEnqueueVo,
  SeoTodoVo,
} from './dto/gsc.dto'
import { GrowthGscService } from './gsc.service'

@ApiTags('增长运营-GSC监测与SEO待办')
@Controller('growth')
export class GrowthGscController {
  constructor(private readonly gscService: GrowthGscService) {}

  @ApiOperation({ summary: '查看站点 GSC 授权连接列表（凭据只写不回显）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_MANAGE)
  @Get('gsc/connections')
  async listConnections(
    @Query() dto: GscConnectionListQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<GscConnectionVo[]> {
    return this.gscService.listConnections(dto, user.id)
  }

  @ApiOperation({ summary: '配置或更新站点 GSC 授权连接' })
  @OperateLog('增长运营', '配置站点GSC连接')
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_MANAGE)
  @Put('gsc/connections/:siteId')
  async upsertConnection(
    @Param('siteId') siteId: string,
    @Body() dto: GscConnectionUpsertDto,
    @CurrentUser() user: AuthUser,
  ): Promise<GscConnectionVo> {
    return this.gscService.upsertConnection(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '手动触发一次 GSC 页面聚合同步任务' })
  @OperateLog('增长运营', '手动触发GSC同步')
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_SYNC)
  @Post('gsc/connections/:siteId/sync')
  async triggerSync(
    @Param('siteId') siteId: string,
    @Body() dto: GscSyncTriggerDto,
    @CurrentUser() user: AuthUser,
  ): Promise<GscSyncEnqueueVo> {
    return this.gscService.triggerSync(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '按站点、日期范围与 URL 分页查询 GSC 页面聚合数据' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_QUERY)
  @Get('gsc/metrics')
  async getMetricsPage(
    @Query() dto: GscMetricsPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<GscPageMetricVo>> {
    return this.gscService.getMetricsPage(dto, user.id)
  }

  @ApiOperation({ summary: '分页查询 SEO 优化待办' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_QUERY)
  @Get('seo-todos')
  async getTodoPage(
    @Query() dto: SeoTodoPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<SeoTodoVo>> {
    return this.gscService.getTodoPage(dto, user.id)
  }

  @ApiOperation({ summary: '分派、完成或忽略 SEO 优化待办' })
  @OperateLog('增长运营', '更新SEO优化待办')
  @RequirePermissions(GROWTH_PERMISSION_CODES.GSC_TODO_UPDATE)
  @Put('seo-todos/:id')
  async updateTodo(
    @Param('id') id: string,
    @Body() dto: SeoTodoUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SeoTodoVo> {
    return this.gscService.updateTodo(id, dto, user.id)
  }
}
