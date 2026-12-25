/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 批量建站控制器：提供幂等建站创建、批次详情查询与失败项续跑接口
 */
import { Body, Controller, Get, Param, Post } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CMS_PERMISSION_CODES } from '../permissions'
import { CreateProvisionBatchDto, RetryProvisionFailedDto } from './dto/provision.dto'
import type { ProvisionBatchVo } from './dto/provision.dto'
import { CmsProvisionService } from './provision.service'

@ApiTags('站群管理-批量建站')
@Controller('cms/provision-batches')
export class CmsProvisionController {
  constructor(private readonly provisionService: CmsProvisionService) {}

  @ApiOperation({ summary: '幂等批量建站（按 clientBatchKey 幂等返回）' })
  @OperateLog('站群管理', '批量创建独立站')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_CREATE)
  @Post()
  async createBatch(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateProvisionBatchDto,
  ): Promise<ProvisionBatchVo> {
    return this.provisionService.createBatch(dto, user.id)
  }

  @ApiOperation({ summary: '查询批量建站批次及各站明细' })
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_QUERY)
  @Get(':id')
  async getById(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<ProvisionBatchVo> {
    return this.provisionService.getById(id, user.id)
  }

  @ApiOperation({ summary: '仅重试批量建站中的失败站点' })
  @OperateLog('站群管理', '重试批量建站失败项')
  @RequirePermissions(CMS_PERMISSION_CODES.SITE_CREATE)
  @Post(':id/retry-failed')
  async retryFailed(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RetryProvisionFailedDto,
  ): Promise<ProvisionBatchVo> {
    return this.provisionService.retryFailed(id, dto, user.id)
  }
}
