/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点独立分类树与商品分类绑定控制器
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { PIM_PERMISSION_CODES } from '../../pim/permissions'
import { RequirePermissions } from '../../system/permissions'
import type { CmsSiteCategoryEntity } from '../entities/cms-site-category.entity'
import type { CmsSiteProductCategoryEntity } from '../entities/cms-site-product-category.entity'
import { CMS_PERMISSION_CODES } from '../permissions'
import {
  BindSiteProductCategoriesDto,
  CreateSiteCategoryDto,
  UpdateSiteCategoryDto,
} from './dto/site-category.dto'
import { CmsSiteCategoryService } from './site-category.service'

@ApiTags('站群管理-站点分类')
@Controller('cms/site-categories')
export class CmsSiteCategoryController {
  constructor(private readonly siteCategoryService: CmsSiteCategoryService) {}

  @ApiOperation({ summary: '按站点查询分类树列表' })
  @RequirePermissions(
    CMS_PERMISSION_CODES.CATEGORY_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE,
  )
  @Get()
  async listBySite(
    @CurrentUser() user: AuthUser,
    @Query('siteId') siteId: string,
  ): Promise<CmsSiteCategoryEntity[]> {
    return this.siteCategoryService.listBySite(siteId, user.id)
  }

  @ApiOperation({ summary: '新增站点分类' })
  @OperateLog('站群管理', '新增站点分类')
  @RequirePermissions(CMS_PERMISSION_CODES.CATEGORY_MANAGE)
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSiteCategoryDto,
  ): Promise<CmsSiteCategoryEntity> {
    return this.siteCategoryService.create(dto, user.id)
  }

  @ApiOperation({ summary: '更新站点分类' })
  @OperateLog('站群管理', '更新站点分类')
  @RequirePermissions(CMS_PERMISSION_CODES.CATEGORY_MANAGE)
  @Put(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateSiteCategoryDto,
  ): Promise<CmsSiteCategoryEntity> {
    return this.siteCategoryService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '删除站点分类（有子分类或已关联商品时拦截）' })
  @OperateLog('站群管理', '删除站点分类')
  @RequirePermissions(CMS_PERMISSION_CODES.CATEGORY_MANAGE)
  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<{ deleted: true }> {
    return this.siteCategoryService.remove(id, user.id)
  }

  @ApiOperation({ summary: '查询站点上架商品当前已绑定的分类 ID 列表' })
  @RequirePermissions(
    CMS_PERMISSION_CODES.CATEGORY_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_QUERY,
    PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE,
  )
  @Get('bindings/product')
  async listProductCategoryIds(
    @CurrentUser() user: AuthUser,
    @Query('siteId') siteId: string,
    @Query('siteProductId') siteProductId: string,
  ): Promise<string[]> {
    return this.siteCategoryService.listProductCategoryIds(siteId, siteProductId, user.id)
  }

  @ApiOperation({ summary: '绑定站点上架商品的分类列表' })
  @OperateLog('站群管理', '绑定站点商品分类')
  @RequirePermissions(
    CMS_PERMISSION_CODES.CATEGORY_MANAGE,
    PIM_PERMISSION_CODES.SITE_PRODUCT_UPDATE,
  )
  @Put('bindings/product')
  async bindProductCategories(
    @CurrentUser() user: AuthUser,
    @Body() dto: BindSiteProductCategoriesDto,
  ): Promise<CmsSiteProductCategoryEntity[]> {
    return this.siteCategoryService.bindProductCategories(dto, user.id)
  }
}
