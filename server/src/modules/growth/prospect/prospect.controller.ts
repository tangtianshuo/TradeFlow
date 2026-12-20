/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 站点获客任务、企业池和采购证据接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser, type AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'
import { HunterService } from './hunter.service'
import { ProspectCrmService } from './prospect-crm.service'
import { AcceptDto, HunterDto, PoolDto, ReviewDto, RunDto, SitePageDto } from './prospect.dto'
import { ProspectService } from './prospect.service'

@ApiTags('增长运营-AI 获客中心')
@Controller('growth/prospects')
export class ProspectController {
  constructor(
    private readonly service: ProspectService,
    private readonly hunter: HunterService,
    private readonly crm: ProspectCrmService,
  ) {}

  @ApiOperation({ summary: '查看已关联客户编号' })
  @RequirePermissions(P.PROSPECT_QUERY)
  @Get(':id/customer')
  customer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.crm.customer(user.id, id)
  }

  @ApiOperation({ summary: '查看采购岗位候选和验证状态' })
  @RequirePermissions(P.PROSPECT_HUNTER)
  @Get(':id/people')
  people(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.hunter.view(user.id, id)
  }

  @ApiOperation({ summary: '查找采购负责人或验证选中邮箱' })
  @OperateLog('增长运营', '提交 Hunter 查询')
  @RequirePermissions(P.PROSPECT_HUNTER)
  @Post(':id/hunter')
  submit(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: HunterDto) {
    return this.hunter.enqueue(user.id, id, q)
  }

  @ApiOperation({ summary: '将企业及选中的采购联系人加入 CRM' })
  @OperateLog('增长运营', '潜客加入 CRM')
  @RequirePermissions(P.PROSPECT_ACCEPT)
  @Post(':id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: AcceptDto) {
    return this.crm.accept(user.id, id, q)
  }

  @ApiOperation({ summary: '获客站点、在售商品与来源配置状态' })
  @RequirePermissions(P.PROSPECT_QUERY)
  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.service.options(user.id)
  }

  @ApiOperation({ summary: '按站点发起获客任务' })
  @OperateLog('增长运营', '发起获客任务')
  @RequirePermissions(P.PROSPECT_RUN)
  @Post('runs')
  create(@CurrentUser() user: AuthUser, @Body() q: RunDto) {
    return this.service.create(user.id, q)
  }

  @ApiOperation({ summary: '查看采集记录与扣点' })
  @RequirePermissions(P.PROSPECT_QUERY)
  @Get('runs')
  runs(@CurrentUser() user: AuthUser, @Query() q: SitePageDto) {
    return this.service.runs(user.id, q)
  }

  @ApiOperation({ summary: '分页查看企业候选池' })
  @RequirePermissions(P.PROSPECT_QUERY)
  @Get()
  pool(@CurrentUser() user: AuthUser, @Query() q: PoolDto) {
    return this.service.pool(user.id, q)
  }

  @ApiOperation({ summary: '查看企业来源及采购证据' })
  @RequirePermissions(P.PROSPECT_QUERY)
  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(user.id, id)
  }

  @ApiOperation({ summary: '记录企业审核结论' })
  @OperateLog('增长运营', '审核潜客')
  @RequirePermissions(P.PROSPECT_REVIEW)
  @Put(':id/review')
  review(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() q: ReviewDto) {
    return this.service.review(user.id, id, q)
  }
}
