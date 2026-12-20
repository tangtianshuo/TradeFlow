/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 增长运营（growth）模块装配：注册实体、权限点、GSC 客户端抽象、活动归因、AI 草稿与 Worker 处理器
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { CmsModule } from '../cms/cms.module'
import { PimModule } from '../pim/pim.module'
import { PermissionRegistry } from '../system/permissions'
import { GrowthAiDraftService } from './ai/ai-draft.service'
import { GrowthAiGenerateHandler } from './ai/ai-generate.handler'
import { GrowthAiProviderService } from './ai/ai-provider.service'
import { GrowthAiController } from './ai/ai.controller'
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
import { GrowthGscService } from './gsc/gsc.service'
import { GROWTH_MODULE_NAME, GROWTH_PERMISSIONS } from './permissions'
import { HunterClient } from './prospect/hunter.client'
import { HunterService } from './prospect/hunter.service'
import { ProspectCrmService } from './prospect/prospect-crm.service'
import { ProspectSources } from './prospect/prospect-sources'
import { ProspectController } from './prospect/prospect.controller'
import { HunterJob, Prospect, ProspectEvidence, ProspectRun } from './prospect/prospect.entity'
import { ProspectHandler } from './prospect/prospect.handler'
import { ProspectService } from './prospect/prospect.service'

const GROWTH_ENTITIES = [
  HunterJob, Prospect, ProspectEvidence, ProspectRun,
  GrowthCampaignEntity,
  GrowthTrackingLinkEntity,
  GrowthLeadClickEventEntity,
  GrowthAiProviderEntity,
  GrowthAiDraftEntity,
  GrowthGscConnectionEntity,
  GrowthGscPageMetricEntity,
  GrowthSeoTodoEntity,
]

@Module({
  imports: [
    TypeOrmModule.forFeature(GROWTH_ENTITIES),
    PimModule,
    CmsModule,
  ],
  controllers: [
    ProspectController,
    GrowthCampaignController,
    GrowthLeadClickPublicController,
    GrowthAiController,
    GrowthGscController,
  ],
  providers: [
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
  ],
  exports: [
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
