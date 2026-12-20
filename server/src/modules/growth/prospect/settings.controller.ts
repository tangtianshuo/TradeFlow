/*
 * 作者: Void
 * 创建: 2026-12-19
 *
 * 描述: 获客服务配置接口，响应仅包含状态
 */
import { Body, Controller, Get, Param, Put } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { IsIn, IsInt, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator'

import { modes, providers, type SettingName } from './setting.entity'
import { ProspectSettings } from './settings.service'
import { CurrentUser, type AuthUser } from '../../../common/decorators/current-user.decorator'
import { OperateLog } from '../../../common/decorators/operate-log.decorator'
import { RequirePermissions } from '../../system/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

class Target {
  @IsIn([...providers, 'replyAi'])
  name!: SettingName
}

class UpdateSetting {
  @IsIn(modes)
  mode!: typeof modes[number]

  @IsInt()
  @Min(0)
  @Max(2147483646)
  revision!: number

  @ValidateIf((_target, value) => value !== undefined)
  @IsString()
  @MaxLength(512)
  apiKey?: string
}

@ApiTags('增长运营-获客服务配置')
@Controller('growth/prospect-settings')
export class ProspectSettingsController {
  constructor(private readonly settings: ProspectSettings) {}

  @Get()
  @RequirePermissions(P.PROSPECT_SETTINGS)
  @ApiOperation({ summary: '查看全站获客服务状态' })
  status() {
    return this.settings.status()
  }

  @Put(':name')
  @RequirePermissions(P.PROSPECT_SETTINGS)
  @OperateLog('获客中心', '修改全站服务配置', { omitParams: true })
  @ApiOperation({ summary: '更新单项获客服务配置' })
  async update(@Param() target: Target, @Body() dto: UpdateSetting, @CurrentUser() user: AuthUser) {
    await this.settings.update(target.name, dto, user.id)
    return this.settings.status()
  }
}
