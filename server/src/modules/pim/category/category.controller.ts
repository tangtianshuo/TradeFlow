/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品类目控制器：提供类目树查询与类目增改删接口
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import { PimCategoryService } from './category.service'
import { CategoryCreateDto, CategoryTreeQueryDto, CategoryUpdateDto } from './dto/category.dto'
import type { CategoryTreeNodeVo } from './dto/category.dto'

@ApiTags('商品中心-类目')
@Controller('pim/categories')
export class PimCategoryController {
  constructor(private readonly categoryService: PimCategoryService) {}

  @ApiOperation({ summary: '获取产品类目树' })
  @RequirePermissions(PIM_PERMISSION_CODES.CATEGORY_QUERY)
  @Get('tree')
  async getTree(@Query() query: CategoryTreeQueryDto): Promise<CategoryTreeNodeVo[]> {
    return this.categoryService.getTree(query)
  }

  @ApiOperation({ summary: '新增产品类目' })
  @OperateLog('商品中心', '新增类目')
  @RequirePermissions(PIM_PERMISSION_CODES.CATEGORY_CREATE)
  @Post()
  async create(@Body() dto: CategoryCreateDto): Promise<string> {
    return this.categoryService.create(dto)
  }

  @ApiOperation({ summary: '更新产品类目（含防成环校验）' })
  @OperateLog('商品中心', '修改类目')
  @RequirePermissions(PIM_PERMISSION_CODES.CATEGORY_UPDATE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: CategoryUpdateDto): Promise<void> {
    await this.categoryService.update(id, dto)
  }

  @ApiOperation({ summary: '删除产品类目（有子类目或挂产品禁删）' })
  @OperateLog('商品中心', '删除类目')
  @RequirePermissions(PIM_PERMISSION_CODES.CATEGORY_DELETE)
  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    await this.categoryService.remove(id)
  }
}
