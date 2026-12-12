/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 员工离职交接控制器：提供一键交接与交接明细查询接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import { ExecuteHandoverDto } from './dto/routing.dto'
import type { HandoverBatchVo } from './dto/routing.dto'
import { CrmHandoverService } from './handover.service'

@ApiTags('CRM-离职交接')
@ApiBearerAuth()
@Controller('crm/handovers')
export class CrmHandoverController {
  constructor(private readonly handoverService: CrmHandoverService) {}

  @ApiOperation({ summary: '执行员工离职交接（单事务停用账号并转移名下资产与邮件访问权）' })
  @RequirePermissions(CRM_PERMISSION_CODES.HANDOVER_EXECUTE)
  @OperateLog('离职交接', '执行员工离职交接')
  @Post()
  async executeHandover(
    @Body() dto: ExecuteHandoverDto,
    @CurrentUser() user: AuthUser,
  ): Promise<HandoverBatchVo> {
    return this.handoverService.executeHandover(dto, user.id)
  }

  @ApiOperation({ summary: '查询离职交接批次与逐项执行明细' })
  @RequirePermissions(CRM_PERMISSION_CODES.HANDOVER_EXECUTE)
  @Get(':id')
  async getHandoverDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<HandoverBatchVo> {
    return this.handoverService.getHandoverDetail(id)
  }
}
