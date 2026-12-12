/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知控制器：提供站内待办查询与已读、企微应用配置、员工映射维护、测试推送与投递诊断日志接口
 */
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'

import { CurrentUser } from '../../common/decorators/current-user.decorator'
import type { AuthUser } from '../../common/decorators/current-user.decorator'
import { OperateLog } from '../../common/decorators/operate-log.decorator'
import type { PageResult } from '../../common/interfaces/page-result.interface'
import { RequirePermissions } from '../system/permissions'
import {
  DeliveryLogPageDto,
  InappMessagePageDto,
  WecomConfigUpsertDto,
  WecomTestSendDto,
  WecomUserMapQueryDto,
  WecomUserMapUpsertDto,
} from './dto/notification.dto'
import type {
  DeliveryLogVo,
  InappMessagePageVo,
  InappMessageVo,
  InappReadAllVo,
  WecomConfigVo,
  WecomTestSendVo,
  WecomUserMapVo,
} from './dto/notification.dto'
import { NotificationService } from './notification.service'
import { NOTIFICATION_PERMISSION_CODES } from './permissions'

@ApiTags('消息通知')
@Controller('notification')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @ApiOperation({ summary: '查询当前登录用户的站内待办与未读数' })
  @Get('inapp')
  async getInappPage(
    @Query() dto: InappMessagePageDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InappMessagePageVo> {
    return this.notificationService.getInappPage(user.id, dto)
  }

  @ApiOperation({ summary: '将当前用户全部站内消息标记为已读' })
  @OperateLog('消息通知', '全部标记站内消息已读')
  @Put('inapp/read-all')
  async markAllInappRead(@CurrentUser() user: AuthUser): Promise<InappReadAllVo> {
    return this.notificationService.markAllInappRead(user.id)
  }

  @ApiOperation({ summary: '标记单条站内消息为已读' })
  @OperateLog('消息通知', '标记站内消息已读')
  @Put('inapp/:id/read')
  async markInappRead(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<InappMessageVo> {
    return this.notificationService.markInappRead(user.id, id)
  }

  @ApiOperation({ summary: '查看企业微信自建应用配置（Secret 脱敏展示）' })
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE)
  @Get('wecom/config')
  async getWecomConfig(): Promise<WecomConfigVo | null> {
    return this.notificationService.getWecomConfig()
  }

  @ApiOperation({ summary: '保存企业微信自建应用配置（Secret 加密写库）' })
  @OperateLog('消息通知', '保存企业微信自建应用配置')
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE)
  @Put('wecom/config')
  async upsertWecomConfig(@Body() dto: WecomConfigUpsertDto): Promise<WecomConfigVo> {
    return this.notificationService.upsertWecomConfig(dto)
  }

  @ApiOperation({ summary: '向指定映射员工发送企业微信测试推送' })
  @OperateLog('消息通知', '发送企业微信测试推送')
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE)
  @Post('wecom/test-send')
  async testSend(@Body() dto: WecomTestSendDto): Promise<WecomTestSendVo> {
    return this.notificationService.testSend(dto.userId, dto.message)
  }

  @ApiOperation({ summary: '查询员工企业微信 UserID 映射列表' })
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_QUERY)
  @Get('wecom/user-maps')
  async listWecomUserMaps(
    @Query() dto: WecomUserMapQueryDto,
  ): Promise<PageResult<WecomUserMapVo>> {
    return this.notificationService.listWecomUserMaps(dto)
  }

  @ApiOperation({ summary: '绑定或更新员工企业微信 UserID 映射' })
  @OperateLog('消息通知', '维护员工企微UserID映射')
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_MANAGE)
  @Put('wecom/user-maps/:userId')
  async upsertWecomUserMap(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: WecomUserMapUpsertDto,
  ): Promise<WecomUserMapVo> {
    return this.notificationService.upsertWecomUserMap(userId, dto)
  }

  @ApiOperation({ summary: '查询外部推送投递与诊断日志' })
  @RequirePermissions(NOTIFICATION_PERMISSION_CODES.CHANNEL_QUERY)
  @Get('delivery-logs')
  async getDeliveryLogPage(
    @Query() dto: DeliveryLogPageDto,
  ): Promise<PageResult<DeliveryLogVo>> {
    return this.notificationService.getDeliveryLogPage(dto)
  }
}
