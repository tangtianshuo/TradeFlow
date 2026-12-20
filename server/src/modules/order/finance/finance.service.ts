/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 资金与成本服务：应收计划、实收核销与退款锁汇、预估/确认成本与毛利汇总、改单变更审批
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderChangeRecordEntity } from '../entities/order-change-record.entity'
import { OrderCostItemEntity } from '../entities/order-cost-item.entity'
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
  ORDER_CHANGE_APPROVAL_STATUS,
  ORDER_COST_STAGE,
  ORDER_MAIN_STATUS,
  ORDER_PAYMENT_STATUS,
  ORDER_QTY_EPSILON,
  ORDER_RECEIPT_TYPE,
  ORDER_RECEIVABLE_STATUS,
} from '../order.constants'
import {
  computeBaseAmount,
  computeCostCompleteness,
  computeGrossMargin,
  formatRateDirection,
  toMoneyString,
  toNumber,
} from '../order.utils'
import type {
  OrderChangeApproveDto,
  OrderChangeCreateDto,
  OrderChangeRecordVo,
  OrderCostCreateDto,
  OrderCostItemVo,
  OrderCostSummaryVo,
  OrderPaymentAllocationVo,
  OrderPaymentReceiptVo,
  OrderReceivablePlanVo,
  PaymentReceiptCreateDto,
  ReceivablePlanCreateDto,
} from './dto/finance.dto'
import type { OrderFulfillmentBatchVo } from '../fulfillment/dto/fulfillment.dto'

@Injectable()
export class OrderFinanceService {
  private readonly logger = new Logger(OrderFinanceService.name)

  constructor(
    @InjectRepository(OrderSalesOrderEntity)
    private readonly orderRepo: Repository<OrderSalesOrderEntity>,
    @InjectRepository(OrderSalesOrderItemEntity)
    private readonly itemRepo: Repository<OrderSalesOrderItemEntity>,
    @InjectRepository(OrderFulfillmentBatchEntity)
    private readonly batchRepo: Repository<OrderFulfillmentBatchEntity>,
    @InjectRepository(OrderFulfillmentItemEntity)
    private readonly batchItemRepo: Repository<OrderFulfillmentItemEntity>,
    @InjectRepository(OrderReceivablePlanEntity)
    private readonly planRepo: Repository<OrderReceivablePlanEntity>,
    @InjectRepository(OrderPaymentReceiptEntity)
    private readonly receiptRepo: Repository<OrderPaymentReceiptEntity>,
    @InjectRepository(OrderPaymentAllocationEntity)
    private readonly allocationRepo: Repository<OrderPaymentAllocationEntity>,
    @InjectRepository(OrderCostItemEntity)
    private readonly costRepo: Repository<OrderCostItemEntity>,
    @InjectRepository(OrderChangeRecordEntity)
    private readonly changeRepo: Repository<OrderChangeRecordEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly nameResolver: OrderNameResolver,
  ) {}

  /** 新增应收计划节点（定金/发货款/尾款与到期日） */
  async createReceivablePlan(
    orderId: string,
    dto: ReceivablePlanCreateDto,
    userId: string,
  ): Promise<OrderReceivablePlanVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    if (order.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS) {
      throw businessError('仅进行中的订单允许维护应收计划', { code: OrderErrorCode.ORDER_STATUS_INVALID })
    }

