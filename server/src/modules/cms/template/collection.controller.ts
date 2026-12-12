/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 产品集合控制器：提供产品集合查询、创建与更新接口
 */
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import { CmsCollectionService } from './collection.service'
import {
  CollectionCreateDto,
  CollectionPageDto,
  CollectionUpdateDto,
} from './dto/collection.dto'
import type { CollectionVo } from './dto/collection.dto'

@ApiTags('站群管理-产品集合')
@Controller('cms/collections')
export class CmsCollectionController {
  constructor(private readonly collectionService: CmsCollectionService) {}

  @ApiOperation({ summary: '分页查询产品集合' })
  @RequirePermissions(CMS_PERMISSION_CODES.COLLECTION_QUERY)
  @Get()
  async getPage(@Query() dto: CollectionPageDto): Promise<PageResult<CollectionVo>> {
    return this.collectionService.getPage(dto)
  }

  @ApiOperation({ summary: '获取产品集合详情与匹配产品' })
  @RequirePermissions(CMS_PERMISSION_CODES.COLLECTION_QUERY)
  @Get(':id')
  async getById(@Param('id') id: string): Promise<CollectionVo> {
    return this.collectionService.getById(id)
  }

  @ApiOperation({ summary: '新增产品集合' })
  @OperateLog('站群管理', '新增产品集合')
  @RequirePermissions(CMS_PERMISSION_CODES.COLLECTION_CREATE)
  @Post()
  async create(@Body() dto: CollectionCreateDto): Promise<CollectionVo> {
    return this.collectionService.create(dto)
  }

  @ApiOperation({ summary: '修改产品集合' })
  @OperateLog('站群管理', '修改产品集合')
  @RequirePermissions(CMS_PERMISSION_CODES.COLLECTION_UPDATE)
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: CollectionUpdateDto,
  ): Promise<CollectionVo> {
    return this.collectionService.update(id, dto)
  }
}
