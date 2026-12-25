/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点商品外链管理控制器：读取站点 trustedDomains 白名单后委托 PimExternalLinkService 校验入库
 */
import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { businessError } from '../../../common/exceptions/business-error'
import type { PimSiteExternalLinkEntity } from '../../pim/entities/pim-site-external-link.entity'
import {
  QueryExternalLinkDto,
  SaveExternalLinkDto,
} from '../../pim/external-link/dto/external-link.dto'
import { PimExternalLinkService } from '../../pim/external-link/external-link.service'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { RequirePermissions } from '../../system/permissions'
import { CmsSiteEntity } from '../entities/cms-site.entity'
import { CmsErrorCode } from '../error-codes'

@ApiTags('站群管理-站点商品外链')
@Controller('cms/site-external-links')
export class CmsSiteExternalLinkController {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    private readonly externalLinkService: PimExternalLinkService,
  ) {}

  @ApiOperation({ summary: '按站点查询商品外链列表' })
  @RequirePermissions(PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY)
  @Get()
  async list(
    @CurrentUser() user: AuthUser,
    @Query() dto: QueryExternalLinkDto,
  ): Promise<PimSiteExternalLinkEntity[]> {
    return this.externalLinkService.list(dto, user.id)
  }

  @ApiOperation({ summary: '新增站点商品外链（校验站点 trustedDomains 白名单）' })
  @OperateLog('站群管理', '新增站点商品外链')
  @RequirePermissions(PIM_PERMISSION_CODES.EXTERNAL_LINK_MANAGE)
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveExternalLinkDto,
  ): Promise<PimSiteExternalLinkEntity> {
    const site = await this.siteRepository.findOne({ where: { id: dto.siteId } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }
    const trustedDomains = Array.isArray(site.siteConfig?.trustedDomains)
      ? site.siteConfig.trustedDomains
      : []
    return this.externalLinkService.create(dto, trustedDomains, user.id)
  }

  @ApiOperation({ summary: '删除站点商品外链' })
  @OperateLog('站群管理', '删除站点商品外链')
  @RequirePermissions(PIM_PERMISSION_CODES.EXTERNAL_LINK_MANAGE)
  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ deleted: true }> {
    return this.externalLinkService.remove(id, user.id)
  }
}
