/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分批履约与外贸单证服务：批次数量守恒校验、交付确认 Outbox 事件、放单资金门槛与特批放单
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { OutboxService } from '../../../worker/outbox.service'
import type { AfterSalesSkuSummaryItem } from '../../crm/crm.constants'
import { CRM_AFTER_SALES_TASK_TYPE } from '../../crm/crm.constants'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderDocumentEntity } from '../entities/order-document.entity'
import { OrderFulfillmentBatchEntity } from '../entities/order-fulfillment-batch.entity'
import { OrderFulfillmentItemEntity } from '../entities/order-fulfillment-item.entity'
import { OrderPaymentAllocationEntity } from '../entities/order-payment-allocation.entity'
import { OrderPaymentReceiptEntity } from '../entities/order-payment-receipt.entity'
import { OrderReceivablePlanEntity } from '../entities/order-receivable-plan.entity'
import { OrderSalesOrderItemEntity } from '../entities/order-sales-order-item.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import { OrderNameResolver } from '../order-name.resolver'
import {
  ORDER_BATCH_STATUS,
  ORDER_MAIN_STATUS,
  ORDER_DOC_RELEASE_STATUS,
  ORDER_DOCUMENT_STATUS,
  ORDER_OUTBOX_TASKS,
  ORDER_QTY_EPSILON,
  ORDER_RECEIVABLE_STATUS,
  ORDER_RECEIPT_TYPE,
  ORDER_RELEASE_GATE_MODE,
  ORDER_REQUIRED_DOC_TYPES,
} from '../order.constants'
import { exceedsQuantity, toNumber } from '../order.utils'
import type {
  FulfillmentBatchCreateDto,
  FulfillmentBatchUpdateDto,
  OrderDocumentCreateDto,
  OrderDocumentReleaseDto,
  OrderDocumentReleaseResultVo,
  OrderDocumentVo,
  OrderFulfillmentBatchVo,
} from './dto/fulfillment.dto'
import { OrderSalesOrderService } from '../sales/sales-order.service'

@Injectable()
export class OrderFulfillmentService {
  private readonly logger = new Logger(OrderFulfillmentService.name)

  constructor(
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    @InjectRepository(OrderSalesOrderItemEntity)
    private readonly itemRepo: Repository<OrderSalesOrderItemEntity>,
    @InjectRepository(OrderFulfillmentBatchEntity)
    private readonly batchRepo: Repository<OrderFulfillmentBatchEntity>,
    @InjectRepository(OrderFulfillmentItemEntity)
    private readonly batchItemRepo: Repository<OrderFulfillmentItemEntity>,
    @InjectRepository(OrderDocumentEntity)
    private readonly documentRepo: Repository<OrderDocumentEntity>,
    @InjectRepository(OrderReceivablePlanEntity)
    private readonly planRepo: Repository<OrderReceivablePlanEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly outboxService: OutboxService,
    private readonly salesOrderService: OrderSalesOrderService,
    private readonly nameResolver: OrderNameResolver,
  ) {}

  /** 创建分批履约批次：订单行归属与累计出货数量校验后落批次与批次行 */
  async createBatch(
    orderId: string,
    dto: FulfillmentBatchCreateDto,
    userId: string,
  ): Promise<OrderFulfillmentBatchVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    await this.assertItemsBelongToOrder(orderId, dto.items.map(item => item.orderItemId))

    const nextBatchNo = await this.peekNextBatchNo(orderId)
    const status = dto.status ?? ORDER_BATCH_STATUS.PREPARING

    const batch = await this.dataSource.transaction(async (manager) => {
      await this.lockActiveOrder(manager, order.id)
      const saved = await manager.getRepository(OrderFulfillmentBatchEntity).save(
        manager.getRepository(OrderFulfillmentBatchEntity).create({
          orderId,
          batchNo: nextBatchNo,
          plannedShipDate: dto.plannedShipDate ?? null,
          actualShipDate: this.resolveActualShipDate(status, null),
          deliveredAt: status === ORDER_BATCH_STATUS.DELIVERED ? new Date() : null,
          carrierName: dto.carrierName?.trim() ?? null,
          trackingNo: dto.trackingNo?.trim() ?? null,
          status,
        }),
      )

      await manager.getRepository(OrderFulfillmentItemEntity).save(
        dto.items.map(item => manager.getRepository(OrderFulfillmentItemEntity).create({
          batchId: saved.id,
          orderItemId: item.orderItemId,
          shippedQty: item.shippedQty.toFixed(4),
        })),
      )

      // 累计出货数量守恒校验（本批已计入投影前校验，超发即拒）
      await this.assertQuantitiesWithinLimit(manager, orderId)

      if (status === ORDER_BATCH_STATUS.DELIVERED) {
        await this.enqueueDeliveryConfirmed(manager, order, saved.id)
      }

      await this.salesOrderService.refreshFulfillmentProjection(manager, orderId)
      return saved
    })

