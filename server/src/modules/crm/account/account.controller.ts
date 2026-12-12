/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户档案控制器：提供分页检索、详情时间线、编辑与客户合并接口
 */
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../../system/permissions'
import { CRM_PERMISSION_CODES } from '../permissions'
import { CrmAccountService } from './account.service'
import {
  AccountMergeDto,
  AccountPageDto,
  AccountUpdateDto,
} from './dto/account.dto'
import type {
  AccountDetailVo,
  AccountVo,
} from './dto/account.dto'

@ApiTags('CRM-客户主档')
@ApiBearerAuth()
@Controller('crm/accounts')
export class CrmAccountController {
  constructor(private readonly accountService: CrmAccountService) {}

  @ApiOperation({ summary: '分页查询客户档案列表' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_QUERY)
  @Get()
  async getPage(
    @Query() dto: AccountPageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PageResult<AccountVo>> {
    return this.accountService.getPage(dto, user.id)
  }

  @ApiOperation({ summary: '获取客户档案详情与完整时间线' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_QUERY)
  @Get(':id')
  async getDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AccountDetailVo> {
    return this.accountService.getDetail(id, user.id)
  }

  @ApiOperation({ summary: '更新客户档案信息' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_UPDATE)
  @OperateLog('客户管理', '编辑客户档案')
  @Put(':id')
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AccountUpdateDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AccountVo> {
    return this.accountService.update(id, dto, user.id)
  }

  @ApiOperation({ summary: '合并重复客户档案并保留审计轨迹' })
  @RequirePermissions(CRM_PERMISSION_CODES.ACCOUNT_MERGE)
  @OperateLog('客户管理', '合并客户档案')
  @Post('merge')
  async mergeAccounts(
    @Body() dto: AccountMergeDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AccountVo> {
    return this.accountService.mergeAccounts(dto, user.id)
  }
}
