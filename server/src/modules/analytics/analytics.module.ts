/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板（analytics）模块装配：注册自有快照实体与跨模块只读事实源实体、权限点登记与面板服务
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { AnalyticsController } from './dashboard/analytics.controller'
import { AnalyticsDashboardService } from './dashboard/analytics.service'
import { AnalyticsDailySnapshotEntity } from './entities/analytics-daily-snapshot.entity'
import { ANALYTICS_MODULE_NAME, ANALYTICS_PERMISSIONS } from './permissions'
import { AnalyticsSnapshotService } from './snapshot/analytics-snapshot.service'
import { CmsSiteDomainEntity } from '../cms/entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../cms/entities/cms-site.entity'
import { CrmAccountEntity } from '../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../crm/entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../crm/entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../crm/entities/crm-after-sales-task.entity'
import { CrmInquiryEntity } from '../crm/entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../crm/entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../crm/entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../crm/entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../crm/entities/crm-repurchase-attribution.entity'
import { CrmTodoEntity } from '../crm/entities/crm-todo.entity'
import { GrowthGscPageMetricEntity } from '../growth/entities/growth-gsc-page-metric.entity'
import { OrderCostItemEntity } from '../order/entities/order-cost-item.entity'
import { OrderPaymentReceiptEntity } from '../order/entities/order-payment-receipt.entity'
import { OrderReceivablePlanEntity } from '../order/entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from '../order/entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../order/entities/order-sales-order.entity'
import { UserEntity } from '../system/entities/user.entity'
import { PermissionRegistry } from '../system/permissions'

/**
 * 跨模块事实源实体为只读聚合注册（forFeature 他人实体，仅经 Repository/QueryBuilder 查询，
 * 不反向 import 其他模块的 Service，模块间只依赖实体层）
 */
const ANALYTICS_ENTITIES = [
  AnalyticsDailySnapshotEntity,
  CmsSiteEntity,
  CmsSiteDomainEntity,
  CrmAccountEntity,
  CrmActivityLogEntity,
  CrmAfterSalesTaskEntity,
  CrmAfterSalesIssueEntity,
  CrmInquiryEntity,
  CrmMatchReviewEntity,
  CrmOpportunityEntity,
  CrmRecommendationTaskEntity,
  CrmRepurchaseAttributionEntity,
  CrmTodoEntity,
  GrowthGscPageMetricEntity,
  UserEntity,
  // 跨模块只读聚合：订单履约资金事实源（看板财务面板）
  OrderSalesOrderEntity,
  OrderSalesOrderItemEntity,
  OrderReceivablePlanEntity,
  OrderPaymentReceiptEntity,
  OrderCostItemEntity,
]

@Module({
  imports: [TypeOrmModule.forFeature(ANALYTICS_ENTITIES)],
  controllers: [AnalyticsController],
  providers: [AnalyticsDashboardService, AnalyticsSnapshotService],
  exports: [TypeOrmModule],
})
export class AnalyticsModule implements OnModuleInit {
  constructor(
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: ANALYTICS_MODULE_NAME,
        points: ANALYTICS_PERMISSIONS,
      })
    }
  }
}
