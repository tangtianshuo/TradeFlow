/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 销售订单服务：同事务幂等转单（部分唯一索引兜底并发）、全景详情成本字段隔离、关单四项前置检查
 */
import { Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { CRM_OPPORTUNITY_STAGE } from '../../crm/crm.constants'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderBuyerConfirmationEntity } from '../entities/order-buyer-confirmation.entity'
import { OrderChangeRecordEntity } from '../entities/order-change-record.entity'
import { OrderDocumentEntity } from '../entities/order-document.entity'
import { OrderFulfillmentBatchEntity } from '../entities/order-fulfillment-batch.entity'
import { OrderFulfillmentItemEntity } from '../entities/order-fulfillment-item.entity'
import { OrderPaymentAllocationEntity } from '../entities/order-payment-allocation.entity'
import { OrderQuoteItemEntity } from '../entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from '../entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import { OrderFinanceService } from '../finance/finance.service'
import type { OrderNameMaps } from '../order-name.resolver'
import { OrderNameResolver } from '../order-name.resolver'
import { applyOrderScope } from '../order-scope'
import {
  ORDER_CHANGE_APPROVAL_STATUS,
  ORDER_CHANGE_TYPE,
  ORDER_CONFIRMATION_REVIEW_STATUS,
  ORDER_DOCUMENT_STATUS,
  ORDER_BATCH_STATUS,
  ORDER_DOC_RELEASE_STATUS,
  ORDER_DEFAULT_BASE_CURRENCY,
  ORDER_FULFILLMENT_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_QTY_EPSILON,

  ORDER_RELEASE_GATE_MODE,
  ORDER_REQUIRED_DOC_TYPES,
  ORDER_QUOTE_STATUS,
} from '../order.constants'
import {
  formatRateDirection,
  generateOrderBizNo,
  hasBuyerEvidence,
  toMoneyString,
  toNumber,
} from '../order.utils'
import { ORDER_PERMISSION_CODES } from '../permissions'
import type {
  ConvertQuoteToOrderDto,
  ConvertQuoteToOrderVo,
  OrderCloseCheckItemVo,
  OrderCloseCheckResultVo,
  OrderCloseDto,
  OrderSalesOrderVo,
  SalesOrderPageDto,
} from './dto/sales-order.dto'

@Injectable()
export class OrderSalesOrderService {
  private readonly logger = new Logger(OrderSalesOrderService.name)

  constructor(
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    @InjectRepository(OrderSalesOrderItemEntity)
    private readonly itemRepo: Repository<OrderSalesOrderItemEntity>,
    @InjectRepository(OrderQuoteEntity)
    private readonly quoteRepo: Repository<OrderQuoteEntity>,
    @InjectRepository(OrderFulfillmentItemEntity)
    private readonly batchItemRepo: Repository<OrderFulfillmentItemEntity>,
    @InjectRepository(OrderDocumentEntity)
    private readonly documentRepo: Repository<OrderDocumentEntity>,
    @InjectRepository(OrderReceivablePlanEntity)
    private readonly planRepo: Repository<OrderReceivablePlanEntity>,
    @InjectRepository(OrderPaymentAllocationEntity)
    private readonly allocationRepo: Repository<OrderPaymentAllocationEntity>,
    @InjectRepository(OrderChangeRecordEntity)
    private readonly changeRepo: Repository<OrderChangeRecordEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly nameResolver: OrderNameResolver,
    private readonly financeService: OrderFinanceService,
    @Optional()
    private readonly permissionService?: PermissionService,
  ) {}

