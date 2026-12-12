/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: AI 模型配置与文案草稿管理端控制器
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES } from '../permissions'
import { GrowthAiDraftService } from './ai-draft.service'
import { GrowthAiProviderService } from './ai-provider.service'
import {
  AiDraftApplyDto,
  AiDraftEditDto,
  AiDraftGenerateDto,
  AiDraftPageDto,
  AiDraftRetryDto,
  AiProviderCreateDto,
  AiProviderPageDto,
  AiProviderUpdateDto,
} from './dto/ai.dto'
import type { AiDraftVo, AiProviderVo } from './dto/ai.dto'

@ApiTags('增长运营-AI模型与文案草稿')
@Controller('growth')
export class GrowthAiController {
  constructor(
    private readonly providerService: GrowthAiProviderService,
    private readonly draftService: GrowthAiDraftService,
  ) {}

  @ApiOperation({ summary: '分页查询 AI 模型配置（脱敏返回 API Key）' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_MANAGE)
  @Get('ai-providers')
  async getProviderPage(@Query() dto: AiProviderPageDto): Promise<PageResult<AiProviderVo>> {
    return this.providerService.getPage(dto)
  }

  @ApiOperation({ summary: '新增 AI 模型配置' })
  @OperateLog('增长运营', '新增AI模型配置')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_MANAGE)
  @Post('ai-providers')
  async createProvider(@Body() dto: AiProviderCreateDto): Promise<AiProviderVo> {
    return this.providerService.create(dto)
  }

  @ApiOperation({ summary: '更新 AI 模型配置' })
  @OperateLog('增长运营', '更新AI模型配置')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_MANAGE)
  @Put('ai-providers/:id')
  async updateProvider(
    @Param('id') id: string,
    @Body() dto: AiProviderUpdateDto,
  ): Promise<AiProviderVo> {
    return this.providerService.update(id, dto)
  }

  @ApiOperation({ summary: '分页查询 AI 文案草稿' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_QUERY)
  @Get('ai-drafts')
  async getDraftPage(
    @Query() dto: AiDraftPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<AiDraftVo>> {
    return this.draftService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '查询单个 AI 草稿详情与版本对比' })
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_QUERY)
  @Get('ai-drafts/:id')
  async getDraftById(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AiDraftVo> {
    return this.draftService.getById(id, user.id)
  }

  @ApiOperation({ summary: '发起 AI 文案草稿生成或创建纯人工草稿' })
  @OperateLog('增长运营', '发起AI草稿生成')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_GENERATE)
  @Post('ai-drafts/generate')
  async generateDraft(
    @Body() dto: AiDraftGenerateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AiDraftVo> {
    return this.draftService.generate(dto, user.id)
  }

  @ApiOperation({ summary: '重试失败的 AI 草稿生成任务' })
  @OperateLog('增长运营', '重试AI草稿生成')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_GENERATE)
  @Post('ai-drafts/:id/retry')
  async retryDraft(
    @Param('id') id: string,
    @Body() dto: AiDraftRetryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AiDraftVo> {
    return this.draftService.retry(id, dto, user.id)
  }

  @ApiOperation({ summary: '人工审校与降级编辑草稿正文' })
  @OperateLog('增长运营', '编辑AI草稿')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_EDIT)
  @Put('ai-drafts/:id')
  async editDraft(
    @Param('id') id: string,
    @Body() dto: AiDraftEditDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AiDraftVo> {
    return this.draftService.editDraft(id, dto, user.id)
  }

  @ApiOperation({ summary: '采纳草稿正文并回写到站点商品或页面区块' })
  @OperateLog('增长运营', '采纳发布AI草稿')
  @RequirePermissions(GROWTH_PERMISSION_CODES.AI_APPLY)
  @Post('ai-drafts/:id/apply')
  async applyDraft(
    @Param('id') id: string,
    @Body() dto: AiDraftApplyDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AiDraftVo> {
    return this.draftService.applyDraft(id, dto, user.id)
  }
}
