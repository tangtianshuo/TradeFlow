/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）模块装配：注册实体、权限点、GSC 客户端抽象、活动归因、AI 草稿与 Worker 处理器
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { OutboxTaskEntity } from '../../worker/entities/outbox-task.entity'
import { CmsModule } from '../cms/cms.module'
import { DatahubClientModule } from '../datahub-client/datahub-client.module'
import { PimModule } from '../pim/pim.module'
import { PermissionRegistry } from '../system/permissions'
import { GrowthAiDraftService } from './ai/ai-draft.service'
import { GrowthAiGenerateHandler } from './ai/ai-generate.handler'
import { GrowthAiProviderService } from './ai/ai-provider.service'
import { GrowthAiController } from './ai/ai.controller'
import { BoardFetchService } from './board/board-fetch.service'
import { GrowthBoardSyncHandler } from './board/board-sync.handler'
import { BoardSyncPeriodicSource } from './board/board-sync.periodic-source'
import { BoardSyncService } from './board/board-sync.service'
import { GrowthBoardController } from './board/board.controller'
import { BoardService } from './board/board.service'
import { GROWTH_MODULE_NAME, GROWTH_PERMISSIONS } from './permissions'
import { MailModule } from '../mail/mail.module'
import { OrderModule } from '../order/order.module'
import { GrowthBoardStatEntity } from './board/entities/growth-board-stat.entity'
import { GrowthBoardSyncLogEntity } from './board/entities/growth-board-sync-log.entity'
import { GrowthCampaignController } from './campaign/campaign.controller'
import { GrowthCampaignService } from './campaign/campaign.service'
import { GrowthLeadClickPublicController } from './campaign/lead-click-public.controller'
import { GrowthAiDraftEntity } from './entities/growth-ai-draft.entity'
import { GrowthAiProviderEntity } from './entities/growth-ai-provider.entity'
import { GrowthCampaignEntity } from './entities/growth-campaign.entity'
import { GrowthGscConnectionEntity } from './entities/growth-gsc-connection.entity'
import { GrowthGscPageMetricEntity } from './entities/growth-gsc-page-metric.entity'
import { GrowthLeadClickEventEntity } from './entities/growth-lead-click-event.entity'
import { GrowthSeoTodoEntity } from './entities/growth-seo-todo.entity'
import { GrowthTrackingLinkEntity } from './entities/growth-tracking-link.entity'
import { DefaultGscClient, GSC_CLIENT } from './gsc/gsc-client.interface'
import { GrowthGscSyncHandler } from './gsc/gsc-sync.handler'
import { GrowthGscController } from './gsc/gsc.controller'
import { CrmModule } from '../crm/crm.module'
import { GrowthGscService } from './gsc/gsc.service'
import { FollowMetrics } from './prospect/follow-metrics'
import { FollowWriter } from './prospect/follow-writer'
import { FollowController } from './prospect/follow.controller'
import { FollowService } from './prospect/follow.service'
import { HunterClient } from './prospect/hunter.client'
import { HunterService } from './prospect/hunter.service'
import { LetterWriter } from './prospect/letter-writer'
import { ProspectLetter } from './prospect/letter.entity'
import { LetterService } from './prospect/letter.service'
import { PricingController } from './prospect/pricing.controller'
import { PricingService } from './prospect/pricing.service'
import { ProspectCrmService } from './prospect/prospect-crm.service'
import { ProspectSources } from './prospect/prospect-sources'
import { ProspectController } from './prospect/prospect.controller'
import { HunterJob, Prospect, ProspectEvidence, ProspectRun } from './prospect/prospect.entity'
import { ProspectHandler } from './prospect/prospect.handler'
import { ProspectService } from './prospect/prospect.service'
import { ProspectReply } from './prospect/reply.entity'
import { RfqIntake } from './prospect/rfq-intake'
import { ProspectSetting } from './prospect/setting.entity'
import { ProspectSettingsController } from './prospect/settings.controller'
import { ProspectSettings } from './prospect/settings.service'

const GROWTH_ENTITIES = [
  ProspectSetting, ProspectReply, ProspectLetter,
  HunterJob, Prospect, ProspectEvidence, ProspectRun,
  GrowthCampaignEntity,
  GrowthTrackingLinkEntity,
  GrowthLeadClickEventEntity,
  GrowthAiProviderEntity,
  GrowthAiDraftEntity,
  GrowthGscConnectionEntity,
  GrowthGscPageMetricEntity,
  GrowthSeoTodoEntity,
  GrowthBoardStatEntity,
  GrowthBoardSyncLogEntity,
  // 获客看板 sync-status 只读查询 worker 的 outbox 任务表（跨模块只读铁律：仅经 Repository 查询，不 import 他人 Service）
  OutboxTaskEntity,
]

@Module({
  imports: [
    TypeOrmModule.forFeature(GROWTH_ENTITIES), OrderModule, CrmModule,
    MailModule,
    PimModule,
    CmsModule,
    DatahubClientModule,
  ],
  controllers: [
    ProspectSettingsController, PricingController, FollowController, ProspectController,
    GrowthCampaignController,
    GrowthLeadClickPublicController,
    GrowthAiController,
    GrowthGscController,
    GrowthBoardController,
  ],
  providers: [
    ProspectSettings, PricingService, RfqIntake, FollowService, FollowMetrics, FollowWriter, LetterService, LetterWriter,
    HunterClient, HunterService, ProspectCrmService,
    ProspectSources, ProspectService, ProspectHandler,
    GrowthCampaignService,
    GrowthAiProviderService,
    GrowthAiDraftService,
    GrowthAiGenerateHandler,
    DefaultGscClient,
    {
      provide: GSC_CLIENT,
      useExisting: DefaultGscClient,
    },
    GrowthGscService,
    GrowthGscSyncHandler,
    BoardFetchService, BoardSyncService, BoardService,
    GrowthBoardSyncHandler,
    BoardSyncPeriodicSource,
  ],
  exports: [
    FollowWriter,
    HunterService,
    ProspectHandler,
    TypeOrmModule,
    GrowthCampaignService,
    GrowthAiProviderService,
    GrowthAiDraftService,
    GrowthAiGenerateHandler,
    GrowthGscService,
    GrowthGscSyncHandler,
    GSC_CLIENT,
    // worker 进程不经 AppModule 装配、由 WorkerModule 直接注入宿主模块导出的处理器与周期源，漏 export 即 worker 启动 DI 崩溃循环
    GrowthBoardSyncHandler,
    BoardSyncPeriodicSource,
  ],
})
export class GrowthModule implements OnModuleInit {
  constructor(
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: GROWTH_MODULE_NAME,
        points: GROWTH_PERMISSIONS,
      })
    }
  }
}
