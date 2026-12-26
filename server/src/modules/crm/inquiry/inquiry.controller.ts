/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 询盘与工作台控制器：工作台、团队队列、手工登记、原子认领、改派、有效性判定与匹配裁决接口
 */
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import {
  InquiryAdoptAiTriageDto,
  InquiryEnsureAccountDto,
  InquiryPageDto,
  InquiryReassignDto,
  InquiryReplyMailDto,
  InquiryTriggerAiTriageDto,
  InquiryValidityDto,
  ManualInquiryCreateDto,
  MatchReviewPageDto,
  ResolveMatchReviewDto,
  WorkbenchQuery,
} from './dto/inquiry.dto'
import type {
  InquiryEnsureAccountResultVo,
  InquiryReplyMailResultVo,
  InquiryTriggerAiTriageResultVo,
  InquiryVo,
  MatchReviewVo,
  TeamQueueVo,
  WorkbenchVo,
} from './dto/inquiry.dto'
import { ImportLegacyInquiryDto } from './dto/legacy-inquiry-import.dto'
import type { ImportLegacyInquiryResultVo } from './dto/legacy-inquiry-import.dto'
import { CrmInquiryService } from './inquiry.service'
import { CrmLegacyInquiryImportService } from './legacy-inquiry-import.service'

@ApiTags('CRM-询盘与工作台')
@ApiBearerAuth()
@Controller('crm')
export class CrmInquiryController {
  constructor(
    private readonly inquiryService: CrmInquiryService,
    private readonly legacyImportService: CrmLegacyInquiryImportService,
  ) {}

  @ApiOperation({ summary: '我的工作台：待接单、待首复、逾期跟进与个人待办' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_QUERY)
  @Get('workbench')
  async getWorkbench(@CurrentUser() user: AuthUser, @Query() query: WorkbenchQuery): Promise<WorkbenchVo> {
    return this.inquiryService.getWorkbench(user.id, query)
  }

  @ApiOperation({ summary: '完成本人开发信跟进并记录结果' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_QUERY)
  @Post('workbench/:id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.inquiryService.completeLetter(user.id, id)
  }

  @ApiOperation({ summary: '主管团队队列：公海、争议裁决与超时概览' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_ASSIGN)
  @Get('team-queue')
  async getTeamQueue(@CurrentUser() user: AuthUser): Promise<TeamQueueVo> {
    return this.inquiryService.getTeamQueue(user.id)
  }

  @ApiOperation({ summary: '分页检索询盘列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_QUERY)
  @Get('inquiries')
  async getPage(
    @Query() dto: InquiryPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<InquiryVo>> {
    return this.inquiryService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取询盘详情（含产品快照与附件状态）' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_QUERY)
  @Get('inquiries/:id')
  async getDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryVo> {
    return this.inquiryService.getDetail(id, user.id)
  }

  @ApiOperation({ summary: '销售手工登记线下询盘' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_CREATE)
  @OperateLog('询盘管理', '手工登记询盘')
  @Post('inquiries')
  async createManualInquiry(
    @Body() dto: ManualInquiryCreateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ inquiryId: string, inquiryNo: string, assignmentStatus: number }> {
    return this.inquiryService.createManualInquiry(dto, user.id)
  }

  @ApiOperation({ summary: '历史询盘幂等导入（保留原编号与下架 SKU 快照，不触发发信与 SLA）' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_IMPORT)
  @OperateLog('询盘管理', '历史询盘幂等导入')
  @Post('inquiries/import-legacy')
  async importLegacyInquiry(
    @Body() dto: ImportLegacyInquiryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ImportLegacyInquiryResultVo> {
    return this.legacyImportService.importOne(dto, user.id)
  }

  @ApiOperation({ summary: '原子条件认领公海/待接单询盘' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_CLAIM)
  @OperateLog('询盘管理', '认领询盘')
  @Post('inquiries/:id/claim')
  async claimInquiry(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryVo> {
    return this.inquiryService.claimInquiry(id, user.id)
  }

  @ApiOperation({ summary: '主管改派询盘与关联未闭待办' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_ASSIGN)
  @OperateLog('询盘管理', '改派询盘')
  @Post('inquiries/:id/reassign')
  async reassignInquiry(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryReassignDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryVo> {
    return this.inquiryService.reassignInquiry(id, dto, user.id)
  }

  @ApiOperation({ summary: '标记询盘有效性（有效/无效/重复）' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_UPDATE)
  @OperateLog('询盘管理', '判定询盘有效性')
  @Put('inquiries/:id/validity')
  async updateValidity(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryValidityDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryVo> {
    return this.inquiryService.updateValidity(id, dto, user.id)
  }

  @ApiOperation({ summary: '手动触发或重跑单条询盘的 AI 预审与草稿准备任务' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_UPDATE)
  @OperateLog('询盘管理', '手动触发询盘AI预审')
  @Post('inquiries/:id/trigger-ai-triage')
  async triggerAiTriage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryTriggerAiTriageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryTriggerAiTriageResultVo> {
    return this.inquiryService.triggerAiTriage(id, user.id, dto)
  }

  @ApiOperation({ summary: '一键采纳 AI 建议的客户等级、标签、行业画像或有效性判定（缺客户主档时自动懒补建）' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_UPDATE)
  @OperateLog('询盘管理', '采纳询盘AI预审建议')
  @Post('inquiries/:id/adopt-ai-triage')
  async adoptAiTriage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryAdoptAiTriageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryVo> {
    return this.inquiryService.adoptAiTriage(id, dto, user.id)
  }

  @ApiOperation({ summary: '基于询盘商品快照与定制参数一键创建（或幂等复用）商机报价单草稿' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_UPDATE)
  @OperateLog('询盘管理', '一键生成报价草稿')
  @Post('inquiries/:id/quote-draft')
  async createQuoteDraftFromInquiry(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.inquiryService.createQuoteDraftFromInquiry(id, user.id)
  }

  @ApiOperation({ summary: '在询盘指挥抽屉以站点品牌邮箱发送回复（支持合并正式发报价或重发已冻结报价）' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_UPDATE)
  @OperateLog('询盘管理', '单屏品牌邮箱回复')
  @Post('inquiries/:id/reply-mail')
  async replyInquiryMail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryReplyMailDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryReplyMailResultVo> {
    return this.inquiryService.replyInquiryMail(id, dto, user.id)
  }

  @ApiOperation({ summary: '为公共邮箱个人买家或历史导入询盘显式/幂等补建关联客户、联系人与商机' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_UPDATE)
  @OperateLog('询盘管理', '补建关联客户档案')
  @Post('inquiries/:id/ensure-account')
  async ensureAccountForInquiry(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: InquiryEnsureAccountDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InquiryEnsureAccountResultVo> {
    return this.inquiryService.ensureAccountForInquiry(id, user.id, dto)
  }

  @ApiOperation({ summary: '查看匹配歧义/跨站撞单审核队列' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_ASSIGN)
  @Get('match-reviews')
  async listMatchReviews(
    @Query() dto: MatchReviewPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<MatchReviewVo>> {
    return this.inquiryService.listMatchReviews(dto, user.id)
  }

  @ApiOperation({ summary: '裁决匹配歧义或跨站撞单争议' })
  @RequirePermissions(CRM_PERMISSION_CODES.INQUIRY_ASSIGN)
  @OperateLog('询盘管理', '裁决匹配争议')
  @Post('match-reviews/:id/resolve')
  async resolveMatchReview(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ResolveMatchReviewDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MatchReviewVo> {
    return this.inquiryService.resolveMatchReview(id, dto, user.id)
  }
}
