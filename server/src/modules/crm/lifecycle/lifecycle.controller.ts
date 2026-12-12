/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 售后回访、问题工单、一对一定向推荐与复购归因控制器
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
  AfterSalesIssueCreateDto,
  AfterSalesIssueResolveDto,
  AfterSalesTaskCloseDto,
  AfterSalesTaskPageDto,
  AfterSalesTaskUpdateDto,
  RecommendationOutcomeDto,
  RecommendationRuleBatchUpsertDto,
  RecommendationSendDto,
  RepurchaseOpportunityCreateDto,
} from './dto/lifecycle.dto'
import type {
  AfterSalesIssueVo,
  AfterSalesTaskVo,
  RecommendationCandidateVo,
  RecommendationRuleVo,
  RecommendationTaskVo,
  RepurchaseAttributionVo,
} from './dto/lifecycle.dto'
import { CrmLifecycleService } from './lifecycle.service'

@ApiTags('CRM-售后定向推荐与复购')
@ApiBearerAuth()
@Controller('crm')
export class CrmLifecycleController {
  constructor(private readonly lifecycleService: CrmLifecycleService) {}

  @ApiOperation({ summary: '分页查询售后回访任务列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_QUERY)
  @Get('after-sales/tasks')
  async getAfterSalesTasks(
    @Query() dto: AfterSalesTaskPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<AfterSalesTaskVo>> {
    return this.lifecycleService.getAfterSalesTaskPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取售后回访任务详情（含关联问题工单）' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_QUERY)
  @Get('after-sales/tasks/:id')
  async getAfterSalesTaskDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AfterSalesTaskVo> {
    return this.lifecycleService.getAfterSalesTaskDetail(id, user.id)
  }

  @ApiOperation({ summary: '登记买家收货反馈与跟进日期' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_UPDATE)
  @OperateLog('售后回访', '登记售后反馈')
  @Put('after-sales/tasks/:id')
  async updateAfterSalesTask(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AfterSalesTaskUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AfterSalesTaskVo> {
    return this.lifecycleService.updateAfterSalesTask(id, dto, user.id)
  }

  @ApiOperation({ summary: '校验无未决问题后关闭售后任务' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_UPDATE)
  @OperateLog('售后回访', '关闭售后任务')
  @Post('after-sales/tasks/:id/close')
  async closeAfterSalesTask(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AfterSalesTaskCloseDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AfterSalesTaskVo> {
    return this.lifecycleService.closeAfterSalesTask(id, dto, user.id)
  }

  @ApiOperation({ summary: '登记售后问题工单（自动锁定客户推荐抑制）' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_UPDATE)
  @OperateLog('售后回访', '登记售后问题工单')
  @Post('after-sales/issues')
  async createAfterSalesIssue(
    @Body() dto: AfterSalesIssueCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AfterSalesIssueVo> {
    return this.lifecycleService.createAfterSalesIssue(dto, user.id)
  }

  @ApiOperation({ summary: '提交解决凭证并关闭售后问题工单' })
  @RequirePermissions(CRM_PERMISSION_CODES.AFTER_SALES_UPDATE)
  @OperateLog('售后回访', '解决售后问题工单')
  @Put('after-sales/issues/:issueId/resolve')
  async resolveAfterSalesIssue(
    @Param('issueId', new ParseUUIDPipe({ version: '4' })) issueId: string,
    @Body() dto: AfterSalesIssueResolveDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AfterSalesIssueVo> {
    return this.lifecycleService.resolveAfterSalesIssue(issueId, dto, user.id)
  }

  @ApiOperation({ summary: '获取定向推荐规则列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_RULE_MANAGE)
  @Get('recommendation-rules')
  async listRecommendationRules(): Promise<RecommendationRuleVo[]> {
    return this.lifecycleService.listRecommendationRules()
  }

  @ApiOperation({ summary: '维护定向推荐规则列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_RULE_MANAGE)
  @OperateLog('定向推荐', '配置推荐规则')
  @Put('recommendation-rules')
  async upsertRecommendationRules(
    @Body() dto: RecommendationRuleBatchUpsertDto,
  ): Promise<RecommendationRuleVo[]> {
    return this.lifecycleService.upsertRecommendationRules(dto)
  }

  @ApiOperation({ summary: '查看客户基于已购 SKU 的推荐候选及五重抑制预检状态' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_QUERY)
  @Get('accounts/:accountId/recommendation-candidates')
  async getRecommendationCandidates(
    @Param('accountId', new ParseUUIDPipe({ version: '4' })) accountId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RecommendationCandidateVo[]> {
    return this.lifecycleService.getRecommendationCandidates(accountId, user.id)
  }

  @ApiOperation({ summary: '人工审校选品与正文后排期发送一对一推荐' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_SEND)
  @OperateLog('定向推荐', '确认发送定向推荐')
  @Post('recommendations/send')
  async sendRecommendation(
    @Body() dto: RecommendationSendDto,
    @CurrentUser() user: AuthUser,
  ): Promise<RecommendationTaskVo> {
    return this.lifecycleService.sendRecommendation(dto, user.id)
  }

  @ApiOperation({ summary: '在实际投递前撤销排队中的推荐邮件' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_SEND)
  @OperateLog('定向推荐', '撤销定向推荐')
  @Post('recommendations/:id/cancel')
  async cancelRecommendation(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RecommendationTaskVo> {
    return this.lifecycleService.cancelRecommendation(id, user.id)
  }

  @ApiOperation({ summary: '标注推荐回复意向（暂缓/拒绝抑制/转复购商机）' })
  @RequirePermissions(CRM_PERMISSION_CODES.RECOMMENDATION_UPDATE)
  @OperateLog('定向推荐', '标注推荐回复结果')
  @Post('recommendations/:id/outcome')
  async recordOutcome(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: RecommendationOutcomeDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ task: RecommendationTaskVo, repurchaseAttribution?: RepurchaseAttributionVo }> {
    return this.lifecycleService.recordRecommendationOutcome(id, dto, user.id)
  }

  @ApiOperation({ summary: '从已交付订单或推荐记录发起关联复购商机并固化归因' })
  @RequirePermissions(CRM_PERMISSION_CODES.OPPORTUNITY_CREATE)
  @OperateLog('复购商机', '发起复购商机')
  @Post('repurchase/opportunities')
  async createRepurchaseOpportunity(
    @Body() dto: RepurchaseOpportunityCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ opportunityId: string, oppNo: string, attribution: RepurchaseAttributionVo }> {
    return this.lifecycleService.createRepurchaseOpportunity(dto, user.id)
  }
}
