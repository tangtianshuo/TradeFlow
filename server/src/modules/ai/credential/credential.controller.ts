/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 凭据控制器：分页、录入、更新与删除（不挂 @OperateLog：凭据明文不进操作日志表）
 */
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiCredentialService } from './credential.service'
import { CredentialCreateDto, CredentialPageDto, CredentialUpdateDto } from './dto/credential.dto'
import type { CredentialVo } from './dto/credential.dto'

@ApiTags('AI员工-凭据')
@Controller('ai/credentials')
export class AiCredentialController {
  constructor(private readonly credentialService: AiCredentialService) {}

  @ApiOperation({ summary: '分页查询凭据（仅元数据）' })
  @RequirePermissions(AI_PERMISSION_CODES.CREDENTIAL_MANAGE)
  @Get()
  async getPage(@Query() dto: CredentialPageDto): Promise<PageResult<CredentialVo>> {
    return this.credentialService.getPage(dto)
  }

  @ApiOperation({ summary: '录入凭据（加密落库）' })
  @RequirePermissions(AI_PERMISSION_CODES.CREDENTIAL_MANAGE)
  @Post()
  async create(@Body() dto: CredentialCreateDto): Promise<string> {
    return this.credentialService.create(dto)
  }

  @ApiOperation({ summary: '更新凭据载荷（全量覆盖）' })
  @RequirePermissions(AI_PERMISSION_CODES.CREDENTIAL_MANAGE)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: CredentialUpdateDto): Promise<void> {
    await this.credentialService.update(id, dto)
  }

  @ApiOperation({ summary: '删除凭据' })
  @RequirePermissions(AI_PERMISSION_CODES.CREDENTIAL_MANAGE)
  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    await this.credentialService.remove(id)
  }
}
