/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站群管理（cms）模块装配：注册实体、权限点、可插拔发布联检注册表、Worker 处理器与公开接口
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { PimModule } from '../pim/pim.module'
import { PermissionRegistry } from '../system/permissions'
import { CmsCollectionEntity } from './entities/cms-collection.entity'
import { CmsPageBlockEntity } from './entities/cms-page-block.entity'
import { CmsPageEntity } from './entities/cms-page.entity'
import { CmsPreviewTokenEntity } from './entities/cms-preview-token.entity'
import { CmsProvisionBatchEntity } from './entities/cms-provision-batch.entity'
import { CmsProvisionItemEntity } from './entities/cms-provision-item.entity'
import { CmsPublishReleaseEntity } from './entities/cms-publish-release.entity'
import { CmsSiteDomainEntity } from './entities/cms-site-domain.entity'
import { CmsSiteEntity } from './entities/cms-site.entity'
import { CmsTemplateEntity } from './entities/cms-template.entity'
import { CmsPageController } from './page/page.controller'
import { CmsPageService } from './page/page.service'
import { CMS_MODULE_NAME, CMS_PERMISSIONS } from './permissions'
import { CmsProvisionController } from './provision/provision.controller'
import { CmsProvisionService } from './provision/provision.service'
import { CmsPublishController } from './publish/publish.controller'
import { CmsPublishService } from './publish/publish.service'
import { SitePublishCheckerRegistry } from './publish/site-publish-checker.registry'
import { CmsSitePublishHandler } from './publish/site-publish.handler'
import { CmsDomainVerifyHandler } from './site/domain-verify.handler'
import { CmsSiteController } from './site/site.controller'
import { CmsSiteService } from './site/site.service'
import { StorefrontPublicController } from './storefront/storefront-public.controller'
import { StorefrontPublicService } from './storefront/storefront-public.service'
import { CmsCollectionController } from './template/collection.controller'
import { CmsCollectionService } from './template/collection.service'
import { CmsTemplateController } from './template/template.controller'
import { CmsTemplateService } from './template/template.service'

const CMS_ENTITIES = [
  CmsTemplateEntity,
  CmsCollectionEntity,
  CmsSiteEntity,
  CmsSiteDomainEntity,
  CmsProvisionBatchEntity,
  CmsProvisionItemEntity,
  CmsPageEntity,
  CmsPageBlockEntity,
  CmsPreviewTokenEntity,
  CmsPublishReleaseEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(CMS_ENTITIES), PimModule],
  controllers: [
    CmsTemplateController,
    CmsCollectionController,
    CmsSiteController,
    CmsProvisionController,
    CmsPageController,
    CmsPublishController,
    StorefrontPublicController,
  ],
  providers: [
    CmsTemplateService,
    CmsCollectionService,
    CmsSiteService,
    CmsDomainVerifyHandler,
    CmsProvisionService,
    CmsPageService,
    SitePublishCheckerRegistry,
    CmsPublishService,
    CmsSitePublishHandler,
    StorefrontPublicService,
  ],
  exports: [
    TypeOrmModule,
    CmsSiteService,
    SitePublishCheckerRegistry,
    CmsPageService,
    CmsSitePublishHandler,
    CmsDomainVerifyHandler,
  ],
})
export class CmsModule implements OnModuleInit {
  constructor(
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: CMS_MODULE_NAME,
        points: CMS_PERMISSIONS,
      })
    }
  }
}
