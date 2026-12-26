/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 交易履约（order）模块装配：注册实体与权限点、自注册 CRM 订单查询端口与私有存储访问策略
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CmsModule } from '../cms/cms.module'
import { CrmOrderLookupRegistry, CrmQuotePortRegistry } from '../crm/crm-ports.registry'
import { CrmModule } from '../crm/crm.module'
import { NotificationModule } from '../notification/notification.module'
import { PimModule } from '../pim/pim.module'
import { PermissionService } from '../system/permission.service'
import { PermissionRegistry } from '../system/permissions'
import { OrderBuyerConfirmationEntity } from './entities/order-buyer-confirmation.entity'
import { OrderChangeRecordEntity } from './entities/order-change-record.entity'
import { OrderCostItemEntity } from './entities/order-cost-item.entity'
import { OrderDocumentEntity } from './entities/order-document.entity'
import { OrderFulfillmentBatchEntity } from './entities/order-fulfillment-batch.entity'
import { OrderFulfillmentItemEntity } from './entities/order-fulfillment-item.entity'
import { OrderPaymentAllocationEntity } from './entities/order-payment-allocation.entity'
import { OrderPaymentReceiptEntity } from './entities/order-payment-receipt.entity'
import { OrderQuoteApprovalEntity } from './entities/order-quote-approval.entity'
import { OrderQuoteItemEntity } from './entities/order-quote-item.entity'
import { OrderQuoteEntity } from './entities/order-quote.entity'
import { OrderReceivablePlanEntity } from './entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from './entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from './entities/order-sales-order.entity'
import { OrderFinanceController } from './finance/finance.controller'
import { OrderChangeApproveController } from './finance/finance.controller'
import { OrderFinanceService } from './finance/finance.service'
import { OrderReceivableOverdueHandler } from './finance/receivable-overdue.handler'
import { OrderFulfillmentController } from './fulfillment/fulfillment.controller'
import { OrderDocumentReleaseController } from './fulfillment/fulfillment.controller'
import { OrderFulfillmentBatchController } from './fulfillment/fulfillment.controller'
import { OrderFulfillmentService } from './fulfillment/fulfillment.service'
import { OrderNameResolver } from './order-name.resolver'
import {
  ORDER_CONFIRMATION_PREFIX,
  ORDER_DOCUMENTS_PREFIX,
  ORDER_QUOTE_PDF_PREFIX,
} from './order.constants'
import { ORDER_MODULE_NAME, ORDER_PERMISSIONS, ORDER_PERMISSION_CODES } from './permissions'
import { CrmQuotePortService } from './quote/crm-quote-port.service'
import { OrderQuoteMailSendHandler } from './quote/quote-mail-send.handler'
import { QuotePdfRenderer } from './quote/quote-pdf.renderer'
import { OrderConfirmationController } from './quote/quote.controller'
import { OrderQuoteController } from './quote/quote.controller'
import { OrderQuoteService } from './quote/quote.service'
import { OrderCrmLookupProvider } from './sales/crm-order-lookup.provider'
import { OrderSalesOrderController } from './sales/sales-order.controller'
import { OrderSalesOrderService } from './sales/sales-order.service'
import { SiteScopeService } from '../system/scope/site-scope.service'
import { StorageAccessPolicyRegistry } from '../system/storage/storage-access-policy.registry'

const ORDER_ENTITIES = [
  OrderQuoteEntity,
  OrderQuoteItemEntity,
  OrderQuoteApprovalEntity,
  OrderBuyerConfirmationEntity,
  OrderSalesOrderEntity,
  OrderSalesOrderItemEntity,
  OrderFulfillmentBatchEntity,
  OrderFulfillmentItemEntity,
  OrderDocumentEntity,
  OrderReceivablePlanEntity,
  OrderPaymentReceiptEntity,
  OrderPaymentAllocationEntity,
  OrderCostItemEntity,
  OrderChangeRecordEntity,
]

