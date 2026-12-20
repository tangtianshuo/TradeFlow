/*
 * 作者: Void
 * 创建: 2026-12-20
 *
 * 描述: 独立站工作台授权清单与统一身份管理接口
 */
import { Body, Controller, Delete, ForbiddenException, Get, Injectable, Post, Put, UseGuards } from '@nestjs/common'
import type { CanActivate, ExecutionContext } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'

import { CurrentUser, REQUEST_USER_KEY } from '../../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { PermissionService } from '../permission.service'
import { SUPER_ADMIN_ROLE_CODE } from '../system.constants'
import { ApplicationDto, ApplicationStatusDto, GrantDto, GrantKeyDto, IdentityDto, SiteDto } from './iam.dto'
import { IamService } from './iam.service'

@Injectable()
export class IamAdminGuard implements CanActivate {
  constructor(private readonly permissions: PermissionService) {}

  async canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>()[REQUEST_USER_KEY]
    if (!user?.id || !(await this.permissions.getUserRoleCodes(user.id)).includes(SUPER_ADMIN_ROLE_CODE))
      throw new ForbiddenException('仅平台超级管理员可维护统一身份')
    return true
  }
}

@ApiTags('我的应用')
@Controller('system/iam')
export class MyApplicationsController {
  constructor(private readonly iam: IamService) {}

  @Get('me')
  mine(@CurrentUser() user: AuthUser) {
    return this.iam.mine(user.id)
  }
}

@ApiTags('统一身份管理')
@Controller('system/iam')
@UseGuards(IamAdminGuard)
export class IamController {
  constructor(private readonly iam: IamService) {}

  @Get('applications')
  applications() {
    return this.iam.applications()
  }

  @Post('applications')
  @OperateLog('统一身份', '注册应用')
  register(@Body() dto: ApplicationDto) {
    return this.iam.register(dto)
  }

  @Put('applications/status')
  @OperateLog('统一身份', '变更应用状态')
  status(@Body() dto: ApplicationStatusDto) {
    return this.iam.setStatus(dto)
  }

  @Put('sites')
  @OperateLog('统一身份', '绑定站点')
  bindSite(@Body() dto: SiteDto) {
    return this.iam.bindSite(dto)
  }

  @Delete('sites')
  @OperateLog('统一身份', '解绑站点')
  unbindSite(@Body() dto: SiteDto) {
    return this.iam.unbindSite(dto)
  }

  @Put('grants')
  @OperateLog('统一身份', '授予站点角色')
  grant(@Body() dto: GrantDto) {
    return this.iam.grant(dto)
  }

  @Delete('grants')
  @OperateLog('统一身份', '撤销站点角色')
  revoke(@Body() dto: GrantKeyDto) {
    return this.iam.revoke(dto)
  }

  @Put('identities')
  @OperateLog('统一身份', '绑定员工身份', { omitParams: true })
  link(@Body() dto: IdentityDto) {
    return this.iam.link(dto)
  }

  @Delete('identities')
  @OperateLog('统一身份', '解绑员工身份', { omitParams: true })
  unlink(@Body() dto: IdentityDto) {
    return this.iam.unlink(dto)
  }
}
