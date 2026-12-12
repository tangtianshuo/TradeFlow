/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点预览与发布控制器：提供预览令牌签发/撤销、发布前联检、发布冻结与版本回滚接口
 */
import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import {
  CreatePreviewTokenDto,
  PublishPrecheckDto,
  PublishSiteDto,
  RollbackSiteDto,
} from './dto/publish.dto'
import type {
  PreviewTokenVo,
  PublishPrecheckResultVo,
  PublishReleaseVo,
  PublishTriggerResultVo,
} from './dto/publish.dto'
import { CmsPublishService } from './publish.service'

@ApiTags('站群管理-预览与发布')
@Controller('cms')
export class CmsPublishController {
  constructor(private readonly publishService: CmsPublishService) {}

  @ApiOperation({ summary: '生成站点草稿预览令牌' })
  @OperateLog('站群管理', '生成草稿预览令牌')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_PREVIEW)
  @Post('sites/:siteId/preview-tokens')
  async createPreviewToken(
    @Param('siteId') siteId: string,
    @Body() dto: CreatePreviewTokenDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PreviewTokenVo> {
    return this.publishService.createPreviewToken(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '手动撤销草稿预览令牌' })
  @OperateLog('站群管理', '撤销草稿预览令牌')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_PREVIEW)
  @Delete('preview-tokens/:tokenId')
  async revokePreviewToken(
    @Param('tokenId') tokenId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ revoked: true }> {
    return this.publishService.revokePreviewToken(tokenId, user.id)
  }

  @ApiOperation({ summary: '执行发布前联检并返回逐项结果' })
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_PUBLISH)
  @Post('sites/:siteId/publish/precheck')
  async precheck(
    @Param('siteId') siteId: string,
    @Body() dto: PublishPrecheckDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PublishPrecheckResultVo> {
    return this.publishService.precheck(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '冻结整站不可变快照并入队发布' })
  @OperateLog('站群管理', '发布独立站')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_PUBLISH)
  @Post('sites/:siteId/publish')
  async publish(
    @Param('siteId') siteId: string,
    @Body() dto: PublishSiteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PublishTriggerResultVo> {
    return this.publishService.publish(siteId, dto, user.id)
  }

  @ApiOperation({ summary: '查看站点发布版本历史' })
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_QUERY)
  @Get('sites/:siteId/releases')
  async listReleases(
    @Param('siteId') siteId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<PublishReleaseVo[]> {
    return this.publishService.listReleases(siteId, user.id)
  }

  @ApiOperation({ summary: '一键回滚至指定历史发布版本' })
  @OperateLog('站群管理', '回滚独立站版本')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_PUBLISH)
  @Post('sites/:siteId/releases/:releaseId/rollback')
  async rollback(
    @Param('siteId') siteId: string,
    @Param('releaseId') releaseId: string,
    @Body() dto: RollbackSiteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PublishTriggerResultVo> {
    return this.publishService.rollback(siteId, releaseId, dto, user.id)
  }
}
