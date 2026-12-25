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
import { CmsSiteCategoryController } from './category/site-category.controller'
import { CmsSiteCategoryService } from './category/site-category.service'
import { CmsCollectionEntity } from './entities/cms-collection.entity'
import { CmsLegacyMigrationMapEntity } from './entities/cms-legacy-migration-map.entity'
import { CmsPageBlockEntity } from './entities/cms-page-block.entity'
import { CmsPageEntity } from './entities/cms-page.entity'
import { CmsPreviewTokenEntity } from './entities/cms-preview-token.entity'
import { CmsProvisionBatchEntity } from './entities/cms-provision-batch.entity'
import { CmsProvisionItemEntity } from './entities/cms-provision-item.entity'
import { CmsPublishCatalogSnapshotEntity } from './entities/cms-publish-catalog-snapshot.entity'
import { CmsPublishReleaseEntity } from './entities/cms-publish-release.entity'
import { CmsSiteCategoryEntity } from './entities/cms-site-category.entity'
import { CmsSiteDomainEntity } from './entities/cms-site-domain.entity'
import { CmsSiteProductCategoryEntity } from './entities/cms-site-product-category.entity'
import { CmsSiteEntity } from './entities/cms-site.entity'
import { CmsTemplateEntity } from './entities/cms-template.entity'
import { CmsLegacyMigrationImportService } from './migration/legacy-migration-import.service'
import { CmsPageController } from './page/page.controller'
import { CmsPageService } from './page/page.service'
import { CMS_MODULE_NAME, CMS_PERMISSIONS } from './permissions'
import { CmsProvisionController } from './provision/provision.controller'
import { CmsProvisionService } from './provision/provision.service'
import { CmsCatalogSnapshotBuilder } from './publish/catalog-snapshot.builder'
import { CmsPublishController } from './publish/publish.controller'
import { CmsPublishService } from './publish/publish.service'
import { SitePublishCheckerRegistry } from './publish/site-publish-checker.registry'
import { CmsSitePublishHandler } from './publish/site-publish.handler'
import { CmsDomainVerifyHandler } from './site/domain-verify.handler'
import { CmsSiteExternalLinkController } from './site/site-external-link.controller'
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
  CmsSiteCategoryEntity,
  CmsSiteProductCategoryEntity,
  CmsProvisionBatchEntity,
  CmsProvisionItemEntity,
  CmsPageEntity,
  CmsPageBlockEntity,
  CmsPreviewTokenEntity,
  CmsPublishReleaseEntity,
  CmsPublishCatalogSnapshotEntity,
  CmsLegacyMigrationMapEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(CMS_ENTITIES), PimModule],
  controllers: [
    CmsTemplateController,
    CmsCollectionController,
    CmsSiteController,
    CmsSiteCategoryController,
    CmsSiteExternalLinkController,
    CmsProvisionController,
    CmsPageController,
    CmsPublishController,
    StorefrontPublicController,
  ],
  providers: [
    CmsTemplateService,
    CmsCollectionService,
    CmsSiteService,
    CmsSiteCategoryService,
    CmsDomainVerifyHandler,
    CmsProvisionService,
    CmsPageService,
    SitePublishCheckerRegistry,
    CmsCatalogSnapshotBuilder,
    CmsPublishService,
    CmsSitePublishHandler,
    StorefrontPublicService,
    CmsLegacyMigrationImportService,
  ],
  exports: [
    TypeOrmModule,
    CmsSiteService,
    CmsSiteCategoryService,
    SitePublishCheckerRegistry,
    CmsPageService,
    CmsPublishService,
    CmsSitePublishHandler,
    CmsDomainVerifyHandler,
    CmsLegacyMigrationImportService,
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