  /**
   * 确认报价同事务幂等转单：
   * 先查已存在订单直接返回（幂等）；事务内 INSERT ... ON CONFLICT (source_quote_id) DO NOTHING
   * 兜底并发重复提交，冻结成交行快照、锁定汇率并将商机推进为成交。
   */
  async convertFromQuote(dto: ConvertQuoteToOrderDto, userId: string): Promise<ConvertQuoteToOrderVo> {
    const insertedOrder = await this.dataSource.transaction(async (manager: EntityManager) => {
      const txOrderRepo = manager.getRepository(OrderSalesOrderEntity)
      const quote = await manager.getRepository(OrderQuoteEntity).findOne({
        where: { id: dto.sourceQuoteId },
        lock: { mode: 'pessimistic_write' },
      })
      if (!quote)
        throw businessError(OrderErrorCode.QUOTE_NOT_EXISTS.message, { code: OrderErrorCode.QUOTE_NOT_EXISTS })
      await this.siteScopeService.assertRecordAccess(userId, {
        siteId: quote.siteId, ownerId: quote.ownerId, creatorId: quote.creator,
      }, manager)
      const existingOrder = await txOrderRepo.findOne({ where: { sourceQuoteId: quote.id } })
      if (existingOrder)
        return { order: existingOrder, idempotent: true as const }
      await this.assertQuoteConvertible(quote, manager)
      const quoteItems = await manager.getRepository(OrderQuoteItemEntity).find({
        where: { quoteId: quote.id },
        order: { lineNo: 'ASC' },
      })
      const now = new Date()
      const totalAmount = toNumber(quote.totalAmount)

      // 转单锁汇：报价币种与本位币一致时 1:1；外币转单必须显式锁定下单汇率并留痕依据，
      // 否则成交金额、利润与本位币汇总将失真（交易履约设计 §3.2 下单锁汇）
      const baseCurrency = dto.baseCurrency?.trim().toUpperCase() ?? ORDER_DEFAULT_BASE_CURRENCY
      const sameCurrency = quote.currency.trim().toUpperCase() === baseCurrency
      let fxRate = 1
      let rateBasisNote = '同币种 1:1'
      if (!sameCurrency) {
        if (!dto.fxRate || dto.fxRate <= 0) {
          throw businessError(OrderErrorCode.FX_RATE_REQUIRED.message, { code: OrderErrorCode.FX_RATE_REQUIRED })
        }
        fxRate = dto.fxRate
        rateBasisNote = dto.rateBasisNote?.trim() ?? '人工锁汇'
      }
      const totalBaseAmount = sameCurrency
        ? totalAmount
        : Number((totalAmount * fxRate).toFixed(2))

      const opp = await manager.getRepository(CrmOpportunityEntity).findOne({
        where: { id: quote.opportunityId },
      })
      if (opp?.originSiteId !== quote.siteId || (opp.accountId && quote.accountId && quote.accountId !== opp.accountId))
        throw businessError('报价与关联商机站点或企业不一致', { code: OrderErrorCode.QUOTE_STATUS_INVALID })

      const insertResult = await txOrderRepo
        .createQueryBuilder()
        .insert()
        .into(OrderSalesOrderEntity)
        .values({
          orderNo: generateOrderBizNo('SO'),
          sourceQuoteId: quote.id,
          siteId: quote.siteId,
          opportunityId: quote.opportunityId,
          accountId: quote.accountId ?? opp.accountId ?? null,
          contactId: opp.primaryContactId ?? null,
          ownerId: quote.ownerId ?? userId,
          merchandiserId: dto.merchandiserId ?? null,
          financeId: dto.financeId ?? null,
          currency: quote.currency,
          baseCurrency,
          fxRate: toMoneyString(fxRate, 6),
          rateDirection: formatRateDirection(quote.currency, fxRate, baseCurrency),
          fxLockedAt: now,
          totalAmount: toMoneyString(totalAmount),
          totalBaseAmount: toMoneyString(totalBaseAmount),
          paidAmount: toMoneyString(0),
          refundedAmount: toMoneyString(0),
          releaseGateMode: dto.releaseGateMode ?? ORDER_RELEASE_GATE_MODE.NONE,
          fulfillmentStatus: ORDER_FULFILLMENT_STATUS.PENDING,
          paymentStatus: ORDER_PAYMENT_STATUS.UNPAID,
          documentStatus: ORDER_DOCUMENT_STATUS.PENDING_DOCS,
          orderStatus: ORDER_MAIN_STATUS.IN_PROGRESS,
        })
        .orIgnore()
        .execute()

      const inserted = insertResult.identifiers.some(
        (identifier: unknown) => identifier && Object.keys(identifier).length > 0,
      )
      const order = await txOrderRepo.findOne({ where: { sourceQuoteId: quote.id } })
      if (!order) {
        throw businessError('转单失败：主订单写入未生效', { code: OrderErrorCode.ORDER_NOT_EXISTS })
      }
      if (!inserted) {
        // 并发兜底：部分唯一索引挡下重复插入，直接复用既有订单
        return { order, idempotent: true as const, rateBasisNote }
      }

      // 冻结成交行快照
      await manager.getRepository(OrderSalesOrderItemEntity).save(
        quoteItems.map(item => manager.getRepository(OrderSalesOrderItemEntity).create({
          orderId: order.id,
          quoteItemId: item.id,
          isCustom: item.isCustom,
          skuId: item.skuId,
          skuVersionId: item.skuVersionId,
          skuCodeSnapshot: item.skuCodeSnapshot,
          itemName: item.itemName,
          specSnapshot: item.specSnapshot,
          unit: item.unit,
          orderedQty: item.quantity,
          deliveredQty: toMoneyString(0, 4),
          unitPrice: item.unitPrice,
          lineAmount: item.lineAmount,
        })),
      )

      // 商机推进为成交（WON）
      if (opp && opp.stage < CRM_OPPORTUNITY_STAGE.WON) {
        opp.stage = CRM_OPPORTUNITY_STAGE.WON
        await manager.getRepository(CrmOpportunityEntity).save(opp)
      }

      return { order, idempotent: false as const, rateBasisNote }
    })

    if (insertedOrder.idempotent) {
      this.logger.log(`报价 ${dto.sourceQuoteId} 重复转单，复用订单 ${insertedOrder.order.orderNo}`)
    }
    else {
      this.logger.log(
        `报价 ${dto.sourceQuoteId} 转单成功：${insertedOrder.order.orderNo}（汇率 ${insertedOrder.order.fxRate} ${insertedOrder.order.currency}→${insertedOrder.order.baseCurrency}，依据 ${insertedOrder.rateBasisNote}）`,
      )
    }

    return {
      id: insertedOrder.order.id,
      orderNo: insertedOrder.order.orderNo,
      sourceQuoteId: dto.sourceQuoteId,
      idempotentReused: insertedOrder.idempotent,
    }
  }

