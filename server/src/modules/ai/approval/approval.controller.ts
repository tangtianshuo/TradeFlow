/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 审批控制器：待审列表与决议接口
 */
import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { AI_PERMISSION_CODES } from '../permissions'
import { AiApprovalService } from './approval.service'
import { ApprovalHandleDto, ApprovalPageDto } from './dto/approval.dto'
import type { ApprovalVo } from './dto/approval.dto'

@ApiTags('AI员工-审批')
@Controller('ai/approvals')
export class AiApprovalController {
  constructor(private readonly approvalService: AiApprovalService) {}

  @ApiOperation({ summary: '分页查询审批单（默认待审）' })
  @RequirePermissions(AI_PERMISSION_CODES.APPROVAL_QUERY)
  @Get()
  async getPage(@Query() dto: ApprovalPageDto, @CurrentUser() user: AuthUser): Promise<PageResult<ApprovalVo>> {
    return this.approvalService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '决议审批（批准 / 拒绝）' })
  @OperateLog('AI员工', '审批决议')
  @RequirePermissions(AI_PERMISSION_CODES.APPROVAL_HANDLE)
  @Post(':id/handle')
  async handle(
    @Param('id') id: string,
    @Body() dto: ApprovalHandleDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.approvalService.handle(id, dto, user.id)
  }
}
