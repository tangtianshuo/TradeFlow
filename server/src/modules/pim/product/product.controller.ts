/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品主档（SPU）控制器：提供分页、详情（含 SKU 列表）及增改删接口
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import { ProductCreateDto, ProductPageDto, ProductUpdateDto } from './dto/product.dto'
import type { ProductDetailVo, ProductVo } from './dto/product.dto'
import { PimProductService } from './product.service'

@ApiTags('商品中心-产品')
@Controller('pim/products')
export class PimProductController {
  constructor(private readonly productService: PimProductService) {}

  @ApiOperation({ summary: '分页查询产品主档' })
  @RequirePermissions(PIM_PERMISSION_CODES.PRODUCT_QUERY)
  @Get()
  async getPage(@Query() dto: ProductPageDto): Promise<PageResult<ProductVo>> {
    return this.productService.getPage(dto)
  }

  @ApiOperation({ summary: '查询产品详情（附下属 SKU 列表）' })
  @RequirePermissions(PIM_PERMISSION_CODES.PRODUCT_QUERY)
  @Get(':id')
  async getDetail(@Param('id') id: string): Promise<ProductDetailVo> {
    return this.productService.getDetail(id)
  }

  @ApiOperation({ summary: '创建产品主档' })
  @OperateLog('商品中心', '新增产品')
  @RequirePermissions(PIM_PERMISSION_CODES.PRODUCT_CREATE)
  @Post()
  async create(@Body() dto: ProductCreateDto): Promise<string> {
    return this.productService.create(dto)
  }

  @ApiOperation({ summary: '更新产品主档' })
  @OperateLog('商品中心', '修改产品')
  @RequirePermissions(PIM_PERMISSION_CODES.PRODUCT_UPDATE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: ProductUpdateDto): Promise<void> {
    await this.productService.update(id, dto)
  }

  @ApiOperation({ summary: '软删产品主档' })
  @OperateLog('商品中心', '删除产品')
  @RequirePermissions(PIM_PERMISSION_CODES.PRODUCT_DELETE)
  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    await this.productService.remove(id)
  }
}
