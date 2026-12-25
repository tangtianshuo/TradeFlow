/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 统一素材资产与有序实体素材关联 DTO
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator'

import { PageParamDto } from '../../../../common/dto/page.dto'
import { PIM_MEDIA_ENTITY_TYPE, PIM_MEDIA_ROLE } from '../../pim.constants'
import type { I18nText, PimMediaEntityType, PimMediaRole } from '../../pim.constants'

export class CreateMediaAssetDto {
  @ApiPropertyOptional({ description: '所属站点 ID（留空表示中央公共素材库）' })
  @IsOptional()
  @IsUUID('all')
  siteId?: string | null

  @ApiProperty({ description: '对象存储键' })
  @IsString()
  @MaxLength(400)
  storageKey: string

  @ApiProperty({ description: '文件 SHA-256 摘要' })
  @IsString()
  @MaxLength(64)
  sha256: string

  @ApiProperty({ description: 'MIME 类型' })
  @IsString()
  @MaxLength(100)
  mimeType: string

  @ApiPropertyOptional({ description: '文件大小（字节）' })
  @IsOptional()
  @IsString()
  fileSize?: string

  @ApiPropertyOptional({ description: '原始文件名' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  originalFilename?: string | null

  @ApiPropertyOptional({ description: '旧站公开路径（如 /api/media/file/xxx.jpg）' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  legacyPublicPath?: string | null

  @ApiPropertyOptional({ description: '双语 alt / 标题' })
  @IsOptional()
  @IsObject()
  altI18n?: I18nText

  @ApiPropertyOptional({ description: '是否允许公开访问', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isPublic?: boolean

  @ApiPropertyOptional({ description: '文档语种' })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string | null

  @ApiPropertyOptional({ description: '文档版本号' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  version?: string | null
}

export class QueryMediaAssetDto extends PageParamDto {
  @ApiPropertyOptional({ description: '所属站点 ID' })
  @IsOptional()
  @IsUUID('all')
  siteId?: string

  @ApiPropertyOptional({ description: '仅查公开素材' })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isPublic?: boolean
}

export class BindEntityMediaDto {
  @ApiProperty({ description: '实体类型', enum: Object.values(PIM_MEDIA_ENTITY_TYPE) })
  @IsIn(Object.values(PIM_MEDIA_ENTITY_TYPE))
  entityType: PimMediaEntityType

  @ApiProperty({ description: '实体 ID' })
  @IsUUID('all')
  entityId: string

  @ApiProperty({ description: '素材角色', enum: Object.values(PIM_MEDIA_ROLE) })
  @IsIn(Object.values(PIM_MEDIA_ROLE))
  mediaRole: PimMediaRole

  @ApiProperty({ description: '按展示顺序排列的素材资产 ID 列表', type: [String] })
  @IsArray()
  @IsUUID('all', { each: true })
  assetIds: string[]

  @ApiPropertyOptional({ description: '若为站点级实体，传入目标站点 ID 校验跨站素材隔离' })
  @IsOptional()
  @IsUUID('all')
  siteId?: string
}

export interface UploadedMediaFile {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

export class UploadMediaAssetDto {
  @ApiPropertyOptional({ description: '所属站点 ID（留空表示中央公共素材库）' })
  @IsOptional()
  @IsUUID('all')
  siteId?: string

  @ApiPropertyOptional({ description: '是否允许公开访问（FormData 传 "true" / "false"）' })
  @IsOptional()
  @IsString()
  isPublic?: string

  @ApiPropertyOptional({ description: '英文 alt / 标题' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  altEn?: string

  @ApiPropertyOptional({ description: '中文 alt / 标题' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  altZh?: string

  @ApiPropertyOptional({ description: '文档语种' })
  @IsOptional()
  @IsString()
  @MaxLength(16)
  locale?: string

  @ApiPropertyOptional({ description: '文档版本号' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  version?: string
}

export class QueryEntityMediaDto {
  @ApiProperty({ description: '实体类型', enum: Object.values(PIM_MEDIA_ENTITY_TYPE) })
  @IsIn(Object.values(PIM_MEDIA_ENTITY_TYPE))
  entityType: PimMediaEntityType

  @ApiProperty({ description: '实体 ID' })
  @IsUUID('all')
  entityId: string

  @ApiProperty({ description: '素材角色', enum: Object.values(PIM_MEDIA_ROLE) })
  @IsIn(Object.values(PIM_MEDIA_ROLE))
  mediaRole: PimMediaRole

  @ApiPropertyOptional({ description: '站点级校验可选站点 ID' })
  @IsOptional()
  @IsUUID('all')
  siteId?: string
}