    this.logger.log(`订单 ${order.orderNo} 创建履约批次 #${batch.batchNo}（${dto.items.length} 行）`)
    return this.loadBatchVo(batch.id)
  }

  /** 更新履约批次：备货/验货/出货状态推进、交付凭证登记与批次行覆盖调整 */
  async updateBatch(
    batchId: string,
    dto: FulfillmentBatchUpdateDto,
    userId: string,
  ): Promise<OrderFulfillmentBatchVo> {
    const batch = await this.batchRepo.findOne({ where: { id: batchId } })
    if (!batch) {
      throw businessError(OrderErrorCode.FULFILLMENT_ITEM_INVALID.message, {
        code: OrderErrorCode.FULFILLMENT_ITEM_INVALID,
      })
    }
    const order = await this.getExists(batch.orderId)
    await this.assertRecordAccess(userId, order)

    if (batch.status === ORDER_BATCH_STATUS.DELIVERED && dto.status !== ORDER_BATCH_STATUS.DELIVERED) {
      throw businessError('已交付批次不允许回退状态', { code: OrderErrorCode.ORDER_STATUS_INVALID })
    }

    const becameDelivered = dto.status === ORDER_BATCH_STATUS.DELIVERED
      && batch.status !== ORDER_BATCH_STATUS.DELIVERED

    await this.dataSource.transaction(async (manager) => {
      await this.lockActiveOrder(manager, order.id)
      const current = await manager.getRepository(OrderFulfillmentBatchEntity).findOne({ where: { id: batch.id } })
      if (current?.status !== batch.status || (dto.items && current.status === ORDER_BATCH_STATUS.DELIVERED))
        throw businessError('批次已变更或已完成交付', { code: OrderErrorCode.ORDER_STATUS_INVALID })
      if (dto.items) {
        await this.assertItemsBelongToOrder(order.id, dto.items.map(item => item.orderItemId))
        // 覆盖式调整批次行：先移除旧分配再落新分配
        await manager.getRepository(OrderFulfillmentItemEntity).delete({ batchId: batch.id })
        await manager.getRepository(OrderFulfillmentItemEntity).save(
          dto.items.map(item => manager.getRepository(OrderFulfillmentItemEntity).create({
            batchId: batch.id,
            orderItemId: item.orderItemId,
            shippedQty: item.shippedQty.toFixed(4),
          })),
        )
      }

      batch.plannedShipDate = dto.plannedShipDate ?? batch.plannedShipDate
      batch.actualShipDate = dto.actualShipDate ?? this.resolveActualShipDate(dto.status, batch.actualShipDate)
      batch.carrierName = dto.carrierName !== undefined ? dto.carrierName?.trim() || null : batch.carrierName
      batch.trackingNo = dto.trackingNo !== undefined ? dto.trackingNo?.trim() || null : batch.trackingNo
      batch.deliveryProofKey = dto.deliveryProofKey !== undefined
        ? dto.deliveryProofKey?.trim() || null
        : batch.deliveryProofKey
      batch.delayReason = dto.delayReason !== undefined ? dto.delayReason?.trim() || null : batch.delayReason
      batch.status = dto.status
      if (becameDelivered) {
        batch.deliveredAt = dto.deliveredAt ? new Date(dto.deliveredAt) : new Date()
      }
      await manager.getRepository(OrderFulfillmentBatchEntity).save(batch)

      if (dto.items) {
        await this.assertQuantitiesWithinLimit(manager, order.id)
      }
      if (becameDelivered) {
        await this.enqueueDeliveryConfirmed(manager, order, batch.id)
      }

      await this.salesOrderService.refreshFulfillmentProjection(manager, order.id)
    })

    this.logger.log(`订单 ${order.orderNo} 履约批次 #${batch.batchNo} 更新为状态 ${dto.status}`)
    return this.loadBatchVo(batch.id)
  }

  /** 上传外贸单证登记：落单证记录并按必需单证齐备口径推进订单单证状态 */
  async uploadDocument(
    orderId: string,
    dto: OrderDocumentCreateDto,
    userId: string,
  ): Promise<OrderDocumentVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    if (dto.batchId) {
      const batch = await this.batchRepo.findOne({ where: { id: dto.batchId, orderId } })
      if (!batch) {
        throw businessError(OrderErrorCode.FULFILLMENT_ITEM_INVALID.message, {
          code: OrderErrorCode.FULFILLMENT_ITEM_INVALID,
        })
      }
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const saved = await manager.getRepository(OrderDocumentEntity).save(
        manager.getRepository(OrderDocumentEntity).create({
          orderId,
          batchId: dto.batchId ?? null,
          docType: dto.docType,
          fileName: dto.fileName.trim(),
          storageKey: dto.storageKey.trim(),
          releaseStatus: ORDER_DOC_RELEASE_STATUS.PENDING_REVIEW,
        }),
      )
      await this.refreshDocumentStatus(manager, orderId)
      return saved
    })

    this.logger.log(`订单 ${order.orderNo} 上传单证类型 ${dto.docType}：${dto.fileName}`)
    return this.toDocumentVo(created, await this.nameResolver.loadMaps({ userIds: [userId] }))
  }

  /**
   * 校验放单资金门槛并执行单证放单：
   * FULL_PAYMENT 校验全款核销，BATCH_PAYMENT 校验本批应收节点结清；
   * 门槛未满足返回阻塞原因、缺口金额与责任角色（不抛错）；特批放单必须填写 overrideReason。
   */
  async releaseDocument(
    docId: string,
    dto: OrderDocumentReleaseDto,
    userId: string,
  ): Promise<OrderDocumentReleaseResultVo> {
    const doc = await this.documentRepo.findOne({ where: { id: docId } })
    if (!doc || doc.releaseStatus === ORDER_DOC_RELEASE_STATUS.RELEASED) {
      throw businessError(OrderErrorCode.ORDER_DOCUMENT_NOT_EXISTS.message, {
        code: OrderErrorCode.ORDER_DOCUMENT_NOT_EXISTS,
      })
    }
    const order = await this.getExists(doc.orderId)
    await this.assertRecordAccess(userId, order)

    const gate = await this.evaluateReleaseGate(order, doc.batchId)
    if (!gate.passed) {
      if (dto.managerOverride === true) {
        if (!dto.overrideReason?.trim()) {
          throw businessError('特批放单必须填写 overrideReason 说明特批原因', {
            code: OrderErrorCode.DOCUMENT_RELEASE_GATE_BLOCKED,
          })
        }
        this.logger.warn(
          `订单 ${order.orderNo} 单证 ${doc.id} 特批放单（门槛未达标：${gate.blockedReason}；特批人 ${userId}）：${dto.overrideReason.trim()}`,
        )
      }
      else {
        this.logger.warn(
          `订单 ${order.orderNo} 单证 ${doc.id} 放单被门槛拦截：${gate.blockedReason}`,
        )
        return {
          released: false,
          blockedReason: gate.blockedReason,
          shortfallAmount: gate.shortfallAmount,
          currency: gate.currency,
          responsibleRole: gate.responsibleRole,
        }
      }
    }

    const released = await this.dataSource.transaction(async (manager) => {
      const current = await manager.getRepository(OrderSalesOrderEntity).findOne({
        where: { id: order.id }, lock: { mode: 'pessimistic_write' },
      })
      if (current?.paidAmount !== order.paidAmount || current.refundedAmount !== order.refundedAmount
        || current.releaseGateMode !== order.releaseGateMode || current.totalBaseAmount !== order.totalBaseAmount) {
        throw businessError('订单资金或放单条件已变动，请重新核对', { code: OrderErrorCode.DOCUMENT_RELEASE_GATE_BLOCKED })
      }
      doc.releaseStatus = ORDER_DOC_RELEASE_STATUS.RELEASED
      doc.releasedBy = userId
      doc.releasedAt = new Date()
      const saved = await manager.getRepository(OrderDocumentEntity).save(doc)
      await this.refreshDocumentStatus(manager, order.id)
      return saved
    })

    this.logger.log(`订单 ${order.orderNo} 单证 ${doc.fileName} 放单完成（操作人 ${userId}）`)
    return {
      released: true,
      document: this.toDocumentVo(released, await this.nameResolver.loadMaps({ userIds: [userId] })),
    }
  }

  // ===== 私有辅助 =====

  /** 放单资金门槛判定：返回是否达标与阻塞上下文 */
  private async evaluateReleaseGate(
    order: OrderSalesOrderEntity,
    batchId: string | null,
  ): Promise<{ passed: boolean, blockedReason: string | null, shortfallAmount: number | null, currency: string | null, responsibleRole: string | null }> {
    if (order.releaseGateMode === ORDER_RELEASE_GATE_MODE.NONE) {
      return { passed: true, blockedReason: null, shortfallAmount: null, currency: null, responsibleRole: null }
    }

    if (order.releaseGateMode === ORDER_RELEASE_GATE_MODE.FULL_PAYMENT) {
      return this.evaluateFullPaymentGate(order)
    }

    // BATCH_PAYMENT：优先校验本批关联应收节点，未关联批次时退回全款口径
    if (batchId) {
      return await this.evaluateBatchPaymentGate(order, batchId)
    }
    return this.evaluateFullPaymentGate(order)
  }

  private evaluateFullPaymentGate(order: OrderSalesOrderEntity) {
    const netPaid = toNumber(order.paidAmount) - toNumber(order.refundedAmount)
    const totalBase = toNumber(order.totalBaseAmount)
    if (netPaid + ORDER_QTY_EPSILON >= totalBase) {
      return { passed: true, blockedReason: null, shortfallAmount: null, currency: null, responsibleRole: null }
    }
    const shortfall = Number((totalBase - netPaid).toFixed(2))
    return {
      passed: false,
      blockedReason: `合同要求先款后放单：待财务确认尾款 ${order.baseCurrency} ${shortfall.toFixed(2)} 到账核销`,
      shortfallAmount: shortfall,
      currency: order.baseCurrency,
      responsibleRole: 'finance',
    }
  }

  private async evaluateBatchPaymentGate(
    order: OrderSalesOrderEntity,
    batchId: string,
  ): Promise<{ passed: boolean, blockedReason: string | null, shortfallAmount: number | null, currency: string | null, responsibleRole: string | null }> {
    // 本批关联应收节点（BATCH_PAYMENT 口径）
    const plans = await this.planRepo.find({ where: { batchId, orderId: order.id } })
    if (plans.length === 0) {
      return this.evaluateFullPaymentGate(order)
    }
    const unsettled = plans.filter(plan => plan.status !== ORDER_RECEIVABLE_STATUS.SETTLED)
    if (unsettled.length === 0) {
      if (toNumber(order.refundedAmount) > 0) {
        // 退款没有批次分配，不可用同一笔余额覆盖多个批次。按原收款汇率逐笔折算。
        const rows = await this.dataSource.createQueryBuilder(OrderPaymentAllocationEntity, 'a')
          .innerJoin(OrderPaymentReceiptEntity, 'r', 'r.id = a.receiptId')
          .where('r.orderId = :orderId AND r.receiptType = :incoming', { orderId: order.id, incoming: ORDER_RECEIPT_TYPE.INCOMING })
          .select('ROUND(SUM(a.allocatedAmount) * r.fxRate, 2)', 'allocated')
          .groupBy('r.id')
          .getRawMany<{ allocated: string }>()
        const allocated = rows.reduce((sum, row) => sum + toNumber(row.allocated), 0)
        const gap = Number((allocated - toNumber(order.paidAmount) + toNumber(order.refundedAmount)).toFixed(2))
        if (!rows.length || gap > 0) {
          return {
            passed: false,
            blockedReason: '退款后净实收无法覆盖或核实全部已核销货款，请财务复核',
            shortfallAmount: rows.length ? gap : null,
            currency: order.baseCurrency,
            responsibleRole: 'finance',
          }
        }
      }
      return { passed: true, blockedReason: null, shortfallAmount: null, currency: null, responsibleRole: null }
    }
    const currency = unsettled[0].currency
    const shortfall = Number(
      unsettled
        .reduce((sum, plan) => sum + toNumber(plan.expectedAmount) - toNumber(plan.allocatedAmount), 0)
        .toFixed(2),
    )
    return {
      passed: false,
      blockedReason: `本批对应货款尚未到账：待财务确认 ${currency} ${shortfall.toFixed(2)} 核销到账`,
      shortfallAmount: shortfall,
      currency,
      responsibleRole: 'finance',
    }
  }

  /** 累计出货数量守恒：各订单行「既有批次 + 本批」出货合计不得超过订单数量 */
  private async assertQuantitiesWithinLimit(manager: EntityManager, orderId: string): Promise<void> {
    const txItemRepo = manager.getRepository(OrderSalesOrderItemEntity)
    const txBatchItemRepo = manager.getRepository(OrderFulfillmentItemEntity)
    const txBatchRepo = manager.getRepository(OrderFulfillmentBatchEntity)

    const orderItems = await txItemRepo.find({ where: { orderId } })
    const orderedMap = new Map(orderItems.map(item => [item.id, toNumber(item.orderedQty)]))

    const batches = await txBatchRepo.find({ where: { orderId } })
    const batchIdSet = new Set(batches.map(batch => batch.id))
    const allocations = await txBatchItemRepo.find({ where: { batchId: In([...batchIdSet]) } })
    const shippedByItem = new Map<string, number>()
    for (const row of allocations) {
      if (!batchIdSet.has(row.batchId)) {
        continue
      }
      shippedByItem.set(
        row.orderItemId,
        (shippedByItem.get(row.orderItemId) ?? 0) + toNumber(row.shippedQty),
      )
    }

    for (const [orderItemId, shippedTotal] of shippedByItem) {
      const ordered = orderedMap.get(orderItemId)
      if (ordered === undefined) {
        throw businessError('出货明细行不属于当前订单', {
          code: OrderErrorCode.FULFILLMENT_ITEM_INVALID,
        })
      }
      if (exceedsQuantity(shippedTotal, ordered)) {
        throw businessError(
          `分批出货数量合计 ${shippedTotal} 超出订单行数量 ${ordered}，变更或溢短装须先走改单审批`,
          { code: OrderErrorCode.FULFILLMENT_QTY_EXCEEDED },
        )
      }
    }
  }

  /** 交付确认事件：同一事务内幂等入队 order.delivery.confirmed，由 CRM 售后模块消费去重创建待办 */
  private async enqueueDeliveryConfirmed(
    manager: EntityManager,
    order: OrderSalesOrderEntity,
    batchId: string,
  ): Promise<void> {
    const batchItems = await manager.getRepository(OrderFulfillmentItemEntity).find({
      where: { batchId },
    })
    const orderItems = await manager.getRepository(OrderSalesOrderItemEntity).find({
      where: { orderId: order.id },
    })
    const itemMap = new Map(orderItems.map(item => [item.id, item]))

    const summaryBySku = new Map<string, AfterSalesSkuSummaryItem>()
    for (const row of batchItems) {
      const item = itemMap.get(row.orderItemId)
      if (!item || item.isCustom || !item.skuId) {
        continue
      }
      const existing = summaryBySku.get(item.skuId)
      if (existing) {
        existing.quantity += toNumber(row.shippedQty)
      }
      else {
        summaryBySku.set(item.skuId, {
          skuId: item.skuId,
          skuCode: item.skuCodeSnapshot ?? undefined,
          productName: item.itemName,
          quantity: toNumber(row.shippedQty),
          unit: item.unit,
        })
      }
    }

    await this.outboxService.enqueue(
      {
        taskType: ORDER_OUTBOX_TASKS.DELIVERY_CONFIRMED,
        idempotencyKey: `order:delivered:${order.id}:${batchId}`,
        connectionKey: `order:${order.id}`,
        isOutbound: false,
        payload: {
          sourceOrderId: order.id,
          accountId: order.accountId ?? '',
          contactId: order.contactId,
          siteId: order.siteId,
          ownerId: order.ownerId,
          fulfillmentBatchId: batchId,
          taskType: CRM_AFTER_SALES_TASK_TYPE.DELIVERY_CONFIRM,
          skuSummary: [...summaryBySku.values()],
        },
      },
      manager,
    )
    this.logger.log(`订单 ${order.orderNo} 批次交付确认事件已入队（batch ${batchId}）`)
  }

  /** 订单单证状态投影：必需单证齐备即待放单，全部单证已放单即已放单 */
  private async refreshDocumentStatus(manager: EntityManager, orderId: string): Promise<void> {
    const docs = await manager.getRepository(OrderDocumentEntity).find({ where: { orderId } })
    const docTypes = new Set(docs.map(doc => doc.docType))
    const requiredUploaded = ORDER_REQUIRED_DOC_TYPES.every(type => docTypes.has(type))
    const allReleased = docs.length > 0
      && docs.every(doc => doc.releaseStatus === ORDER_DOC_RELEASE_STATUS.RELEASED)

    const nextStatus = allReleased
      ? ORDER_DOCUMENT_STATUS.RELEASED
      : requiredUploaded
        ? ORDER_DOCUMENT_STATUS.READY_TO_RELEASE
        : ORDER_DOCUMENT_STATUS.PENDING_DOCS

    const order = await manager.getRepository(OrderSalesOrderEntity).findOne({ where: { id: orderId } })
    if (order && order.documentStatus !== nextStatus) {
      order.documentStatus = nextStatus
      await manager.getRepository(OrderSalesOrderEntity).save(order)
    }
  }

  /** 已出货/已交付状态推导实际出货日期 */
  private async lockActiveOrder(manager: EntityManager, id: string) {
    const order = await manager.getRepository(OrderSalesOrderEntity).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })
    if (order?.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS)
      throw businessError('仅履约中订单可调整批次', { code: OrderErrorCode.ORDER_STATUS_INVALID })
  }

  private resolveActualShipDate(status: number, current: string | null): string | null {
    if (current) {
      return current
    }
    return status === ORDER_BATCH_STATUS.SHIPPED || status === ORDER_BATCH_STATUS.DELIVERED
      ? new Date().toISOString().slice(0, 10)
      : null
  }

  private async assertItemsBelongToOrder(orderId: string, orderItemIds: string[]): Promise<void> {
    const items = await this.itemRepo.find({ where: { id: In(orderItemIds) } })
    const validIds = new Set(
      items.filter(item => item.orderId === orderId).map(item => item.id),
    )
    for (const id of orderItemIds) {
      if (!validIds.has(id)) {
        throw businessError('出货行不存在或不属于当前订单', {
          code: OrderErrorCode.FULFILLMENT_ITEM_INVALID,
        })
      }
    }
  }

  private async peekNextBatchNo(orderId: string): Promise<number> {
    const maxBatchNo = await this.batchRepo
      .createQueryBuilder('b')
      .select('MAX(b.batchNo)', 'max')
      .where('b.orderId = :orderId', { orderId })
      .getRawOne<{ max: string | number | null }>()
    const currentMax = Number(maxBatchNo?.max ?? 0)
    return Number.isFinite(currentMax) && currentMax > 0 ? currentMax + 1 : 1
  }

  private async loadBatchVo(batchId: string): Promise<OrderFulfillmentBatchVo> {
    const batch = await this.batchRepo.findOne({ where: { id: batchId } })
    if (!batch) {
      throw businessError(OrderErrorCode.FULFILLMENT_ITEM_INVALID.message, {
        code: OrderErrorCode.FULFILLMENT_ITEM_INVALID,
      })
    }
    const items = await this.batchItemRepo.find({ where: { batchId } })
    const orderItems = items.length
      ? await this.itemRepo.find({ where: { id: In(items.map(item => item.orderItemId)) } })
      : []
    const itemMap = new Map(orderItems.map(item => [item.id, item]))
    return this.toBatchVo(batch, items, itemMap)
  }

  private toBatchVo(
    batch: OrderFulfillmentBatchEntity,
    items: OrderFulfillmentItemEntity[],
    itemMap: Map<string, OrderSalesOrderItemEntity>,
  ): OrderFulfillmentBatchVo {
    return {
      id: batch.id,
      orderId: batch.orderId,
      batchNo: batch.batchNo,
      plannedShipDate: batch.plannedShipDate,
      actualShipDate: batch.actualShipDate,
      deliveredAt: batch.deliveredAt,
      carrierName: batch.carrierName,
      trackingNo: batch.trackingNo,
      status: batch.status,
      deliveryProofKey: batch.deliveryProofKey,
      delayReason: batch.delayReason,
      items: items.map(row => ({
        id: row.id,
        batchId: row.batchId,
        orderItemId: row.orderItemId,
        itemName: itemMap.get(row.orderItemId)?.itemName,
        skuCodeSnapshot: itemMap.get(row.orderItemId)?.skuCodeSnapshot ?? null,
        shippedQty: toNumber(row.shippedQty),
      })),
      createTime: batch.createTime,
    }
  }

  private toDocumentVo(doc: OrderDocumentEntity, maps: { userNames: Map<string, string> }): OrderDocumentVo {
    return {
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
    }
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

  private async assertRecordAccess(userId: string, order: OrderSalesOrderEntity): Promise<void> {
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: order.siteId,
      ownerId: order.ownerId,
      creatorId: order.creator,
    })
  }
}
