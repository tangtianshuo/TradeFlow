/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: SKU 与不可变版本控制器：提供联合别名检索、编辑自动生版、改码、停用及版本快照还原接口
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { PIM_PERMISSION_CODES } from '../permissions'
import {
  SkuCreateDto,
  SkuPageDto,
  SkuRenameCodeDto,
  SkuUpdateDto,
  SkuUpdateStatusDto,
} from './dto/sku.dto'
import type { SkuDetailVo, SkuVersionVo, SkuVo } from './dto/sku.dto'
import { PimSkuService } from './sku.service'

@ApiTags('商品中心-SKU')
@Controller('pim/skus')
export class PimSkuController {
  constructor(private readonly skuService: PimSkuService) {}

  @ApiOperation({ summary: '分页检索 SKU（支持现行编码与历史别名联合匹配）' })
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_QUERY)
  @Get()
  async getPage(@Query() dto: SkuPageDto): Promise<PageResult<SkuVo>> {
    return this.skuService.getPage(dto)
  }

  @ApiOperation({ summary: '按 versionId 还原不可变 SKU 快照' })
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_QUERY)
  @Get('versions/:versionId')
  async getVersionSnapshot(@Param('versionId') versionId: string): Promise<SkuVersionVo> {
    return this.skuService.getVersionSnapshot(versionId)
  }

  @ApiOperation({ summary: '查询 SKU 详情' })
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_QUERY)
  @Get(':id')
  async getDetail(@Param('id') id: string): Promise<SkuDetailVo> {
    return this.skuService.getDetail(id)
  }

  @ApiOperation({ summary: '创建 SKU 并生成初始版本快照' })
  @OperateLog('商品中心', '新增 SKU')
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_CREATE)
  @Post()
  async create(@Body() dto: SkuCreateDto): Promise<string> {
    return this.skuService.create(dto)
  }

  @ApiOperation({ summary: '编辑 SKU（规格变更自动生成新不可变版本）' })
  @OperateLog('商品中心', '修改 SKU')
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_UPDATE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: SkuUpdateDto): Promise<void> {
    await this.skuService.update(id, dto)
  }

  @ApiOperation({ summary: 'SKU 改码（旧码留存历史别名并生成新快照）' })
  @OperateLog('商品中心', 'SKU 改码')
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_UPDATE)
  @Post(':id/rename-code')
  async renameCode(@Param('id') id: string, @Body() dto: SkuRenameCodeDto): Promise<void> {
    await this.skuService.renameCode(id, dto)
  }

  @ApiOperation({ summary: '更新 SKU 上架/停用状态' })
  @OperateLog('商品中心', '更新 SKU 状态')
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_UPDATE)
  @Put(':id/status')
  async updateStatus(@Param('id') id: string, @Body() dto: SkuUpdateStatusDto): Promise<void> {
    await this.skuService.updateStatus(id, dto)
  }

  @ApiOperation({ summary: '查询 SKU 不可变版本历史' })
  @RequirePermissions(PIM_PERMISSION_CODES.SKU_QUERY)
  @Get(':id/versions')
  async getVersions(@Param('id') id: string): Promise<SkuVersionVo[]> {
    return this.skuService.getVersions(id)
  }
}
