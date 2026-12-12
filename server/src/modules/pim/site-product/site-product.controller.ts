/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点上架与内容覆写控制器：提供站点商品查询、批量分配与覆写更新接口
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import {
  SiteProductBatchAssignDto,
  SiteProductPageDto,
  SiteProductUpdateDto,
} from './dto/site-product.dto'
import type { SiteProductBatchAssignResultVo, SiteProductVo } from './dto/site-product.dto'
import { PimSiteProductService } from './site-product.service'

@ApiTags('商品中心-站点上架')
@Controller('pim/site-products')
export class PimSiteProductController {
  constructor(private readonly siteProductService: PimSiteProductService) {}

  @ApiOperation({ summary: '按站点查询已上架/待上架产品与覆写信息' })
  @RequirePermissions(PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY)
  @Get()
  async getPage(
    @CurrentUser() user: AuthUser,
    @Query() dto: SiteProductPageDto,
  ): Promise<PageResult<SiteProductVo>> {
    return this.siteProductService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '批量将企业共享产品分配至指定站点' })
  @OperateLog('商品中心', '批量分配站点商品')
  @RequirePermissions(PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE)
  @Post('batch-assign')
  async batchAssign(
    @CurrentUser() user: AuthUser,
    @Body() dto: SiteProductBatchAssignDto,
  ): Promise<SiteProductBatchAssignResultVo> {
    return this.siteProductService.batchAssign(dto, user.id)
  }

  @ApiOperation({ summary: '更新站点商品覆写标题、卖点、详情、SEO、Slug 与上下架状态' })
  @OperateLog('商品中心', '更新站点商品覆写')
  @RequirePermissions(PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE)
  @Put(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SiteProductUpdateDto,
  ): Promise<SiteProductVo> {
    return this.siteProductService.update(id, dto, user.id)
  }
}