@Module({
  imports: [
    TypeOrmModule.forFeature(ORDER_ENTITIES),
    // 快照冻结需要 SKU 版本仓储；站点名称与 CRM 端口注册表实例经各模块 re-export 获取
    PimModule,
    CmsModule,
    CrmModule,
    // 应收逾期扫描处理器需要站内通知派发（worker 进程同用）
    NotificationModule,
  ],
  controllers: [
    OrderQuoteController,
    OrderConfirmationController,
    OrderSalesOrderController,
    OrderFulfillmentController,
    OrderFulfillmentBatchController,
    OrderDocumentReleaseController,
    OrderFinanceController,
    OrderChangeApproveController,
  ],
  providers: [
    OrderQuoteService,
    OrderSalesOrderService,
    OrderFulfillmentService,
    OrderFinanceService,
    OrderQuoteMailSendHandler,
    OrderReceivableOverdueHandler,
    QuotePdfRenderer,
    OrderNameResolver,
    OrderCrmLookupProvider,
    CrmQuotePortService,
  ],
  // Outbox 处理器由 WorkerModule 注入登记（见 worker.module.spec 的装配契约守护）
  exports: [
    OrderQuoteService,
    OrderQuoteMailSendHandler,
    OrderReceivableOverdueHandler,
    CrmQuotePortService,
  ],
})
export class OrderModule implements OnModuleInit {
  constructor(
    @InjectRepository(OrderQuoteEntity)
    private readonly quoteRepo: Repository<OrderQuoteEntity>,
    @InjectRepository(OrderBuyerConfirmationEntity)
    private readonly confirmationRepo: Repository<OrderBuyerConfirmationEntity>,
    @InjectRepository(OrderDocumentEntity)
    private readonly documentRepo: Repository<OrderDocumentEntity>,
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    private readonly crmOrderLookupRegistry: CrmOrderLookupRegistry,
    private readonly crmLookupProvider: OrderCrmLookupProvider,
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
    @Optional()
    private readonly storageAccessPolicyRegistry?: StorageAccessPolicyRegistry,
    @Optional()
    private readonly permissionService?: PermissionService,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
    @Optional()
    private readonly crmQuotePortRegistry?: CrmQuotePortRegistry,
    @Optional()
    private readonly crmQuotePortService?: CrmQuotePortService,
  ) {}

  onModuleInit(): void {
    this.permissionRegistry?.registerModule({
      module: ORDER_MODULE_NAME,
      points: ORDER_PERMISSIONS,
    })

    // 模块自包含注册：向 CRM 订单查询端口与快速报价端口注入本模块实现（重复注册由注册表 fail-fast）
    this.crmOrderLookupRegistry.register(this.crmLookupProvider)
    if (this.crmQuotePortRegistry && this.crmQuotePortService) {
      this.crmQuotePortRegistry.register(this.crmQuotePortService)
    }

    this.registerStoragePolicies()
  }

  /** 报价 PDF 与外贸单证私有路径的下载访问策略（权限 + 站点/负责人归属校验） */
  private registerStoragePolicies(): void {
    if (!this.storageAccessPolicyRegistry || !this.permissionService || !this.siteScopeService) {
      return
    }

    const permissionService = this.permissionService
    const siteScopeService = this.siteScopeService

    this.storageAccessPolicyRegistry.register({
      prefix: ORDER_QUOTE_PDF_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(ORDER_PERMISSION_CODES.QUOTE_QUERY)) {
          return false
        }
        const quote = await this.quoteRepo.findOne({ where: { pdfStorageKey: key } })
        if (!quote) {
          return false
        }
        try {
          await siteScopeService.assertRecordAccess(userId, {
            siteId: quote.siteId,
            ownerId: quote.ownerId,
            creatorId: quote.creator,
          })
          return true
        }
        catch {
          return false
        }
      },
    })

    this.storageAccessPolicyRegistry.register({
      prefix: ORDER_CONFIRMATION_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(ORDER_PERMISSION_CODES.QUOTE_QUERY))
          return false
        const confirmation = await this.confirmationRepo.findOne({ where: { evidenceStorageKey: key } })
        if (!confirmation)
          return false
        const quote = await this.quoteRepo.findOne({ where: { id: confirmation.quoteId } })
        if (!quote || !key.startsWith(`${ORDER_CONFIRMATION_PREFIX}/${quote.siteId}/${quote.id}/`))
          return false
        await siteScopeService.assertRecordAccess(userId, { siteId: quote.siteId, ownerId: quote.ownerId, creatorId: quote.creator })
        return true
      },
    })

    this.storageAccessPolicyRegistry.register({
      prefix: ORDER_DOCUMENTS_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(ORDER_PERMISSION_CODES.DOCUMENT_QUERY)) {
          return false
        }
        const doc = await this.documentRepo.findOne({ where: { storageKey: key } })
        if (!doc) {
          return false
        }
        const order = await this.orderRepo.findOne({ where: { id: doc.orderId } })
        if (!order) {
          return false
        }
        try {
          await siteScopeService.assertRecordAccess(userId, {
            siteId: order.siteId,
            ownerId: order.ownerId,
            creatorId: order.creator,
          })
          return true
        }
        catch {
          return false
        }
      },
    })
  }
}
