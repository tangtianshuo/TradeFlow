/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 站点单人直通与 AI 协同投产策略控制器：四维就绪度联检、单站策略保存与 AI 外贸跟单专员一键初始化
 */
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import {
  BootstrapAiWorkerDto,
  SiteIntakePolicyUpsertDto,
} from './dto/intake-policy.dto'
import type {
  BootstrapAiWorkerResultVo,
  SiteIntakePolicyVo,
} from './dto/intake-policy.dto'
import { CrmIntakePolicyService } from './intake-policy.service'
import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'

@ApiTags('CRM-单人与AI投产策略')
@ApiBearerAuth()
@Controller('crm')
export class CrmIntakePolicyController {
  constructor(private readonly intakePolicyService: CrmIntakePolicyService) {}

  @ApiOperation({ summary: '获取各独立站单人直通 + AI 预审策略及四维投产就绪度联检报告' })
  @RequirePermissions(CRM_PERMISSION_CODES.ROUTING_MANAGE)
  @Get('intake-policies')
  async listPolicies(@CurrentUser() user: AuthUser): Promise<SiteIntakePolicyVo[]> {
    return this.intakePolicyService.listPolicies(user.id)
  }

  @ApiOperation({ summary: '保存单站直通负责人、AI 外贸跟单专员与买家自动回执模板配置' })
  @RequirePermissions(CRM_PERMISSION_CODES.ROUTING_MANAGE)
  @OperateLog('投产配置', '保存站点受理与AI协同策略')
  @Put('intake-policies/:siteId')
  async upsertPolicy(
    @Param('siteId', new ParseUUIDPipe({ version: '4' })) siteId: string,
    @Body() dto: SiteIntakePolicyUpsertDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteIntakePolicyVo> {
    return this.intakePolicyService.upsertPolicy(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '为当前主理人一键幂等初始化/补齐「AI 外贸跟单专员」员工卡与内置跟单技能' })
  @RequirePermissions(CRM_PERMISSION_CODES.ROUTING_MANAGE)
  @OperateLog('投产配置', '一键初始化AI外贸跟单专员')
  @Post('intake-policies/bootstrap-ai-worker')
  async bootstrapAiWorker(
    @Body() dto: BootstrapAiWorkerDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BootstrapAiWorkerResultVo> {
    return this.intakePolicyService.bootstrapAiWorker(dto, user.id)
  }
}
