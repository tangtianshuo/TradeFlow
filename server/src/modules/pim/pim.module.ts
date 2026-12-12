/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 商品中心（pim）模块装配：注册实体、权限点与私有导入文件下载访问策略，导出可复用服务
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { PermissionService } from '../system/permission.service'
import { PermissionRegistry } from '../system/permissions'
import { PimCategoryController } from './category/category.controller'
import { PimCategoryService } from './category/category.service'
import { PimCategoryEntity } from './entities/pim-category.entity'
import { PimImportBatchEntity } from './entities/pim-import-batch.entity'
import { PimImportRowEntity } from './entities/pim-import-row.entity'
import { PimMediaTaskEntity } from './entities/pim-media-task.entity'
import { PimProductEntity } from './entities/pim-product.entity'
import { PimSiteProductEntity } from './entities/pim-site-product.entity'
import { PimSkuCodeAliasEntity } from './entities/pim-sku-code-alias.entity'
import { PimSkuVersionEntity } from './entities/pim-sku-version.entity'
import { PimSkuEntity } from './entities/pim-sku.entity'
import { PimImportController } from './import/import.controller'
import { PimImportService } from './import/import.service'
import { PimMediaFetchHandler } from './media/media-fetch.handler'
import { PimMediaController } from './media/media.controller'
import { PimMediaService } from './media/media.service'
import { PIM_MODULE_NAME, PIM_PERMISSIONS, PIM_PERMISSION_CODES } from './permissions'
import { PIM_IMPORTS_STORAGE_PREFIX } from './pim.constants'
import { PimProductController } from './product/product.controller'
import { PimProductService } from './product/product.service'
import { PimSiteProductController } from './site-product/site-product.controller'
import { PimSiteProductService } from './site-product/site-product.service'
import { PimSkuController } from './sku/sku.controller'
import { PimSkuService } from './sku/sku.service'
import { StorageAccessPolicyRegistry } from '../system/storage/storage-access-policy.registry'

const PIM_ENTITIES = [
  PimCategoryEntity,
  PimProductEntity,
  PimSkuEntity,
  PimSkuVersionEntity,
  PimSkuCodeAliasEntity,
  PimSiteProductEntity,
  PimImportBatchEntity,
  PimImportRowEntity,
  PimMediaTaskEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(PIM_ENTITIES)],
  controllers: [
    PimCategoryController,
    PimProductController,
    PimSkuController,
    PimImportController,
    PimMediaController,
    PimSiteProductController,
  ],
  providers: [
    PimCategoryService,
    PimProductService,
    PimSkuService,
    PimImportService,
    PimMediaService,
    PimMediaFetchHandler,
    PimSiteProductService,
  ],
  exports: [
    TypeOrmModule,
    PimCategoryService,
    PimProductService,
    PimSkuService,
    PimImportService,
    PimMediaService,
    PimMediaFetchHandler,
    PimSiteProductService,
  ],
})
export class PimModule implements OnModuleInit {
  constructor(
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
    @Optional()
    private readonly storageAccessPolicyRegistry?: StorageAccessPolicyRegistry,
    @Optional()
    private readonly permissionService?: PermissionService,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: PIM_MODULE_NAME,
        points: PIM_PERMISSIONS,
      })
    }

    if (this.storageAccessPolicyRegistry && this.permissionService) {
      const permissionService = this.permissionService
      this.storageAccessPolicyRegistry.register({
        prefix: PIM_IMPORTS_STORAGE_PREFIX,
        verify: async ({ userId }) => {
          const codes = await permissionService.getUserPermissionCodes(userId)
          return codes.includes(PIM_PERMISSION_CODES.IMPORT_QUERY)
        },
      })
    }
  }
}
