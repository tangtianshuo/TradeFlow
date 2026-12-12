/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点模板控制器：提供模板 CRUD、变更影响范围预览与批量站点同步接口
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import {
  TemplateCreateDto,
  TemplatePageDto,
  TemplateSyncSitesDto,
  TemplateUpdateDto,
} from './dto/template.dto'
import type {
  TemplateImpactPreviewVo,
  TemplateSyncResultVo,
  TemplateVo,
} from './dto/template.dto'
import { CmsTemplateService } from './template.service'

@ApiTags('站群管理-站点模板')
@Controller('cms/templates')
export class CmsTemplateController {
  constructor(private readonly templateService: CmsTemplateService) {}

  @ApiOperation({ summary: '分页查询站点模板' })
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_QUERY)
  @Get()
  async getPage(@Query() dto: TemplatePageDto): Promise<PageResult<TemplateVo>> {
    return this.templateService.getPage(dto)
  }

  @ApiOperation({ summary: '查询模板变更对各关联站点的影响范围' })
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_QUERY)
  @Get(':id/impact-preview')
  async impactPreview(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<TemplateImpactPreviewVo> {
    return this.templateService.impactPreview(id, user.id)
  }

  @ApiOperation({ summary: '获取站点模板详情' })
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_QUERY)
  @Get(':id')
  async getById(@Param('id') id: string): Promise<TemplateVo> {
    return this.templateService.getById(id)
  }

  @ApiOperation({ summary: '新增站点模板' })
  @OperateLog('站群管理', '新增站点模板')
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_CREATE)
  @Post()
  async create(@Body() dto: TemplateCreateDto): Promise<TemplateVo> {
    return this.templateService.create(dto)
  }

  @ApiOperation({ summary: '修改站点模板' })
  @OperateLog('站群管理', '修改站点模板')
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_UPDATE)
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: TemplateUpdateDto,
  ): Promise<TemplateVo> {
    return this.templateService.update(id, dto)
  }

  @ApiOperation({ summary: '向选定站点批量同步模板更新（默认保留覆写）' })
  @OperateLog('站群管理', '同步站点模板')
  @RequirePermissions(CMS_PERMISSION_CODES.TEMPLATE_UPDATE)
  @Post(':id/sync-sites')
  async syncSites(
    @Param('id') id: string,
    @Body() dto: TemplateSyncSitesDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TemplateSyncResultVo> {
    return this.templateService.syncSites(id, dto, user.id)
  }
}