    const created = await this.planRepo.save(this.planRepo.create({
      orderId,
      phaseName: dto.phaseName.trim(),
      batchId: dto.batchId ?? null,
      dueDate: dto.dueDate,
      currency: dto.currency.trim().toUpperCase(),
      expectedAmount: toMoneyString(dto.expectedAmount),
      allocatedAmount: toMoneyString(0),
      status: ORDER_RECEIVABLE_STATUS.PENDING,
    }))
    this.logger.log(`订单 ${order.orderNo} 新增应收节点「${created.phaseName}」${dto.expectedAmount} ${created.currency}`)
    return this.toPlanVo(created)
  }

  /**
   * 登记实收核销或退款支出（逐笔锁定收款汇率）：
   * 核销分配校验节点归属与币种一致、合计不超过实收余额；入账后推进应收节点与订单收款状态投影。
   */
  async createReceipt(
    orderId: string,
    dto: PaymentReceiptCreateDto,
    userId: string,
  ): Promise<OrderPaymentReceiptVo> {
    if (!(dto.fxRate > 0)) {
      throw businessError(OrderErrorCode.FX_RATE_INVALID.message, { code: OrderErrorCode.FX_RATE_INVALID })
    }

    const baseAmount = computeBaseAmount(dto.originalAmount, dto.fxRate)
    if (baseAmount === null) {
      throw businessError(OrderErrorCode.FX_RATE_INVALID.message, { code: OrderErrorCode.FX_RATE_INVALID })
    }

    if (dto.receiptType === ORDER_RECEIPT_TYPE.REFUND && dto.allocations?.length) {
      throw businessError(OrderErrorCode.REFUND_ALLOCATION_FORBIDDEN.message, { code: OrderErrorCode.REFUND_ALLOCATION_FORBIDDEN })
    }
    const totalAllocated = (dto.allocations ?? []).reduce((sum, alloc) => sum + alloc.allocatedAmount, 0)
    if (totalAllocated - ORDER_QTY_EPSILON > dto.originalAmount) {
      throw businessError(OrderErrorCode.RECEIPT_ALLOCATION_EXCEEDED.message, {
        code: OrderErrorCode.RECEIPT_ALLOCATION_EXCEEDED,
      })
    }

    const { receipt, plansById, order } = await this.dataSource.transaction(async (manager) => {
      const txReceiptRepo = manager.getRepository(OrderPaymentReceiptEntity)
      const txAllocationRepo = manager.getRepository(OrderPaymentAllocationEntity)
      const txPlanRepo = manager.getRepository(OrderReceivablePlanEntity)
      const txOrderRepo = manager.getRepository(OrderSalesOrderEntity)

      // 同一订单的收退款串行记账，必须在拿到锁后读取累计值和各计划余额。
      const order = await txOrderRepo.findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
      if (!order)
        throw businessError(OrderErrorCode.ORDER_NOT_EXISTS.message, { code: OrderErrorCode.ORDER_NOT_EXISTS })
      await this.assertRecordAccess(userId, order, manager)
      if (order.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS)
        throw businessError('仅进行中的订单允许登记收退款', { code: OrderErrorCode.ORDER_STATUS_INVALID })
      if (dto.receiptType === ORDER_RECEIPT_TYPE.REFUND
        && baseAmount > toNumber(order.paidAmount) - toNumber(order.refundedAmount) + ORDER_QTY_EPSILON) {
        throw businessError(OrderErrorCode.REFUND_EXCEEDED.message, { code: OrderErrorCode.REFUND_EXCEEDED })
      }
      const baseCurrency = order.baseCurrency
      const plansById = await this.loadAllocationPlans(txPlanRepo, orderId, dto)
      const saved = await txReceiptRepo.save(txReceiptRepo.create({
        orderId,
        receiptType: dto.receiptType,
        currency: dto.currency.trim().toUpperCase(),
        originalAmount: toMoneyString(dto.originalAmount),
        bankFee: toMoneyString(dto.bankFee ?? 0),
        baseCurrency,
        fxRate: toMoneyString(dto.fxRate, 6),
        rateDirection: dto.rateDirection?.trim() ?? formatRateDirection(dto.currency, dto.fxRate, baseCurrency),
        baseAmount: toMoneyString(baseAmount),
        fxLockedAt: new Date(),
        receivedAt: new Date(dto.receivedAt),
        voucherStorageKey: dto.voucherStorageKey?.trim() ?? null,
        verifiedBy: userId,
      }))

      for (const allocation of dto.allocations ?? []) {
        await txAllocationRepo.save(txAllocationRepo.create({
          receiptId: saved.id,
          planId: allocation.planId,
          allocatedAmount: toMoneyString(allocation.allocatedAmount),
        }))

        const plan = plansById.get(allocation.planId)!
        plan.allocatedAmount = toMoneyString(toNumber(plan.allocatedAmount) + allocation.allocatedAmount)
        plan.status = toNumber(plan.allocatedAmount) + ORDER_QTY_EPSILON >= toNumber(plan.expectedAmount)
          ? ORDER_RECEIVABLE_STATUS.SETTLED
          : ORDER_RECEIVABLE_STATUS.PARTIAL
        await txPlanRepo.save(plan)
      }

      const refundedDelta = dto.receiptType === ORDER_RECEIPT_TYPE.REFUND ? baseAmount : 0
      const paidDelta = dto.receiptType === ORDER_RECEIPT_TYPE.INCOMING ? baseAmount : 0
      order.paidAmount = toMoneyString(toNumber(order.paidAmount) + paidDelta)
      order.refundedAmount = toMoneyString(toNumber(order.refundedAmount) + refundedDelta)
      order.paymentStatus = this.resolvePaymentStatus(order)
      await txOrderRepo.save(order)

      return { receipt: saved, plansById, order }
    })

    this.logger.log(
      `订单 ${order.orderNo} ${dto.receiptType === ORDER_RECEIPT_TYPE.REFUND ? '退款支出' : '实收入账'} ${dto.originalAmount} ${dto.currency}（汇率 ${dto.fxRate}，折合 ${baseAmount} ${order.baseCurrency}）`,
    )
    return this.toReceiptVo(
      receipt,
      dto.allocations ?? [],
      plansById,
      await this.nameResolver.loadMaps({ userIds: [userId] }),
    )
  }

  /** 查询订单成本明细与毛利汇总（controller 已挂 order:cost:query 权限） */
  async getCosts(orderId: string, userId: string): Promise<OrderCostSummaryVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    return this.summarize(order)
  }

  /** 录入预估或财务确认成本（逐笔锁定汇率折算本位币） */
  async createCost(orderId: string, dto: OrderCostCreateDto, userId: string): Promise<OrderCostItemVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    if (!(dto.fxRate > 0)) {
      throw businessError(OrderErrorCode.FX_RATE_INVALID.message, { code: OrderErrorCode.FX_RATE_INVALID })
    }
    const baseAmount = computeBaseAmount(dto.originalAmount, dto.fxRate)
    if (baseAmount === null) {
      throw businessError(OrderErrorCode.FX_RATE_INVALID.message, { code: OrderErrorCode.FX_RATE_INVALID })
    }

    const created = await this.costRepo.save(this.costRepo.create({
      orderId,
      costStage: dto.costStage,
      costCategory: dto.costCategory,
      vendorName: dto.vendorName?.trim() ?? null,
      currency: dto.currency.trim().toUpperCase(),
      originalAmount: toMoneyString(dto.originalAmount),
      baseCurrency: order.baseCurrency,
      fxRate: toMoneyString(dto.fxRate, 6),
      rateDirection: dto.rateDirection?.trim() ?? formatRateDirection(dto.currency, dto.fxRate, order.baseCurrency),
      baseAmount: toMoneyString(baseAmount),
      fxLockedAt: new Date(),
      remark: dto.remark?.trim() ?? null,
    }))
    this.logger.log(
      `订单 ${order.orderNo} 录入${dto.costStage === ORDER_COST_STAGE.CONFIRMED ? '财务确认' : '预估'}成本 ${dto.originalAmount} ${dto.currency}`,
    )
    return this.toCostVo(created)
  }

  /** 提交改单变更申请（数量金额/交期/取消/退款差异留痕） */
  async createChange(orderId: string, dto: OrderChangeCreateDto, userId: string): Promise<OrderChangeRecordVo> {
    const order = await this.getExists(orderId)
    await this.assertRecordAccess(userId, order)
    if (order.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS) {
      throw businessError('仅进行中的订单允许提交改单申请', { code: OrderErrorCode.ORDER_STATUS_INVALID })
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const current = await manager.getRepository(OrderSalesOrderEntity).findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
      if (current?.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS)
        throw businessError('仅进行中的订单允许提交改单申请', { code: OrderErrorCode.ORDER_STATUS_INVALID })
      const changes = manager.getRepository(OrderChangeRecordEntity)
      return changes.save(changes.create({
        orderId,
        changeType: dto.changeType,
        diffSnapshot: dto.diffSnapshot,
        reason: dto.reason.trim(),
        approvalStatus: ORDER_CHANGE_APPROVAL_STATUS.PENDING,
      }))
    })
    this.logger.log(`订单 ${order.orderNo} 提交改单申请（类型 ${dto.changeType}）：${dto.reason.trim()}`)
    return this.toChangeVo(created)
  }

  /** 主管审批改单变更：批准的取消变更同步将订单置为已取消 */
  async approveChange(changeId: string, dto: OrderChangeApproveDto, userId: string): Promise<void> {
    const record = await this.changeRepo.findOne({ where: { id: changeId } })
    if (record?.approvalStatus !== ORDER_CHANGE_APPROVAL_STATUS.PENDING) {
      throw businessError(OrderErrorCode.ORDER_CHANGE_NOT_EXISTS.message, {
        code: OrderErrorCode.ORDER_CHANGE_NOT_EXISTS,
      })
    }

    await this.assertRecordAccess(userId, await this.getExists(record.orderId))
    await this.dataSource.transaction(async (manager) => {
      const txChangeRepo = manager.getRepository(OrderChangeRecordEntity)
      const txOrderRepo = manager.getRepository(OrderSalesOrderEntity)

      const active = await txOrderRepo.findOne({ where: { id: record.orderId }, lock: { mode: 'pessimistic_write' } })
      if (active?.orderStatus !== ORDER_MAIN_STATUS.IN_PROGRESS)
        throw businessError('仅进行中的订单允许审批改单', { code: OrderErrorCode.ORDER_STATUS_INVALID })
      const latest = await txChangeRepo.findOne({ where: { id: changeId }, lock: { mode: 'pessimistic_write' } })
      if (latest?.approvalStatus !== ORDER_CHANGE_APPROVAL_STATUS.PENDING)
        throw businessError(OrderErrorCode.ORDER_CHANGE_NOT_EXISTS.message, { code: OrderErrorCode.ORDER_CHANGE_NOT_EXISTS })
      record.approvalStatus = dto.approved
        ? ORDER_CHANGE_APPROVAL_STATUS.APPROVED
        : ORDER_CHANGE_APPROVAL_STATUS.REJECTED
      record.approvedBy = userId
      record.approvalComment = dto.comment?.trim() ?? null
      await txChangeRepo.save(record)

      if (dto.approved && record.changeType === 3) {
        active.orderStatus = ORDER_MAIN_STATUS.CANCELLED
        await txOrderRepo.save(active)
      }
    })
    this.logger.log(`改单记录 ${record.id} 审批${dto.approved ? '通过' : '驳回'}（审批人 ${userId}）`)
  }

  // ===== 供订单详情装配的公开装载器 =====

  /** 装配履约批次 VO（含批次行，供订单全景详情） */
  async loadBatches(orderId: string): Promise<OrderFulfillmentBatchVo[]> {
    const batches = await this.batchRepo.find({ where: { orderId }, order: { batchNo: 'ASC' } })
    if (batches.length === 0) {
      return []
    }
    const items = await this.batchItemRepo.find({
      where: { batchId: In(batches.map(batch => batch.id)) },
    })
    const orderItems = await this.itemRepo.find({ where: { orderId } })
    const itemMap = new Map(orderItems.map(item => [item.id, item]))
    const itemsByBatch = new Map<string, typeof items>()
    for (const row of items) {
      const bucket = itemsByBatch.get(row.batchId) ?? []
      bucket.push(row)
      itemsByBatch.set(row.batchId, bucket)
    }
    return batches.map(batch => ({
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
      items: (itemsByBatch.get(batch.id) ?? []).map(row => ({
        id: row.id,
        batchId: row.batchId,
        orderItemId: row.orderItemId,
        itemName: itemMap.get(row.orderItemId)?.itemName,
        skuCodeSnapshot: itemMap.get(row.orderItemId)?.skuCodeSnapshot ?? null,
        shippedQty: toNumber(row.shippedQty),
      })),
      createTime: batch.createTime,
    }))
  }

  /** 装配实收/退款凭证 VO（含核销分配与节点名，供订单全景详情） */
  async loadReceipts(orderId: string): Promise<OrderPaymentReceiptVo[]> {
    const receipts = await this.receiptRepo.find({ where: { orderId }, order: { createTime: 'ASC' } })
    if (receipts.length === 0) {
      return []
    }
    const allocations = await this.allocationRepo.find({
      where: { receiptId: In(receipts.map(receipt => receipt.id)) },
    })
    const plans = await this.planRepo.find({ where: { orderId } })
    const planMap = new Map(plans.map(plan => [plan.id, plan]))
    const allocByReceipt = new Map<string, OrderPaymentAllocationVo[]>()
    for (const allocation of allocations) {
      const bucket = allocByReceipt.get(allocation.receiptId) ?? []
      bucket.push({
        id: allocation.id,
        receiptId: allocation.receiptId,
        planId: allocation.planId,
        phaseName: planMap.get(allocation.planId)?.phaseName ?? undefined,
        allocatedAmount: toNumber(allocation.allocatedAmount),
      })
      allocByReceipt.set(allocation.receiptId, bucket)
    }

    const verifierIds = receipts.map(receipt => receipt.verifiedBy)
    const maps = await this.nameResolver.loadMaps({ userIds: verifierIds })

    return receipts.map(receipt => ({
      id: receipt.id,
      orderId: receipt.orderId,
      receiptType: receipt.receiptType,
      currency: receipt.currency,
      originalAmount: toNumber(receipt.originalAmount),
      bankFee: toNumber(receipt.bankFee),
      baseCurrency: receipt.baseCurrency,
      fxRate: toNumber(receipt.fxRate),
      rateDirection: receipt.rateDirection,
      baseAmount: toNumber(receipt.baseAmount),
      fxLockedAt: receipt.fxLockedAt,
      receivedAt: receipt.receivedAt,
      voucherStorageKey: receipt.voucherStorageKey,
      verifiedBy: receipt.verifiedBy,
      verifiedByName: maps.userNames.get(receipt.verifiedBy) ?? null,
      allocations: allocByReceipt.get(receipt.id) ?? [],
      createTime: receipt.createTime,
    }))
  }

  /** 订单成本汇总与毛利计算（成本字段权限隔离由调用方控制） */
  async summarize(order: OrderSalesOrderEntity): Promise<OrderCostSummaryVo> {
    const items = await this.costRepo.find({ where: { orderId: order.id }, order: { createTime: 'ASC' } })

    if (items.length === 0) {
      return {
        baseCurrency: order.baseCurrency,
        estimatedCostBaseAmount: null,
        confirmedCostBaseAmount: null,
        totalCostBaseAmount: null,
        grossProfitBaseAmount: null,
        grossMarginRate: null,
        costCompletenessRate: null,
        items: [],
      }
    }

    const estimated = Number(
      items
        .filter(item => item.costStage === ORDER_COST_STAGE.ESTIMATED)
        .reduce((sum, item) => sum + toNumber(item.baseAmount), 0)
        .toFixed(2),
    )
    const confirmed = Number(
      items
        .filter(item => item.costStage === ORDER_COST_STAGE.CONFIRMED)
        .reduce((sum, item) => sum + toNumber(item.baseAmount), 0)
        .toFixed(2),
    )
    const totalCost = Number((estimated + confirmed).toFixed(2))
    const { grossProfitBaseAmount, grossMarginRate } = computeGrossMargin(
      toNumber(order.totalBaseAmount),
      totalCost,
    )

    return {
      baseCurrency: order.baseCurrency,
      estimatedCostBaseAmount: estimated,
      confirmedCostBaseAmount: confirmed,
      totalCostBaseAmount: totalCost,
      grossProfitBaseAmount,
      grossMarginRate,
      costCompletenessRate: computeCostCompleteness(estimated, confirmed),
      items: items.map(item => this.toCostVo(item)),
    }
  }

  toPlanVo(plan: OrderReceivablePlanEntity): OrderReceivablePlanVo {
    return {
      id: plan.id,
      orderId: plan.orderId,
      phaseName: plan.phaseName,
      batchId: plan.batchId,
      dueDate: plan.dueDate,
      currency: plan.currency,
      expectedAmount: toNumber(plan.expectedAmount),
      allocatedAmount: toNumber(plan.allocatedAmount),
      status: plan.status,
      createTime: plan.createTime,
    }
  }

  // ===== 私有辅助 =====

  /** 校验核销分配：节点归属当前订单、币种一致 */
  private async loadAllocationPlans(
    planRepo: Repository<OrderReceivablePlanEntity>,
    orderId: string,
    dto: PaymentReceiptCreateDto,
  ): Promise<Map<string, OrderReceivablePlanEntity>> {
    const planIds = (dto.allocations ?? []).map(alloc => alloc.planId)
    if (planIds.length === 0) {
      return new Map()
    }

    if (new Set(planIds).size !== planIds.length)
      throw businessError(OrderErrorCode.PLAN_ALLOCATION_INVALID.message, { code: OrderErrorCode.PLAN_ALLOCATION_INVALID })
    const plans = await planRepo.find({ where: { orderId, id: In(planIds) } })
    const planMap = new Map(plans.map(plan => [plan.id, plan]))
    for (const allocation of dto.allocations ?? []) {
      const plan = planMap.get(allocation.planId)
      if (plan?.orderId !== orderId) {
        throw businessError(OrderErrorCode.RECEIPT_PLAN_NOT_EXISTS.message, {
          code: OrderErrorCode.RECEIPT_PLAN_NOT_EXISTS,
        })
      }
      if (plan.currency !== dto.currency.trim().toUpperCase()) {
        throw businessError(OrderErrorCode.RECEIPT_CURRENCY_MISMATCH.message, {
          code: OrderErrorCode.RECEIPT_CURRENCY_MISMATCH,
        })
      }
      if (allocation.allocatedAmount > toNumber(plan.expectedAmount) - toNumber(plan.allocatedAmount) + ORDER_QTY_EPSILON)
        throw businessError(OrderErrorCode.PLAN_ALLOCATION_INVALID.message, { code: OrderErrorCode.PLAN_ALLOCATION_INVALID })
    }
    return planMap
  }

  /** 订单收款状态投影：有退款优先呈现，其次按净实收覆盖度判定 */
  private resolvePaymentStatus(order: OrderSalesOrderEntity): number {
    const refunded = toNumber(order.refundedAmount)
    if (refunded > ORDER_QTY_EPSILON) {
      return ORDER_PAYMENT_STATUS.REFUNDED
    }
    const paid = toNumber(order.paidAmount)
    const totalBase = toNumber(order.totalBaseAmount)
    if (totalBase > 0 && paid + ORDER_QTY_EPSILON >= totalBase) {
      return ORDER_PAYMENT_STATUS.SETTLED
    }
    return paid > ORDER_QTY_EPSILON ? ORDER_PAYMENT_STATUS.PARTIAL : ORDER_PAYMENT_STATUS.UNPAID
  }

  private toReceiptVo(
    receipt: OrderPaymentReceiptEntity,
    allocationInputs: { planId: string, allocatedAmount: number }[],
    plansById: Map<string, OrderReceivablePlanEntity>,
    maps: { userNames: Map<string, string> },
  ): OrderPaymentReceiptVo {
    return {
      id: receipt.id,
      orderId: receipt.orderId,
      receiptType: receipt.receiptType,
      currency: receipt.currency,
      originalAmount: toNumber(receipt.originalAmount),
      bankFee: toNumber(receipt.bankFee),
      baseCurrency: receipt.baseCurrency,
      fxRate: toNumber(receipt.fxRate),
      rateDirection: receipt.rateDirection,
      baseAmount: toNumber(receipt.baseAmount),
      fxLockedAt: receipt.fxLockedAt,
      receivedAt: receipt.receivedAt,
      voucherStorageKey: receipt.voucherStorageKey,
      verifiedBy: receipt.verifiedBy,
      verifiedByName: maps.userNames.get(receipt.verifiedBy) ?? null,
      allocations: allocationInputs.map(alloc => ({
        receiptId: receipt.id,
        planId: alloc.planId,
        phaseName: plansById.get(alloc.planId)?.phaseName,
        allocatedAmount: alloc.allocatedAmount,
      })),
      createTime: receipt.createTime,
    }
  }

  private toCostVo(item: OrderCostItemEntity): OrderCostItemVo {
    return {
      id: item.id,
      orderId: item.orderId,
      costStage: item.costStage,
      costCategory: item.costCategory,
      vendorName: item.vendorName,
      currency: item.currency,
      originalAmount: toNumber(item.originalAmount),
      baseCurrency: item.baseCurrency,
      fxRate: toNumber(item.fxRate),
      rateDirection: item.rateDirection,
      baseAmount: toNumber(item.baseAmount),
      fxLockedAt: item.fxLockedAt,
      remark: item.remark,
      createTime: item.createTime,
    }
  }

  private toChangeVo(record: OrderChangeRecordEntity): OrderChangeRecordVo {
    return {
      id: record.id,
      orderId: record.orderId,
      changeType: record.changeType,
      diffSnapshot: record.diffSnapshot,
      reason: record.reason,
      approvalStatus: record.approvalStatus,
      approvedBy: record.approvedBy,
      approvedAt: record.approvalStatus !== ORDER_CHANGE_APPROVAL_STATUS.PENDING
        ? record.updateTime
        : null,
      createTime: record.createTime,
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

  private async assertRecordAccess(userId: string, order: OrderSalesOrderEntity, manager?: EntityManager): Promise<void> {
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: order.siteId,
      ownerId: order.ownerId,
      creatorId: order.creator,
    }, manager)
  }
}
