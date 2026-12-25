/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 站点商品外链 DTO
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator'

import { PIM_EXTERNAL_LINK_KIND } from '../../pim.constants'
import type { PimExternalLinkKind } from '../../pim.constants'

export class SaveExternalLinkDto {
  @ApiProperty({ description: '所属站点 ID' })
  @IsUUID('all')
  siteId: string

  @ApiProperty({ description: '关联产品 ID' })
  @IsUUID('all')
  productId: string

  @ApiPropertyOptional({ description: '关联 SKU ID（可选）' })
  @IsOptional()
  @IsUUID('all')
  skuId?: string | null

  @ApiProperty({ description: '外站平台名（如 alibaba）' })
  @IsString()
  @MaxLength(64)
  platform: string

  @ApiProperty({ description: '外链类型', enum: Object.values(PIM_EXTERNAL_LINK_KIND) })
  @IsIn(Object.values(PIM_EXTERNAL_LINK_KIND))
  kind: PimExternalLinkKind

  @ApiProperty({ description: '外站 HTTPS 地址（须命中站点信任域名白名单）' })
  @IsString()
  @MaxLength(1000)
  url: string

  @ApiPropertyOptional({ description: '是否启用', default: false })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  enabled?: boolean

  @ApiPropertyOptional({ description: '展示顺序', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sort?: number
}

export class QueryExternalLinkDto {
  @ApiProperty({ description: '所属站点 ID' })
  @IsUUID('all')
  siteId: string

  @ApiPropertyOptional({ description: '按产品过滤' })
  @IsOptional()
  @IsUUID('all')
  productId?: string
}
