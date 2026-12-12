/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站内双语页面与区块控制器：提供页面列表、创建、更新与区块编排保存接口
 */
import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import { CreateSitePageDto, SavePageBlocksDto, UpdateSitePageDto } from './dto/page.dto'
import type { SitePageVo } from './dto/page.dto'
import { CmsPageService } from './page.service'

@ApiTags('站群管理-页面与区块')
@Controller('cms')
export class CmsPageController {
  constructor(private readonly pageService: CmsPageService) {}

  @ApiOperation({ summary: '查询指定站点的双语页面与区块列表' })
  @RequirePermissions(CMS_PERMISSION_CODES.PAGE_QUERY)
  @Get('sites/:siteId/pages')
  async listBySite(
    @Param('siteId') siteId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<SitePageVo[]> {
    return this.pageService.listBySite(siteId, user.id)
  }

  @ApiOperation({ summary: '在指定站点下创建双语页面' })
  @OperateLog('站群管理', '新增站点页面')
  @RequirePermissions(CMS_PERMISSION_CODES.PAGE_UPDATE)
  @Post('sites/:siteId/pages')
  async createPage(
    @Param('siteId') siteId: string,
    @Body() dto: CreateSitePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SitePageVo> {
    return this.pageService.createPage(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '更新站点页面元信息与 SEO 配置' })
  @OperateLog('站群管理', '更新站点页面')
  @RequirePermissions(CMS_PERMISSION_CODES.PAGE_UPDATE)
  @Put('pages/:pageId')
  async updatePage(
    @Param('pageId') pageId: string,
    @Body() dto: UpdateSitePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SitePageVo> {
    return this.pageService.updatePage(pageId, dto, user.id)
  }

  @ApiOperation({ summary: '保存页面区块编排与双语文案（标记 isOverridden=true）' })
  @OperateLog('站群管理', '保存页面区块')
  @RequirePermissions(CMS_PERMISSION_CODES.PAGE_UPDATE)
  @Put('pages/:pageId/blocks')
  async saveBlocks(
    @Param('pageId') pageId: string,
    @Body() dto: SavePageBlocksDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SitePageVo> {
    return this.pageService.saveBlocks(pageId, dto, user.id)
  }
}