  /** 分页检索销售订单（受站点与数据范围约束；列表不携带成本字段） */
  async getPage(dto: SalesOrderPageDto, userId: string): Promise<PageResult<OrderSalesOrderVo>> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
      })
    }
    if (dto.siteId && scope.hasExplicitSiteRestriction) {
      await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    }

    const qb = this.orderRepo.createQueryBuilder('o').orderBy('o.updateTime', 'DESC')

    applyOrderScope(qb, scope)

    if (dto.siteId)
      qb.andWhere('o.siteId = :siteId', { siteId: dto.siteId })
    if (dto.orderStatus !== undefined)
      qb.andWhere('o.orderStatus = :orderStatus', { orderStatus: dto.orderStatus })
    if (dto.fulfillmentStatus !== undefined)
      qb.andWhere('o.fulfillmentStatus = :fulfillmentStatus', { fulfillmentStatus: dto.fulfillmentStatus })
    if (dto.paymentStatus !== undefined)
      qb.andWhere('o.paymentStatus = :paymentStatus', { paymentStatus: dto.paymentStatus })
    if (dto.documentStatus !== undefined)
      qb.andWhere('o.documentStatus = :documentStatus', { documentStatus: dto.documentStatus })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('o.orderNo ILIKE :kw', { kw: `%${keyword}%` })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    const orders = records.map(order =>
      this.toVo(order, { quoteGroupNo: null, quoteVersionNo: null }),
    )

    // 批量补齐报价组信息与展示名称
    const quotes = await this.quoteRepo.find({
      where: { id: In([...new Set(records.map(record => record.sourceQuoteId))]) },
    })
    const quoteMap = new Map(quotes.map(quote => [quote.id, quote]))
    const maps = await this.nameResolver.loadMaps({
      siteIds: records.map(r => r.siteId),
      accountIds: records.map(r => r.accountId),
      contactIds: records.map(r => r.contactId),
      opportunityIds: records.map(r => r.opportunityId),
      userIds: [
        ...records.map(r => r.ownerId),
        ...records.map(r => r.merchandiserId),
        ...records.map(r => r.financeId),
      ],
    })
    for (const [index, record] of records.entries()) {
      const sourceQuote = quoteMap.get(record.sourceQuoteId)
      orders[index].quoteGroupNo = sourceQuote?.quoteGroupNo ?? null
      orders[index].quoteVersionNo = sourceQuote?.versionNo ?? null
      this.fillNames(orders[index], record, maps)
    }

    return { list: orders, total }
  }

  /**
   * 订单全景详情：成交行、批次、单证、应收、实收、改单记录；
   * 成本明细与毛利字段仅向持有 order:cost:query 的用户返回，无权限一律 null / 省略。
   */
  async getDetail(id: string, userId: string): Promise<OrderSalesOrderVo> {
    const order = await this.getExists(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: order.siteId,
      ownerId: order.ownerId,
      creatorId: order.creator,
    })

    const [items, sourceQuote, costAuthorized] = await Promise.all([
      this.itemRepo.find({ where: { orderId: id }, order: { createTime: 'ASC' } }),
      this.quoteRepo.findOne({ where: { id: order.sourceQuoteId } }),
      this.hasCostPermission(userId),
    ])

    const vo = this.toVo(order, {
      quoteGroupNo: sourceQuote?.quoteGroupNo ?? null,
      quoteVersionNo: sourceQuote?.versionNo ?? null,
    })

    vo.items = items.map(item => ({
      id: item.id,
      orderId: item.orderId,
      quoteItemId: item.quoteItemId,
      isCustom: item.isCustom,
      skuId: item.skuId,
      skuVersionId: item.skuVersionId,
      skuCodeSnapshot: item.skuCodeSnapshot,
      itemName: item.itemName,
      specSnapshot: item.specSnapshot,
      unit: item.unit,
      orderedQty: toNumber(item.orderedQty),
      deliveredQty: toNumber(item.deliveredQty),
      unitPrice: toNumber(item.unitPrice),
      lineAmount: toNumber(item.lineAmount),
    }))

    // 关联子表按需装载（详情页一次给全，避免前端逐接口拼装）
    const [batches, documents, plans, receipts, changes] = await Promise.all([
      this.financeService.loadBatches(id),
      this.documentRepo.find({ where: { orderId: id }, order: { createTime: 'ASC' } }),
      this.planRepo.find({ where: { orderId: id }, order: { createTime: 'ASC' } }),
      this.financeService.loadReceipts(id),
      this.changeRepo.find({ where: { orderId: id }, order: { createTime: 'DESC' } }),
    ])
    const maps = await this.nameResolver.loadMaps({
      siteIds: [order.siteId],
      accountIds: [order.accountId],
      contactIds: [order.contactId],
      opportunityIds: [order.opportunityId],
      userIds: [
        order.ownerId,
        order.merchandiserId,
        order.financeId,
        ...documents.map(doc => doc.releasedBy),
        ...receipts.map(receipt => receipt.verifiedBy),
        ...changes.map(change => change.approvedBy),
      ],
    })
    this.fillNames(vo, order, maps)

    vo.fulfillmentBatches = batches
    vo.documents = documents.map(doc => ({
      id: doc.id,
      orderId: doc.orderId,
      batchId: doc.batchId,
      docType: doc.docType,
      fileName: doc.fileName,
      storageKey: doc.storageKey,
      releaseStatus: doc.releaseStatus,
      releasedBy: doc.releasedBy,
      releasedByName: doc.releasedBy ? maps.userNames.get(doc.releasedBy) ?? null : null,
      releasedAt: doc.releasedAt,
      createTime: doc.createTime,
    }))
    vo.receivablePlans = plans.map(plan => this.financeService.toPlanVo(plan))
    vo.paymentReceipts = receipts
    vo.changeRecords = changes.map(change => ({
      id: change.id,
      orderId: change.orderId,
      changeType: change.changeType,
      diffSnapshot: change.diffSnapshot,
      reason: change.reason,
      approvalStatus: change.approvalStatus,
      approvedBy: change.approvedBy,
      approvedByName: change.approvedBy ? maps.userNames.get(change.approvedBy) ?? null : null,
      approvedAt: change.approvalStatus !== ORDER_CHANGE_APPROVAL_STATUS.PENDING ? change.updateTime : null,
      createTime: change.createTime,
    }))

    if (costAuthorized) {
      const summary = await this.financeService.summarize(order)
      vo.costItems = summary.items
      vo.estimatedCostBaseAmount = summary.estimatedCostBaseAmount
      vo.confirmedCostBaseAmount = summary.confirmedCostBaseAmount
      vo.grossProfitBaseAmount = summary.grossProfitBaseAmount
      vo.grossMarginRate = summary.grossMarginRate
      vo.costCompletenessRate = summary.costCompletenessRate
    }

    return vo
  }

  /** 逐项检查关单四项前置条件，返回可关单判定与逐项清单 */
  async getCloseCheck(id: string, userId: string): Promise<OrderCloseCheckResultVo> {
    const order = await this.getExists(id)
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: order.siteId,
      ownerId: order.ownerId,
      creatorId: order.creator,
    })
    return this.buildCloseCheck(order)
  }

  /** 执行结案关单：任一前置条件不满足即拒绝并携带逐项清单 */
  async close(id: string, dto: OrderCloseDto, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(OrderSalesOrderEntity)
      const order = await orders.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })
      if (!order)
        throw businessError(OrderErrorCode.ORDER_NOT_EXISTS.message, { code: OrderErrorCode.ORDER_NOT_EXISTS })
      await this.siteScopeService.assertRecordAccess(userId, {
        siteId: order.siteId,
        ownerId: order.ownerId,
        creatorId: order.creator,
      }, manager)
      if (order.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS) {
        throw businessError('仅进行中的订单允许执行关单', { code: OrderErrorCode.ORDER_STATUS_INVALID })
      }

      const check = await this.buildCloseCheck(order, manager)
      if (!check.canClose) {
        throw businessError(OrderErrorCode.ORDER_CLOSE_CHECK_FAILED.message, {
          code: OrderErrorCode.ORDER_CLOSE_CHECK_FAILED,
          data: check.checks,
        })
      }

      // 关单检查期间若有收退款或取消，保留新流水并让调用方重查。
      const result = await orders.update({
        id, orderStatus: ORDER_MAIN_STATUS.IN_PROGRESS, paidAmount: order.paidAmount, refundedAmount: order.refundedAmount,
      }, { orderStatus: ORDER_MAIN_STATUS.CLOSED, closedAt: new Date() })
      if (result.affected !== 1)
        throw businessError('订单状态或收退款已变动，请重新检查关单条件', { code: OrderErrorCode.ORDER_CLOSE_CHECK_FAILED })
      this.logger.log(`订单 ${order.orderNo} 结案关单${dto.remark ? `：${dto.remark}` : ''}（操作人 ${userId}）`)
    })
  }

  // ===== 私有辅助 =====

  /**
   * 转单资格校验：
   * 草稿/待审批/待发送/已撤回版本不可转单；已替代/已过期（或已发出但超有效期）版本
   * 须主管复核放行。有效版本同样须有买家确认证据。
   */
  private async assertQuoteConvertible(quote: OrderQuoteEntity, manager: EntityManager): Promise<void> {
    const draftStatuses = [
      ORDER_QUOTE_STATUS.DRAFT,
      ORDER_QUOTE_STATUS.PENDING_APPROVAL,
      ORDER_QUOTE_STATUS.READY_TO_SEND,
      ORDER_QUOTE_STATUS.WITHDRAWN,
    ]
    if (draftStatuses.includes(quote.status as never)) {
      throw businessError('草稿、待审批、待发送或已撤回的报价须先正式发出后才可转单', {
        code: OrderErrorCode.QUOTE_STATUS_INVALID,
      })
    }

    const staleVersion = quote.status !== ORDER_QUOTE_STATUS.SENT
      || (quote.validUntil && quote.validUntil.getTime() < Date.now())
    const latest = await manager.getRepository(OrderBuyerConfirmationEntity).findOne({
      where: { quoteId: quote.id },
      order: { createTime: 'DESC', id: 'DESC' },
      lock: { mode: 'pessimistic_read' },
    })
    if (!latest || !hasBuyerEvidence(latest, quote)) {
      const code = staleVersion ? OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED : OrderErrorCode.QUOTE_EVIDENCE_REQUIRED
      throw businessError(code.message, { code })
    }
    const requiresReview = staleVersion || latest.requiresManagerReview
    const expected = requiresReview ? ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED : ORDER_CONFIRMATION_REVIEW_STATUS.PASSED
    if (latest.reviewStatus !== expected) {
      throw businessError(OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED.message, {
        code: OrderErrorCode.QUOTE_CONFIRM_REVIEW_REQUIRED,
      })
    }
  }

  // 供 fulfillment 服务更新履约投影（避免循环依赖，经事务管理器直写）
  async refreshFulfillmentProjection(manager: EntityManager, orderId: string): Promise<void> {
    const txItemRepo = manager.getRepository(OrderSalesOrderItemEntity)
    const txBatchItemRepo = manager.getRepository(OrderFulfillmentItemEntity)
    const items = await txItemRepo.find({ where: { orderId } })
    const batches = await manager.getRepository(OrderFulfillmentBatchEntity).find({ where: { orderId } })
    const deliveredIds = batches.filter(batch => batch.status === ORDER_BATCH_STATUS.DELIVERED).map(batch => batch.id)
    const rows = deliveredIds.length ? await txBatchItemRepo.find({ where: { batchId: In(deliveredIds) } }) : []
    const totals = new Map<string, number>()
    for (const row of rows)
      totals.set(row.orderItemId, (totals.get(row.orderItemId) ?? 0) + toNumber(row.shippedQty))
    for (const item of items)
      item.deliveredQty = toMoneyString(totals.get(item.id) ?? 0, 4)
    await txItemRepo.save(items)

    const txOrderRepo = manager.getRepository(OrderSalesOrderEntity)
    const order = await txOrderRepo.findOne({ where: { id: orderId } })
    if (!order) {
      return
    }
    const anyDelivered = items.some(item => toNumber(item.deliveredQty) > ORDER_QTY_EPSILON)
    const allDelivered = items.length > 0
      && items.every(item => toNumber(item.deliveredQty) + ORDER_QTY_EPSILON >= toNumber(item.orderedQty))
    order.fulfillmentStatus = allDelivered
      ? ORDER_FULFILLMENT_STATUS.DELIVERED
      : anyDelivered
        ? ORDER_FULFILLMENT_STATUS.PARTIAL
        : ORDER_FULFILLMENT_STATUS.PENDING
    await txOrderRepo.save(order)
  }

  /** 关单四项前置检查：履约完成、应收结清、单证齐备放单、无待批改单 */
  private async buildCloseCheck(order: OrderSalesOrderEntity, manager?: EntityManager): Promise<OrderCloseCheckResultVo> {
    const changes = manager?.getRepository(OrderChangeRecordEntity) ?? this.changeRepo
    const [items, pendingChangeCount, documents, approved] = await Promise.all([
      (manager?.getRepository(OrderSalesOrderItemEntity) ?? this.itemRepo).find({ where: { orderId: order.id } }),
      changes.count({
        where: { orderId: order.id, approvalStatus: ORDER_CHANGE_APPROVAL_STATUS.PENDING },
      }),
      (manager?.getRepository(OrderDocumentEntity) ?? this.documentRepo).find({ where: { orderId: order.id } }),
      changes.find({ where: { orderId: order.id, changeType: ORDER_CHANGE_TYPE.AMOUNT_QTY, approvalStatus: ORDER_CHANGE_APPROVAL_STATUS.APPROVED } }),
    ])

    const checks: OrderCloseCheckItemVo[] = []

    // 1. 履约完成
    const fullyDelivered = items.length > 0
      && items.every(item => toNumber(item.deliveredQty) + ORDER_QTY_EPSILON >= toNumber(item.orderedQty))
    const covered = items.length > 0 && items.every((item) => {
      const missing = Number((Number(item.orderedQty) - Number(item.deliveredQty)).toFixed(4))
      if (missing <= 0)
        return true
      return approved.some((change) => {
        const lines = change.diffSnapshot?.deliveryShortfalls
        return change.approvedBy && Array.isArray(lines) && lines.some((line: unknown) => {
          if (!line || typeof line !== 'object')
            return false
          const snapshot = line as Record<string, unknown>
          return snapshot.orderItemId === item.id && snapshot.orderedQty === Number(item.orderedQty) && snapshot.missingQty === missing
        })
      })
    })
    checks.push({
      key: 'fulfillment',
      title: '履约完成或逐行差异核准',
      passed: covered,
      detail: fullyDelivered ? '全部订单行已完成交付' : covered ? '未交付数量已逐行核准' : '尚有订单行未完成交付',
      blockingReason: covered ? null : '订单行尚有未交付数量',
    })

    // 收款计划可以只覆盖定金，按整单净实收核对。
    const netPaid = toNumber(order.paidAmount) - toNumber(order.refundedAmount)
    // 只认对当前合同金额、币种明确核准的累计减免上限，多张审批不叠加。
    const waived = approved.reduce((limit, change) => {
      const diff = change.diffSnapshot
      if (!change.approvedBy || diff?.baseCurrency !== order.baseCurrency || diff.totalBaseAmount !== Number(order.totalBaseAmount))
        return limit
      const amount = diff.waivedBaseAmount
      return typeof amount === 'number' && amount > 0 && amount <= Number(order.totalBaseAmount) && Number(amount.toFixed(2)) === amount
        ? Math.max(limit, amount)
        : limit
    }, 0)
    const paidUp = netPaid + waived + ORDER_QTY_EPSILON >= toNumber(order.totalBaseAmount)
    const shortfall = Math.max(
      0,
      Number((toNumber(order.totalBaseAmount) - netPaid - waived).toFixed(2)),
    )
    checks.push({
      key: 'payment',
      title: '净实收与核准减免覆盖订单金额',
      passed: paidUp,
      detail: paidUp
        ? `净实收与已核准减免 ${waived.toFixed(2)} ${order.baseCurrency} 已覆盖订单金额`
        : `净实收 ${netPaid.toFixed(2)} ${order.baseCurrency}，缺口 ${shortfall.toFixed(2)}`,
      blockingReason: paidUp
        ? null
        : `尚有应收未核销，缺口 ${shortfall.toFixed(2)} ${order.baseCurrency}`,
    })

    // 3. 必需单证齐备且已放单
    const docTypes = new Set(documents.map(doc => doc.docType))
    const requiredUploaded = ORDER_REQUIRED_DOC_TYPES.every(type => docTypes.has(type))
    const allReleased = documents.length > 0
      && documents.every(doc => doc.releaseStatus === ORDER_DOC_RELEASE_STATUS.RELEASED)
    checks.push({
      key: 'documents',
      title: '必需单证齐备且已放单',
      passed: requiredUploaded && allReleased,
      detail: documents.length === 0
        ? '尚未上传任何外贸单证'
        : requiredUploaded && allReleased
          ? `全部 ${documents.length} 份单证已放单`
          : requiredUploaded
            ? '尚有单证未放单'
            : '必需单证（PI/CI）尚未齐备',
      blockingReason: requiredUploaded && allReleased
        ? null
        : documents.length === 0
          ? '尚未上传任何外贸单证'
          : !requiredUploaded
              ? '必需单证（PI/CI）尚未齐备'
              : '尚有单证未执行放单',
    })

    // 4. 无审批中的改单请求
    checks.push({
      key: 'changes',
      title: '无审批中的改单请求',
      passed: pendingChangeCount === 0,
      detail: pendingChangeCount === 0 ? '无待批改单' : `尚有 ${pendingChangeCount} 条改单待审批`,
      blockingReason: pendingChangeCount === 0 ? null : `尚有 ${pendingChangeCount} 条改单待审批`,
    })

    return {
      orderId: order.id,
      orderNo: order.orderNo,
      canClose: checks.every(check => check.passed),
      checks,
    }
  }

  private async hasCostPermission(userId: string): Promise<boolean> {
    if (!this.permissionService) {
      return false
    }
    const codes = await this.permissionService.getUserPermissionCodes(userId)
    return codes.includes(ORDER_PERMISSION_CODES.COST_QUERY)
  }

  private fillNames(vo: OrderSalesOrderVo, order: OrderSalesOrderEntity, maps: OrderNameMaps): void {
    vo.siteName = maps.siteNames.get(order.siteId) ?? null
    vo.oppNo = maps.oppNos.get(order.opportunityId) ?? null
    vo.companyName = order.accountId ? maps.companyNames.get(order.accountId) ?? null : null
    vo.contactName = order.contactId ? maps.contactNames.get(order.contactId) ?? null : null
    vo.ownerName = maps.userNames.get(order.ownerId) ?? null
    vo.merchandiserName = order.merchandiserId
      ? maps.userNames.get(order.merchandiserId) ?? null
      : null
    vo.financeName = order.financeId ? maps.userNames.get(order.financeId) ?? null : null
  }

  private async getExists(id: string): Promise<OrderSalesOrderEntity> {
    const order = await this.orderRepo.findOne({ where: { id } })
    if (!order) {
      throw businessError(OrderErrorCode.ORDER_NOT_EXISTS.message, {
        code: OrderErrorCode.ORDER_NOT_EXISTS,
      })
    }
    return order
  }

  private toVo(
    order: OrderSalesOrderEntity,
    quoteRef: { quoteGroupNo: string | null, quoteVersionNo: number | null },
  ): OrderSalesOrderVo {
    return {
      id: order.id,
      orderNo: order.orderNo,
      sourceQuoteId: order.sourceQuoteId,
      quoteGroupNo: quoteRef.quoteGroupNo,
      quoteVersionNo: quoteRef.quoteVersionNo,
      siteId: order.siteId,
      opportunityId: order.opportunityId,
      accountId: order.accountId,
      contactId: order.contactId,
      ownerId: order.ownerId,
      merchandiserId: order.merchandiserId,
      financeId: order.financeId,
      currency: order.currency,
      baseCurrency: order.baseCurrency,
      fxRate: toNumber(order.fxRate),
      rateDirection: order.rateDirection,
      fxLockedAt: order.fxLockedAt,
      totalAmount: toNumber(order.totalAmount),
      totalBaseAmount: toNumber(order.totalBaseAmount),
      paidAmount: toNumber(order.paidAmount),
      refundedAmount: toNumber(order.refundedAmount),
      releaseGateMode: order.releaseGateMode,
      fulfillmentStatus: order.fulfillmentStatus,
      paymentStatus: order.paymentStatus,
      documentStatus: order.documentStatus,
      orderStatus: order.orderStatus,
      closedAt: order.closedAt,
      estimatedCostBaseAmount: null,
      confirmedCostBaseAmount: null,
      grossProfitBaseAmount: null,
      grossMarginRate: null,
      costCompletenessRate: null,
      createTime: order.createTime,
      updateTime: order.updateTime,
    }
  }
}
