/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 消息通知（notification）模块装配：注册实体、权限点、企微客户端、二次校验注册表与 Worker 处理器
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { UserEntity } from '../system/entities/user.entity'
import { PermissionRegistry } from '../system/permissions'
import { NotificationDeliveryLogEntity } from './entities/notification-delivery-log.entity'
import { NotificationInappMessageEntity } from './entities/notification-inapp-message.entity'
import { NotificationWecomConfigEntity } from './entities/notification-wecom-config.entity'
import { NotificationWecomUserMapEntity } from './entities/notification-wecom-user-map.entity'
import { NotificationTargetVerifierRegistry } from './notification-target-verifier.registry'
import { NotificationController } from './notification.controller'
import { NotificationService } from './notification.service'
import { NOTIFICATION_MODULE_NAME, NOTIFICATION_PERMISSIONS } from './permissions'
import { HttpWeComClient, WECOM_CLIENT } from './wecom-client.interface'
import { NotificationWecomSendHandler } from './wecom-send.handler'

const NOTIFICATION_ENTITIES = [
  NotificationInappMessageEntity,
  NotificationWecomConfigEntity,
  NotificationWecomUserMapEntity,
  NotificationDeliveryLogEntity,
  UserEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(NOTIFICATION_ENTITIES)],
  controllers: [NotificationController],
  providers: [
    NotificationTargetVerifierRegistry,
    HttpWeComClient,
    {
      provide: WECOM_CLIENT,
      useExisting: HttpWeComClient,
    },
    NotificationService,
    NotificationWecomSendHandler,
  ],
  exports: [
    TypeOrmModule,
    NotificationService,
    NotificationTargetVerifierRegistry,
    NotificationWecomSendHandler,
    WECOM_CLIENT,
  ],
})
export class NotificationModule implements OnModuleInit {
  constructor(
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: NOTIFICATION_MODULE_NAME,
        points: NOTIFICATION_PERMISSIONS,
      })
    }
  }
}
