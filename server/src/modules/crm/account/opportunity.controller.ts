/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多项目商机控制器：列表、新增、推进阶段与主管丢单重开接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import {
  OpportunityCreateDto,
  OpportunityPageDto,
  OpportunityReopenDto,
  OpportunityUpdateDto,
} from './dto/opportunity.dto'
import type { OpportunityVo } from './dto/opportunity.dto'
import { CrmOpportunityService } from './opportunity.service'

@ApiTags('CRM-商机管理')
@ApiBearerAuth()
@Controller('crm/opportunities')
export class CrmOpportunityController {
  constructor(private readonly opportunityService: CrmOpportunityService) {}

  @ApiOperation({ summary: '分页查询多项目商机列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_QUERY)
  @Get()
  async getPage(
    @Query() dto: OpportunityPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<OpportunityVo>> {
    return this.opportunityService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '新建独立项目商机' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_CREATE)
  @OperateLog('商机管理', '新建商机')
  @Post()
  async create(
    @Body() dto: OpportunityCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OpportunityVo> {
    return this.opportunityService.create(dto, user.id)
  }

  @ApiOperation({ summary: '推进商机阶段与更新下一步跟进计划' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_UPDATE)
  @OperateLog('商机管理', '推进商机阶段')
  @Put(':id')
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OpportunityUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OpportunityVo> {
    return this.opportunityService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '授权主管重开已丢单商机' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_REOPEN)
  @OperateLog('商机管理', '重开丢单商机')
  @Post(':id/reopen')
  async reopen(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: OpportunityReopenDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OpportunityVo> {
    return this.opportunityService.reopen(id, dto, user.id)
  }
}
