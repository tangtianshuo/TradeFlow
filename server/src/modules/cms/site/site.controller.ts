/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站与域名管理控制器：提供站群列表、运维总览、站点 CRUD、启停与域名绑定/探测接口
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import {
  SiteCreateDto,
  SiteDomainBindDto,
  SiteOverviewQueryDto,
  SitePageDto,
  SiteStatusUpdateDto,
  SiteUpdateDto,
} from './dto/site.dto'
import type {
  DomainVerifyEnqueueVo,
  SiteDomainVo,
  SiteOverviewResultVo,
  SiteVo,
} from './dto/site.dto'
import { CmsSiteService } from './site.service'

@ApiTags('站群管理-站点与域名')
@Controller('cms/sites')
export class CmsSiteController {
  constructor(private readonly siteService: CmsSiteService) {}

  @ApiOperation({ summary: '站群分页列表（受站点范围约束）' })
  @RequirePermissions(
    CMS_PERMISSION_CODES.SITE_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE,
  )
  @Get()
  async getPage(
    @Query() dto: SitePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<SiteVo>> {
    return this.siteService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '站群运维总览（含域名解析、TLS 证书临期与异常筛选）' })
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_QUERY)
  @Get('overview')
  async getOverview(
    @Query() dto: SiteOverviewQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteOverviewResultVo> {
    return this.siteService.getOverview(dto, user.id)
  }

  @ApiOperation({ summary: '查询单个独立站详情' })
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_QUERY)
  @Get(':id')
  async getById(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteVo> {
    return this.siteService.getById(id, user.id)
  }

  @ApiOperation({ summary: '创建独立站' })
  @OperateLog('站群管理', '新增独立站')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_CREATE)
  @Post()
  async create(@Body() dto: SiteCreateDto): Promise<SiteVo> {
    return this.siteService.create(dto)
  }

  @ApiOperation({ summary: '更新独立站品牌、语种、导航与 SEO 配置' })
  @OperateLog('站群管理', '更新独立站配置')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_UPDATE)
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: SiteUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteVo> {
    return this.siteService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '启用或停用独立站' })
  @OperateLog('站群管理', '变更站点状态')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_UPDATE)
  @Put(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: SiteStatusUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteVo> {
    return this.siteService.updateStatus(id, dto, user.id)
  }

  @ApiOperation({ summary: '绑定站点主域或别名域' })
  @OperateLog('站群管理', '绑定站点域名')
  @RequirePermissions(CMS_PERMISSION_CODES.DOMAIN_MANAGE)
  @Post(':id/domains')
  async bindDomain(
    @Param('id') id: string,
    @Body() dto: SiteDomainBindDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SiteDomainVo> {
    return this.siteService.bindDomain(id, dto, user.id)
  }

  @ApiOperation({ summary: '解绑站点域名' })
  @OperateLog('站群管理', '解绑站点域名')
  @RequirePermissions(CMS_PERMISSION_CODES.DOMAIN_MANAGE)
  @Delete(':id/domains/:domainId')
  async unbindDomain(
    @Param('id') id: string,
    @Param('domainId') domainId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ deleted: true }> {
    return this.siteService.unbindDomain(id, domainId, user.id)
  }

  @ApiOperation({ summary: '手动触发域名 DNS 与 TLS 证书探测' })
  @OperateLog('站群管理', '触发域名证书探测')
  @RequirePermissions(CMS_PERMISSION_CODES.DOMAIN_MANAGE)
  @Post(':id/domains/:domainId/verify')
  async verifyDomain(
    @Param('id') id: string,
    @Param('domainId') domainId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<DomainVerifyEnqueueVo> {
    return this.siteService.triggerDomainVerify(id, domainId, user.id)
  }
}
