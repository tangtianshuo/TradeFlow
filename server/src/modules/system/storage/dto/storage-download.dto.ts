/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 私有存储受控下载请求 DTO
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'

export class StorageDownloadQueryDto {
  @ApiProperty({ description: '存储对象键，须以 private/ 开头' })
  @IsString({ message: '存储键必须为字符串' })
  @IsNotEmpty({ message: '存储键不能为空' })
  @MaxLength(500, { message: '存储键长度不能超过 500' })
  key: string

  @ApiPropertyOptional({ description: '响应处置方式', enum: ['inline', 'attachment'], default: 'attachment' })
  @IsOptional()
  @IsIn(['inline', 'attachment'], { message: 'disposition 仅支持 inline 或 attachment' })
  disposition?: 'inline' | 'attachment'

  @ApiPropertyOptional({ description: '自定义下载文件名' })
  @IsOptional()
  @IsString({ message: '文件名必须为字符串' })
  @MaxLength(200, { message: '文件名长度不能超过 200' })
  filename?: string

  @ApiPropertyOptional({ description: '下载模式', enum: ['stream', 'presigned'], default: 'stream' })
  @IsOptional()
  @IsIn(['stream', 'presigned'], { message: 'mode 仅支持 stream 或 presigned' })
  mode?: 'stream' | 'presigned'
}
