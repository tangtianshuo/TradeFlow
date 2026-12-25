/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 统一素材资产与实体素材排序控制器
 */
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  UploadedFile as UploadedFileDecorator,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { SkipSignature } from '../../../common/signature/decorators/skip-signature.decorator'
import { RequirePermissions } from '../../system/permissions'
import type { PimEntityMediaEntity } from '../entities/pim-entity-media.entity'
import type { PimMediaAssetEntity } from '../entities/pim-media-asset.entity'
import { PIM_PERMISSION_CODES } from '../permissions'
import {
  BindEntityMediaDto,
  CreateMediaAssetDto,
  QueryEntityMediaDto,
  QueryMediaAssetDto,
  UploadMediaAssetDto,
} from './dto/media-asset.dto'
import type { UploadedMediaFile } from './dto/media-asset.dto'
import { PimMediaAssetService } from './media-asset.service'

const MAX_MEDIA_UPLOAD_BYTES = 20 * 1024 * 1024

@ApiTags('商品中心-素材资产')
@Controller('pim/media-assets')
export class PimMediaAssetController {
  constructor(private readonly mediaAssetService: PimMediaAssetService) {}

  @ApiOperation({ summary: '分页查询站点或中央公共素材资产' })
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_QUERY)
  @Get()
  async getPage(
    @CurrentUser() user: AuthUser,
    @Query() dto: QueryMediaAssetDto,
  ): Promise<PageResult<PimMediaAssetEntity>> {
    return this.mediaAssetService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '登记素材资产（支持 SHA-256 与旧站公开路径映射）' })
  @OperateLog('商品中心', '登记素材资产')
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_MANAGE)
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateMediaAssetDto,
  ): Promise<PimMediaAssetEntity> {
    return this.mediaAssetService.create(dto, user.id)
  }

  @ApiOperation({ summary: '直传图片/PDF 文件至对象存储并按 SHA-256 登记素材资产' })
  @ApiConsumes('multipart/form-data')
  @OperateLog('商品中心', '上传素材资产')
  @SkipSignature()
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_MANAGE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_MEDIA_UPLOAD_BYTES } }))
  @Post('upload')
  async upload(
    @CurrentUser() user: AuthUser,
    @UploadedFileDecorator() file: UploadedMediaFile | undefined,
    @Body() dto: UploadMediaAssetDto,
  ): Promise<PimMediaAssetEntity> {
    return this.mediaAssetService.upload(file, dto, user.id)
  }

  @ApiOperation({ summary: '查询实体已绑定的有序素材列表' })
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_QUERY)
  @Get('bindings')
  async listEntityMedia(
    @CurrentUser() user: AuthUser,
    @Query() dto: QueryEntityMediaDto,
  ): Promise<PimMediaAssetEntity[]> {
    return this.mediaAssetService.listEntityMedia(dto, user.id)
  }

  @ApiOperation({ summary: '绑定并排序实体的图集/封面/PDF 文档' })
  @OperateLog('商品中心', '绑定实体有序素材')
  @RequirePermissions(PIM_PERMISSION_CODES.MEDIA_MANAGE)
  @Put('bindings')
  async bindEntityMedia(
    @CurrentUser() user: AuthUser,
    @Body() dto: BindEntityMediaDto,
  ): Promise<PimEntityMediaEntity[]> {
    return this.mediaAssetService.bindEntityMedia(dto, user.id)
  }
}
