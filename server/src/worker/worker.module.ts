/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立 Worker 根模块与进程模块：共享配置、数据库、加密、存储与 Outbox 能力，不开启 HTTP 监听
 */
import { Logger, Module, OnModuleInit } from '@nestjs/common'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { TypeOrmModule } from '@nestjs/typeorm'
import type { DataSourceOptions } from 'typeorm'

import { FixedWindowPeriodicSource } from './fixed-periodic.source'
import { OutboxModule } from './outbox.module'
import { OutboxSchedulerService } from './outbox.scheduler'
import { OUTBOX_PERIODIC_SOURCES } from './periodic-task.interface'
import { WorkerHandlerRegistry } from './worker-handler.registry'
import { WorkerRunner } from './worker.runner'
import { CryptoModule } from '../common/crypto/crypto.module'
import { SnakeNamingStrategy } from '../common/orm/snake-naming.strategy'
import { StorageModule } from '../common/storage/storage.module'
import { AuditSubscriber } from '../common/subscribers/audit.subscriber'
import configuration from '../config/configuration'
import { AiModule } from '../modules/ai/ai.module'
import { AiTaskDispatchHandler } from '../modules/ai/executor/ai-task-dispatch.handler'
import { CmsModule } from '../modules/cms/cms.module'
import { CmsSitePublishHandler } from '../modules/cms/publish/site-publish.handler'
import { CmsDomainVerifyHandler } from '../modules/cms/site/domain-verify.handler'
import { CrmModule } from '../modules/crm/crm.module'
import { CrmDeliveryAfterSalesHandler } from '../modules/crm/lifecycle/delivery-after-sales.handler'
import { CrmRecommendationDispatchHandler } from '../modules/crm/lifecycle/recommendation-dispatch.handler'
import { CrmRecommendationScanDueHandler } from '../modules/crm/lifecycle/recommendation-scan-due.handler'
import { CrmAttachmentScanHandler } from '../modules/crm/routing/attachment-scan.handler'
import { CrmSlaCheckHandler } from '../modules/crm/routing/sla-check.handler'
import { GrowthAiGenerateHandler } from '../modules/growth/ai/ai-generate.handler'
import { GrowthBoardSyncHandler } from '../modules/growth/board/board-sync.handler'
import { BoardSyncPeriodicSource } from '../modules/growth/board/board-sync.periodic-source'
import { GrowthModule } from '../modules/growth/growth.module'
import { GrowthGscSyncHandler } from '../modules/growth/gsc/gsc-sync.handler'
import { FollowWriter } from '../modules/growth/prospect/follow-writer'
import { HunterService } from '../modules/growth/prospect/hunter.service'
import { ProspectHandler } from '../modules/growth/prospect/prospect.handler'
import { MailEspBatchSendHandler } from '../modules/mail/delivery/esp-batch-send.handler'
import { MailSmtpSendHandler } from '../modules/mail/delivery/smtp-send.handler'
import { MailImapSyncHandler } from '../modules/mail/inbound/imap-sync.handler'
import { MailIntakeRetryHandler } from '../modules/mail/inbound/intake-retry.handler'
import { MailModule } from '../modules/mail/mail.module'
import { MailboxSyncPeriodicSource } from '../modules/mail/mailbox/mailbox-periodic.source'
import { NotificationModule } from '../modules/notification/notification.module'
import { NotificationWecomSendHandler } from '../modules/notification/wecom-send.handler'
import { OrderReceivableOverdueHandler } from '../modules/order/finance/receivable-overdue.handler'
import { OrderModule } from '../modules/order/order.module'
import { OrderQuoteMailSendHandler } from '../modules/order/quote/quote-mail-send.handler'
import { PimMediaFetchHandler } from '../modules/pim/media/media-fetch.handler'
import { PimModule } from '../modules/pim/pim.module'
import { SystemModule } from '../modules/system/system.module'

@Module({
  imports: [OutboxModule, PimModule, CmsModule, GrowthModule, CrmModule, NotificationModule, MailModule, OrderModule, AiModule],
  providers: [
    WorkerHandlerRegistry,
    WorkerRunner,
    // 周期任务调度：业务模块各自声明来源，调度器统一幂等入队
    FixedWindowPeriodicSource,
    OutboxSchedulerService,
    {
      provide: OUTBOX_PERIODIC_SOURCES,
      useFactory: (
        fixed: FixedWindowPeriodicSource,
        mailbox: MailboxSyncPeriodicSource,
        boardSync: BoardSyncPeriodicSource,
      ) => [fixed, mailbox, boardSync],
      inject: [FixedWindowPeriodicSource, MailboxSyncPeriodicSource, BoardSyncPeriodicSource],
    },
  ],
  exports: [WorkerHandlerRegistry, WorkerRunner],
})
export class WorkerModule implements OnModuleInit {
  constructor(
    private readonly registry: WorkerHandlerRegistry,
    private readonly pimMediaFetchHandler: PimMediaFetchHandler,
    private readonly cmsDomainVerifyHandler: CmsDomainVerifyHandler,
    private readonly cmsSitePublishHandler: CmsSitePublishHandler,
    private readonly followWriter: FollowWriter,
    private readonly hunterService: HunterService,
    private readonly prospectHandler: ProspectHandler,
    private readonly growthAiGenerateHandler: GrowthAiGenerateHandler,
    private readonly growthGscSyncHandler: GrowthGscSyncHandler,
    private readonly growthBoardSyncHandler: GrowthBoardSyncHandler,
    private readonly boardSyncPeriodicSource: BoardSyncPeriodicSource,
    private readonly crmAttachmentScanHandler: CrmAttachmentScanHandler,
    private readonly crmSlaCheckHandler: CrmSlaCheckHandler,
    private readonly crmDeliveryAfterSalesHandler: CrmDeliveryAfterSalesHandler,
    private readonly crmRecommendationDispatchHandler: CrmRecommendationDispatchHandler,
    private readonly crmRecommendationScanDueHandler: CrmRecommendationScanDueHandler,
    private readonly notificationWecomSendHandler: NotificationWecomSendHandler,
    private readonly mailImapSyncHandler: MailImapSyncHandler,
    private readonly mailIntakeRetryHandler: MailIntakeRetryHandler,
    private readonly mailSmtpSendHandler: MailSmtpSendHandler,
    private readonly mailEspBatchSendHandler: MailEspBatchSendHandler,
    private readonly orderReceivableOverdueHandler: OrderReceivableOverdueHandler,
    private readonly orderQuoteMailSendHandler: OrderQuoteMailSendHandler,
    private readonly aiTaskDispatchHandler: AiTaskDispatchHandler,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.pimMediaFetchHandler)
    this.registry.register(this.cmsDomainVerifyHandler)
    this.registry.register(this.cmsSitePublishHandler)
    this.registry.register(this.followWriter)
    this.registry.register(this.hunterService)
    this.registry.register(this.prospectHandler)
    this.registry.register(this.growthAiGenerateHandler)
    this.registry.register(this.growthGscSyncHandler)
    this.registry.register(this.growthBoardSyncHandler)
    this.registry.register(this.crmAttachmentScanHandler)
    this.registry.register(this.crmSlaCheckHandler)
    this.registry.register(this.crmDeliveryAfterSalesHandler)
    this.registry.register(this.crmRecommendationDispatchHandler)
    this.registry.register(this.crmRecommendationScanDueHandler)
    this.registry.register(this.notificationWecomSendHandler)
    this.registry.register(this.mailImapSyncHandler)
    this.registry.register(this.mailIntakeRetryHandler)
    this.registry.register(this.mailSmtpSendHandler)
    this.registry.register(this.mailEspBatchSendHandler)
    this.registry.register(this.orderReceivableOverdueHandler)
    this.registry.register(this.orderQuoteMailSendHandler)
    this.registry.register(this.aiTaskDispatchHandler)
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [configuration],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const isProduction = configService.get<string>('env') === 'production'
        const synchronizeRequested = configService.get<boolean>('database.synchronize')
        if (isProduction && synchronizeRequested) {
          new Logger('WorkerAppModule').warn('生产环境已强制关闭 DB_SYNC，请使用 migration:run')
        }
        return {
          type: configService.get<DataSourceOptions['type']>('database.type') ?? 'postgres',
          host: configService.get<string>('database.host'),
          port: configService.get<number>('database.port'),
          username: configService.get<string>('database.username'),
          password: configService.get<string>('database.password'),
          database: configService.get<string>('database.database'),
          autoLoadEntities: true,
          synchronize: !isProduction && (synchronizeRequested ?? false),
          namingStrategy: new SnakeNamingStrategy(),
          subscribers: [AuditSubscriber],
        } as DataSourceOptions
      },
    }),
    CryptoModule,
    StorageModule,
    SystemModule,
    WorkerModule,
  ],
})
export class WorkerAppModule {}
