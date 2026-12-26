/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 多版本报价服务：草稿/版本派生、SKU 快照冻结、双语 PDF 生成、异常审批、正式发出与买家确认复核
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { createHash, randomUUID } from 'node:crypto'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import type {
  BuyerConfirmationCreateDto,
  ConfirmationReviewDto,
  OrderBuyerConfirmationVo,
  OrderQuoteApprovalVo,
  OrderQuoteGeneratePdfResultVo,
  OrderQuoteItemVo,
  OrderQuoteVo,
  QuoteApproveDto,
  QuoteGeneratePdfDto,
  QuotePageDto,
  QuoteSaveDto,
  QuoteSendDto,
  QuoteSubmitApprovalDto,
} from './dto/quote.dto'
import type { QuoteMailSendPayload } from './quote-mail-send.handler'
import { QuotePdfRenderer } from './quote-pdf.renderer'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { CrmMailPortRegistry } from '../../crm/crm-ports.registry'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { OrderBuyerConfirmationEntity } from '../entities/order-buyer-confirmation.entity'
import { OrderQuoteApprovalEntity } from '../entities/order-quote-approval.entity'
import { OrderQuoteItemEntity } from '../entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { OrderSalesOrderEntity } from '../entities/order-sales-order.entity'
import { OrderErrorCode } from '../error-codes'
import { OrderNameResolver } from '../order-name.resolver'
import type { OrderNameMaps } from '../order-name.resolver'
import { applyOrderScope } from '../order-scope'
import {
  ORDER_CONFIRMATION_EVIDENCE_TYPE,
  ORDER_CONFIRMATION_REVIEW_STATUS,
  ORDER_CONFIRMATION_PREFIX,
  ORDER_EVIDENCE_MAX_BYTES,
  ORDER_OUTBOX_TASKS,
  ORDER_PDF_DOC_KIND,
  ORDER_PDF_TEMPLATE_LANG,
  ORDER_QUOTE_APPROVAL_STATUS,
  ORDER_QUOTE_MIN_MARGIN_RATE,
  ORDER_QUOTE_PDF_PREFIX,
  ORDER_QUOTE_STATUS,
} from '../order.constants'
import {
  computeLineAmount,
  computeQuoteTotals,
  generateOrderBizNo,
  hasBuyerEvidence,
  isQuoteVersionFrozen,
  requiresManagerReviewForQuote,
  requiresQuoteApproval,
  toMoneyString,
  toNumber,
} from '../order.utils'
import { ORDER_PERMISSION_CODES } from '../permissions'

@Injectable()
export class OrderQuoteService {
  private readonly logger = new Logger(OrderQuoteService.name)

  constructor(
    @InjectRepository(OrderQuoteEntity)
    private readonly quoteRepo: Repository<OrderQuoteEntity>,
    @InjectRepository(OrderQuoteItemEntity)
    private readonly quoteItemRepo: Repository<OrderQuoteItemEntity>,
    @InjectRepository(OrderQuoteApprovalEntity)
    private readonly approvalRepo: Repository<OrderQuoteApprovalEntity>,
    @InjectRepository(OrderBuyerConfirmationEntity)
    private readonly confirmationRepo: Repository<OrderBuyerConfirmationEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly skuVersionRepo: Repository<PimSkuVersionEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
    private readonly nameResolver: OrderNameResolver,
    private readonly renderer: QuotePdfRenderer,
    private readonly mailPortRegistry: CrmMailPortRegistry,
    private readonly outboxService: OutboxService,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    @Optional()
    private readonly permissionService?: PermissionService,
  ) {}

  /** 分页检索多版本报价（受站点与团队/个人数据范围约束） */
  async getPage(dto: QuotePageDto, userId: string): Promise<PageResult<OrderQuoteVo>> {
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

    const qb = this.quoteRepo.createQueryBuilder('q').orderBy('q.updateTime', 'DESC')

    applyOrderScope(qb, scope)

    if (dto.siteId)
      qb.andWhere('q.siteId = :siteId', { siteId: dto.siteId })
    if (dto.opportunityId)
      qb.andWhere('q.opportunityId = :opportunityId', { opportunityId: dto.opportunityId })
    if (dto.quoteGroupNo)
      qb.andWhere('q.quoteGroupNo = :quoteGroupNo', { quoteGroupNo: dto.quoteGroupNo })
    if (dto.status !== undefined)
      qb.andWhere('q.status = :status', { status: dto.status })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('q.quoteGroupNo ILIKE :kw', { kw: `%${keyword}%` })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    // 在分页后批量读取每个报价的最新确认，避免逐行查询或关联导致总数膨胀。
    const latest = records.length
      ? await this.confirmationRepo.createQueryBuilder('c')
          .distinctOn(['c.quoteId'])
          .where({ quoteId: In(records.map(row => row.id)) })
          .orderBy('c.quoteId', 'ASC')
          .addOrderBy('c.createTime', 'DESC')
          .addOrderBy('c.id', 'DESC')
          .getMany()
      : []
    const byQuote = new Map(latest.map(row => [row.quoteId, row]))
    const maps = await this.nameResolver.loadMaps({
      siteIds: records.map(r => r.siteId),
      accountIds: records.map(r => r.accountId),
      userIds: [...records.map(r => r.ownerId), ...latest.map(c => c.reviewedBy)],
      opportunityIds: records.map(r => r.opportunityId),
    })

    return {
      list: records.map((quote) => {
        const confirmation = byQuote.get(quote.id)
        const vo = this.toVo(quote, maps)
        vo.latestConfirmation = confirmation ? this.toConfirmationVo(confirmation, maps) : null
        return vo
      }),
      total,
    }
  }

  /** 报价版本详情：明细行、审批记录、买家确认、同组历史版本与转单结果 */
  async getDetail(id: string, userId: string): Promise<OrderQuoteVo> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)

    const [items, approvals, confirmations, siblings, convertedOrder] = await Promise.all([
      this.quoteItemRepo.find({ where: { quoteId: id }, order: { lineNo: 'ASC' } }),
      this.approvalRepo.find({ where: { quoteId: id }, order: { createTime: 'DESC' } }),
      this.confirmationRepo.find({ where: { quoteId: id }, order: { createTime: 'DESC', id: 'DESC' } }),
      this.quoteRepo.find({
        where: { quoteGroupNo: quote.quoteGroupNo },
        order: { versionNo: 'ASC' },
      }),
      this.dataSource.getRepository(OrderSalesOrderEntity).findOne({ where: { sourceQuoteId: id } }),
    ])

    const maps = await this.nameResolver.loadMaps({
      siteIds: [quote.siteId],
      accountIds: [quote.accountId],
      userIds: [quote.ownerId],
      opportunityIds: [quote.opportunityId],
    })

    const vo = this.toVo(quote, maps)
    vo.items = items.map(item => this.toItemVo(item))
    vo.approvals = approvals.map(approval => this.toApprovalVo(approval, maps))
    vo.confirmations = confirmations.map(confirmation => this.toConfirmationVo(confirmation, maps))
    vo.latestConfirmation = vo.confirmations[0] ?? null
    vo.siblings = siblings.map(sibling => this.toVo(sibling, maps))
    if (convertedOrder) {
      vo.convertedOrderId = convertedOrder.id
      vo.convertedOrderNo = convertedOrder.orderNo
    }
    return vo
  }

  /** 新建报价草稿：标准 SKU 行冻结版本快照，OEM 行自由填写 */
  async create(dto: QuoteSaveDto, userId: string): Promise<OrderQuoteVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    await this.assertAccountExists(dto.accountId)

    const created = await this.dataSource.transaction(manager => this.createDraft(manager, dto, userId))
    this.logger.log(`新建报价草稿 ${created.quoteGroupNo} v${created.versionNo}（${created.id}）`)
    return this.getDetail(created.id, userId)
  }

  /** 交易内部使用，调用方在同一事务中校验站点、客户和商机归属。 */
  async createDraft(manager: EntityManager, dto: QuoteSaveDto, userId: string, previous?: OrderQuoteEntity) {
    if (previous) {
      await this.lockVersion(manager, previous)
      if (previous.status !== ORDER_QUOTE_STATUS.DRAFT) throw businessError('只能重新核算草稿')
    }
    const quote = manager.getRepository(OrderQuoteEntity).create({
      id: previous?.id,
      quoteGroupNo: previous?.quoteGroupNo ?? generateOrderBizNo('QT'),
      pdfStorageKey: null, pdfSha256: null,
      versionNo: 1,
      opportunityId: dto.opportunityId,
      siteId: dto.siteId,
      accountId: dto.accountId ?? null,
      ownerId: userId,
      incoterm: dto.incoterm.trim().toUpperCase(),
      namedPlace: dto.namedPlace?.trim() ?? '',
      paymentTerms: dto.paymentTerms?.trim() ?? '',
      leadTimeDays: dto.leadTimeDays,
      validUntil: new Date(dto.validUntil),
      currency: dto.currency.trim().toUpperCase(),
      freightAmount: toMoneyString(dto.freightAmount),
      sampleFee: toMoneyString(dto.sampleFee),
      estimatedMarginRate: dto.estimatedMarginRate != null
        ? toMoneyString(dto.estimatedMarginRate, 4)
        : null,
      status: ORDER_QUOTE_STATUS.DRAFT,
    })

    const totals = computeQuoteTotals(dto.items, dto.freightAmount, dto.sampleFee)
    quote.totalAmount = toMoneyString(totals.totalAmount)
    const saved = await manager.getRepository(OrderQuoteEntity).save(quote)

    if (previous) await manager.delete(OrderQuoteItemEntity, { quoteId: previous.id })
    const itemEntities = await this.buildItemEntities(manager, saved.id, dto.items, totals.lineAmounts)
    await manager.getRepository(OrderQuoteItemEntity).save(itemEntities)
    return saved
  }

  /** 编辑草稿或基于已发出报价派生 versionNo + 1 新版本（原版本自动置为已替代） */
  async update(id: string, dto: QuoteSaveDto, userId: string): Promise<OrderQuoteVo> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)
    await this.assertAccountExists(dto.accountId)

    const deriveNewVersion = dto.createNewVersion === true
    if (!deriveNewVersion && quote.status !== ORDER_QUOTE_STATUS.DRAFT) {
      throw businessError(OrderErrorCode.QUOTE_FROZEN_IMMUTABLE.message, {
        code: OrderErrorCode.QUOTE_FROZEN_IMMUTABLE,
      })
    }

    const totals = computeQuoteTotals(dto.items, dto.freightAmount, dto.sampleFee)
    const nextVersionNo = deriveNewVersion
      ? await this.peekNextVersionNo(quote.quoteGroupNo)
      : quote.versionNo

    const targetId = await this.dataSource.transaction(async (manager) => {
      await this.lockVersion(manager, quote)
      const txQuoteRepo = manager.getRepository(OrderQuoteEntity)
      const txItemRepo = manager.getRepository(OrderQuoteItemEntity)

      const base = {
        opportunityId: dto.opportunityId,
        siteId: dto.siteId,
        accountId: dto.accountId ?? null,
        incoterm: dto.incoterm.trim().toUpperCase(),
        namedPlace: dto.namedPlace?.trim() ?? '',
        paymentTerms: dto.paymentTerms?.trim() ?? '',
        leadTimeDays: dto.leadTimeDays,
        validUntil: new Date(dto.validUntil),
        currency: dto.currency.trim().toUpperCase(),
        freightAmount: toMoneyString(dto.freightAmount),
        sampleFee: toMoneyString(dto.sampleFee),
        totalAmount: toMoneyString(totals.totalAmount),
        estimatedMarginRate: dto.estimatedMarginRate != null
          ? toMoneyString(dto.estimatedMarginRate, 4)
          : null,
      }

      if (!deriveNewVersion) {
        quote.versionNo = nextVersionNo
        Object.assign(quote, base, { pdfStorageKey: null, pdfSha256: null })
        await txQuoteRepo.save(quote)
        await txItemRepo.delete({ quoteId: quote.id })
        const items = await this.buildItemEntities(manager, quote.id, dto.items, totals.lineAmounts)
        await txItemRepo.save(items)
        this.logger.log(`原地编辑报价 ${quote.quoteGroupNo} v${quote.versionNo}（${quote.id}）`)
        return quote.id
      }

      // 派生新版本：原版本自动置为已替代，新版回到草稿态并清空发送/冻结痕迹
      if (quote.status === ORDER_QUOTE_STATUS.PENDING_APPROVAL) {
        await manager.getRepository(OrderQuoteApprovalEntity).update(
          { quoteId: quote.id, status: ORDER_QUOTE_APPROVAL_STATUS.PENDING },
          { status: ORDER_QUOTE_APPROVAL_STATUS.REJECTED, comment: '原报价已派生新版本，审批自动终止', decidedAt: new Date() },
        )
      }
      if (quote.status !== ORDER_QUOTE_STATUS.SUPERSEDED) {
        quote.status = ORDER_QUOTE_STATUS.SUPERSEDED
        await txQuoteRepo.save(quote)
      }

      const derived = txQuoteRepo.create({
        ...base,
        quoteGroupNo: quote.quoteGroupNo,
        versionNo: nextVersionNo,
        ownerId: quote.ownerId ?? userId,
        status: ORDER_QUOTE_STATUS.DRAFT,
        pdfStorageKey: null,
        pdfSha256: null,
        mailMessageId: null,
        sentAt: null,
        frozenAt: null,
      })
      const savedDerived = await txQuoteRepo.save(derived)
      const items = await this.buildItemEntities(manager, savedDerived.id, dto.items, totals.lineAmounts)
      await txItemRepo.save(items)
      this.logger.log(`派生报价新版本 ${savedDerived.quoteGroupNo} v${savedDerived.versionNo}（${savedDerived.id}）`)
      return savedDerived.id
    })

    return this.getDetail(targetId, userId)
  }

  /** 生成中英文双语正式报价 / 形式发票 PDF，写入私有存储并回写存储键与 SHA-256 */
  async generatePdf(
    id: string,
    dto: QuoteGeneratePdfDto,
    userId: string,
    expectedRevision?: number,
  ): Promise<OrderQuoteGeneratePdfResultVo> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)

    if (expectedRevision !== undefined && quote.updateTime.getTime() !== expectedRevision) throw businessError('报价已变更，请刷新重试')
    return this.renderVersion(quote, dto)
  }

  private async renderVersion(quote: OrderQuoteEntity, dto: QuoteGeneratePdfDto): Promise<OrderQuoteGeneratePdfResultVo> {
    const id = quote.id
    if (isQuoteVersionFrozen(quote.status) || quote.mailMessageId)
      throw businessError('已冻结或投递中的报价不可重新生成 PDF', { code: OrderErrorCode.QUOTE_FROZEN_IMMUTABLE })
    const maps = await this.nameResolver.loadMaps({
      accountIds: [quote.accountId],
      userIds: [quote.ownerId],
    })

    const items = await this.quoteItemRepo.find({ where: { quoteId: id }, order: { lineNo: 'ASC' } })
    const { buffer, sha256 } = await this.renderer.render({
      docKind: dto.docKind ?? ORDER_PDF_DOC_KIND.QUOTE,
      templateLang: dto.templateLang ?? ORDER_PDF_TEMPLATE_LANG.BILINGUAL,
      quoteGroupNo: quote.quoteGroupNo,
      versionNo: quote.versionNo,
      issueDate: new Date(),
      validUntil: quote.validUntil,
      incoterm: quote.incoterm,
      namedPlace: quote.namedPlace,
      paymentTerms: quote.paymentTerms,
      leadTimeDays: quote.leadTimeDays,
      currency: quote.currency,
      freightAmount: toNumber(quote.freightAmount),
      sampleFee: toNumber(quote.sampleFee),
      totalAmount: toNumber(quote.totalAmount),
      buyerCompanyName: quote.accountId ? maps.companyNames.get(quote.accountId) ?? null : null,
      ownerName: quote.ownerId ? maps.userNames.get(quote.ownerId) ?? null : null,
      items: items.map(item => ({
        lineNo: item.lineNo,
        skuCode: item.skuCodeSnapshot,
        itemName: item.itemName,
        quantity: toNumber(item.quantity),
        unit: item.unit,
        unitPrice: toNumber(item.unitPrice),
        lineAmount: toNumber(item.lineAmount),
      })),
    })

    const storageKey = `${ORDER_QUOTE_PDF_PREFIX}/${quote.siteId}/${quote.id}/${quote.quoteGroupNo}_v${quote.versionNo}_${sha256}.pdf`
    await this.storageService.putObject(storageKey, buffer, { contentType: 'application/pdf' })

    await this.dataSource.transaction(async (manager) => {
      const current = await this.lockVersion(manager, quote)
      current.pdfStorageKey = storageKey
      current.pdfSha256 = sha256
      await manager.getRepository(OrderQuoteEntity).save(current)
    })
    this.logger.log(`报价 ${quote.quoteGroupNo} v${quote.versionNo} 生成 PDF：${storageKey}`)

    return { quoteId: quote.id, pdfStorageKey: storageKey, pdfSha256: sha256 }
  }

  /** 提交异常报价审批：仅草稿态，提交后进入待审批 */
  async submitApproval(id: string, dto: QuoteSubmitApprovalDto, userId: string): Promise<void> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)
    if (quote.status !== ORDER_QUOTE_STATUS.DRAFT) {
      throw businessError('仅草稿状态的报价允许提交异常审批', {
        code: OrderErrorCode.QUOTE_STATUS_INVALID,
      })
    }

    await this.dataSource.transaction(async (manager) => {
      const txApprovalRepo = manager.getRepository(OrderQuoteApprovalEntity)
      await this.lockVersion(manager, quote)
      const txQuoteRepo = manager.getRepository(OrderQuoteEntity)
      await txApprovalRepo.save(txApprovalRepo.create({
        quoteId: quote.id,
        triggerReason: dto.triggerReason.trim() || this.buildDefaultTriggerReason(quote),
        status: ORDER_QUOTE_APPROVAL_STATUS.PENDING,
      }))
      quote.status = ORDER_QUOTE_STATUS.PENDING_APPROVAL
      await txQuoteRepo.save(quote)
    })
    this.logger.log(`报价 ${quote.quoteGroupNo} v${quote.versionNo} 提交异常审批：${dto.triggerReason}`)
  }

  /** 主管审批异常报价：通过进入待发送，驳回退回草稿 */
  async approve(id: string, dto: QuoteApproveDto, userId: string): Promise<void> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)
    if (quote.status !== ORDER_QUOTE_STATUS.PENDING_APPROVAL) {
      throw businessError('仅待审批状态的报价允许审批操作', {
        code: OrderErrorCode.QUOTE_STATUS_INVALID,
      })
    }

    const pending = await this.approvalRepo.findOne({
      where: { quoteId: id, status: ORDER_QUOTE_APPROVAL_STATUS.PENDING },
      order: { createTime: 'DESC' },
    })
    if (!pending) {
      throw businessError(OrderErrorCode.QUOTE_CONFIRMATION_NOT_EXISTS.message, {
        code: OrderErrorCode.QUOTE_CONFIRMATION_NOT_EXISTS,
      })
    }

    await this.dataSource.transaction(async (manager) => {
      const txApprovalRepo = manager.getRepository(OrderQuoteApprovalEntity)
      await this.lockVersion(manager, quote)
      const txQuoteRepo = manager.getRepository(OrderQuoteEntity)

      pending.approverId = userId
      pending.status = dto.approved
        ? ORDER_QUOTE_APPROVAL_STATUS.APPROVED
        : ORDER_QUOTE_APPROVAL_STATUS.REJECTED
      pending.comment = dto.comment?.trim() ?? null
      pending.decidedAt = new Date()
      await txApprovalRepo.save(pending)

      quote.status = dto.approved ? ORDER_QUOTE_STATUS.READY_TO_SEND : ORDER_QUOTE_STATUS.DRAFT
      await txQuoteRepo.save(quote)
    })
    this.logger.log(
      `报价 ${quote.quoteGroupNo} v${quote.versionNo} 异常审批${dto.approved ? '通过' : '驳回'}（审批人 ${userId}）`,
    )
  }

  /** 正式发送报价：OFFLINE 补录即时冻结；MAIL 通道入队异步投递，SMTP 明确接受后方可冻结版本 */
  async send(id: string, dto: QuoteSendDto, userId: string): Promise<void> {
    let quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)

    const marginRate = quote.estimatedMarginRate != null ? toNumber(quote.estimatedMarginRate) : null
    if (
      dto.autoApproveIfPermitted === true
      && quote.status === ORDER_QUOTE_STATUS.DRAFT
      && !quote.mailMessageId
      && requiresQuoteApproval(marginRate)
    ) {
      const codes = this.permissionService
        ? await this.permissionService.getUserPermissionCodes(userId)
        : []
      if (codes.includes(ORDER_PERMISSION_CODES.QUOTE_APPROVE)) {
        if (dto.channel === 'MAIL') {
          if (!this.mailPortRegistry.hasPort()) {
            throw businessError(OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE.message, {
              code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE,
            })
          }
          if (!dto.recipientEmail) {
            throw businessError('邮件通道发送必须指定买家收件邮箱', {
              code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE,
            })
          }
        }
        let autoApproved = false
        quote = await this.dataSource.transaction(async (manager) => {
          const current = await this.lockVersion(manager, quote)
          const lockedMarginRate = current.estimatedMarginRate != null ? toNumber(current.estimatedMarginRate) : null
          if (
            current.status !== ORDER_QUOTE_STATUS.DRAFT
            || Boolean(current.mailMessageId)
            || !requiresQuoteApproval(lockedMarginRate)
          ) {
            return current
          }
          const txApprovalRepo = manager.getRepository(OrderQuoteApprovalEntity)
          const now = new Date()
          await txApprovalRepo.save(
            txApprovalRepo.create({
              quoteId: current.id,
              triggerReason: '单人模式发送报价自动提审',
              approverId: userId,
              status: ORDER_QUOTE_APPROVAL_STATUS.APPROVED,
              comment: '单人持审批权限合并自审通过',
              decidedAt: now,
              creator: userId,
              updater: userId,
            }),
          )
          current.status = ORDER_QUOTE_STATUS.READY_TO_SEND
          autoApproved = true
          return manager.getRepository(OrderQuoteEntity).save(current)
        })
        if (autoApproved)
          this.logger.log(`报价 ${quote.quoteGroupNo} v${quote.versionNo} 单人持审批权限合并自审通过（${userId}）`)
      }
    }

    this.assertSendable(quote)
    await this.dispatch(quote, dto, userId)
  }

  assertSendable(quote: OrderQuoteEntity) {
    if (quote.status === ORDER_QUOTE_STATUS.PENDING_APPROVAL) {
      throw businessError('异常报价审批进行中，须主管审批后方可正式发出', {
        code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED,
      })
    }
    if (isQuoteVersionFrozen(quote.status)) {
      throw businessError(OrderErrorCode.QUOTE_FROZEN_IMMUTABLE.message, {
        code: OrderErrorCode.QUOTE_FROZEN_IMMUTABLE,
      })
    }
    // 异常报价（低毛利率）未经主管审批不得正式发出
    if (
      quote.status !== ORDER_QUOTE_STATUS.READY_TO_SEND
      && requiresQuoteApproval(quote.estimatedMarginRate != null ? toNumber(quote.estimatedMarginRate) : null)
    ) {
      throw businessError(
        `预估毛利率低于阈值 ${ORDER_QUOTE_MIN_MARGIN_RATE * 100}%，须先提交异常审批并通过后方可发出`,
        { code: OrderErrorCode.QUOTE_APPROVAL_REQUIRED },
      )
    }

    if (quote.mailMessageId)
      throw businessError('邮件正在投递，请核查邮件状态', { code: OrderErrorCode.QUOTE_STATUS_INVALID })
  }

  private async dispatch(quote: OrderQuoteEntity, dto: QuoteSendDto, userId: string) {
    const id = quote.id
    if (dto.channel === 'MAIL') {
      if (!this.mailPortRegistry.hasPort()) {
        throw businessError(OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE.message, {
          code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE,
        })
      }
      if (!dto.recipientEmail) {
        throw businessError('邮件通道发送必须指定买家收件邮箱', { code: OrderErrorCode.QUOTE_SEND_CHANNEL_UNAVAILABLE })
      }
      // 无 PDF 当场补生成，投递任务携带最新版本附件
      const pdfStorageKey = quote.pdfStorageKey ?? (await this.renderVersion(quote, {})).pdfStorageKey

      // 分钟桶幂等键：同分钟重复点击去重；跨分钟允许重发（失败/未知任务可人工核查后重放）
      const bucket = new Date().toISOString().slice(0, 16)
      const fileRef = createHash('sha256').update(pdfStorageKey).digest('hex')
      await this.outboxService.enqueue({
        taskType: ORDER_OUTBOX_TASKS.QUOTE_MAIL_SEND,
        idempotencyKey: `order:quote:mail:${quote.id}:${bucket}:${fileRef}`,
        isOutbound: true,
        payload: {
          quoteId: quote.id,
          pdfStorageKey,
          recipientEmail: dto.recipientEmail,
          senderIdentityId: dto.senderIdentityId ?? null,
          subject: dto.subject?.trim() ?? null,
          bodyHtml: dto.bodyHtml?.trim() ? dto.bodyHtml : null,
          actorId: userId,
        } satisfies QuoteMailSendPayload,
      })
      this.logger.log(
        `报价 ${quote.quoteGroupNo} v${quote.versionNo} 已入队邮件投递（收件 ${dto.recipientEmail}），SMTP 接受后冻结版本`,
      )
      return
    }

    const pdfStorageKey = quote.pdfStorageKey ?? (await this.renderVersion(quote, {})).pdfStorageKey
    const snapshot = quote.pdfStorageKey ? quote : await this.getExists(id)
    await this.dataSource.transaction(async (manager) => {
      const current = await this.lockVersion(manager, snapshot)
      if (current.status !== quote.status || current.estimatedMarginRate !== quote.estimatedMarginRate || current.mailMessageId)
        throw businessError('报价状态已变更', { code: OrderErrorCode.QUOTE_STATUS_INVALID })
      if (current.pdfStorageKey !== pdfStorageKey)
        throw businessError('报价附件已变更', { code: OrderErrorCode.QUOTE_STATUS_INVALID })
      current.sentAt = current.frozenAt = new Date()
      current.status = ORDER_QUOTE_STATUS.SENT
      await manager.getRepository(OrderQuoteEntity).save(current)
    })

    if (dto.offlineProofNote?.trim()) {
      this.logger.log(
        `报价 ${quote.quoteGroupNo} v${quote.versionNo} 线下发送补录凭证：${dto.offlineProofNote.trim()}`,
      )
    }
    this.logger.log(`报价 ${quote.quoteGroupNo} v${quote.versionNo} 已正式发出并冻结`)
  }

  /** 登记买家确认凭证：旧版/过期版本确认自动进入待复核 */
  async registerBuyerConfirmation(
    id: string,
    dto: BuyerConfirmationCreateDto,
    userId: string,
  ): Promise<OrderBuyerConfirmationVo> {
    const quote = await this.getExists(id)
    await this.assertRecordAccess(userId, quote)
    const confirmableStatuses = [
      ORDER_QUOTE_STATUS.SENT,
      ORDER_QUOTE_STATUS.SUPERSEDED,
      ORDER_QUOTE_STATUS.EXPIRED,
    ]
    if (!confirmableStatuses.includes(quote.status as never)) {
      throw businessError('仅已正式发出、已替代或已过期版本的报价允许登记买家确认', {
        code: OrderErrorCode.QUOTE_STATUS_INVALID,
      })
    }

    const byMail = dto.evidenceType === ORDER_CONFIRMATION_EVIDENCE_TYPE.MAIL_REPLY
    let key = dto.evidenceStorageKey?.trim() ?? null
    let uploaded = false
    if (dto.evidenceBase64 !== undefined && dto.evidenceBase64 !== null) {
      if (byMail || key || dto.mailMessageId)
        throw businessError('请只提供一种确认凭证', { code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED })
      const bytes = Buffer.from(dto.evidenceBase64, 'base64')
      const extension = bytes.subarray(0, 5).toString() === '%PDF-'
        ? 'pdf'
        : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'png'
          : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : null
      if (!extension || bytes.length > ORDER_EVIDENCE_MAX_BYTES || bytes.toString('base64') !== dto.evidenceBase64)
        throw businessError('确认凭证须为 5 MiB 以内的 PDF、JPEG 或 PNG 文件', { code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED })
      key = `${ORDER_CONFIRMATION_PREFIX}/${quote.siteId}/${quote.id}/${randomUUID()}.${extension}`
      await this.storageService.putObject(key, bytes)
      uploaded = true
    }
    else {
      const verified = hasBuyerEvidence(dto, quote) && (byMail
        ? !key && await this.mailPortRegistry.getPort()?.verifyBuyerReply?.(dto.mailMessageId!, quote.siteId, quote.opportunityId, userId)
        : !dto.mailMessageId && await this.storageService.exists(key!))
      if (!verified)
        throw businessError(OrderErrorCode.QUOTE_EVIDENCE_REQUIRED.message, { code: OrderErrorCode.QUOTE_EVIDENCE_REQUIRED })
    }
    const requiresReview = requiresManagerReviewForQuote(quote.status, quote.validUntil)
    const confirmation = this.confirmationRepo.create({
      quoteId: quote.id,
      evidenceType: dto.evidenceType,
      mailMessageId: byMail ? dto.mailMessageId! : null,
      evidenceStorageKey: byMail ? null : key,
      requiresManagerReview: requiresReview,
      reviewStatus: requiresReview
        ? ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW
        : ORDER_CONFIRMATION_REVIEW_STATUS.PASSED,
      confirmedAt: dto.confirmedAt ? new Date(dto.confirmedAt) : new Date(),
    })
    let created: OrderBuyerConfirmationEntity
    try {
      created = await this.confirmationRepo.save(confirmation)
    }
    catch (error) {
      if (uploaded && key)
        await this.storageService.deleteObject(key).catch(() => this.logger.warn(`清理未登记的报价凭证失败：${key}`))
      throw error
    }

    if (dto.note?.trim()) {
      this.logger.log(
        `报价 ${quote.quoteGroupNo} v${quote.versionNo} 买家确认备注：${dto.note.trim()}`,
      )
    }
    this.logger.log(
      `报价 ${quote.quoteGroupNo} v${quote.versionNo} 登记买家确认（${requiresReview ? '须主管复核' : '无需复核'}）`,
    )
    return this.toConfirmationVo(created, await this.nameResolver.loadMaps({ userIds: [userId] }))
  }

  /** 主管复核旧版/过期报价的买家确认记录 */
  async reviewConfirmation(
    confirmationId: string,
    dto: ConfirmationReviewDto,
    userId: string,
  ): Promise<void> {
    const confirmation = await this.confirmationRepo.findOne({ where: { id: confirmationId } })
    if (confirmation?.reviewStatus !== ORDER_CONFIRMATION_REVIEW_STATUS.PENDING_REVIEW) {
      throw businessError(OrderErrorCode.QUOTE_CONFIRMATION_NOT_EXISTS.message, {
        code: OrderErrorCode.QUOTE_CONFIRMATION_NOT_EXISTS,
      })
    }

    await this.assertRecordAccess(userId, await this.getExists(confirmation.quoteId))
    confirmation.reviewStatus = dto.approved
      ? ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_APPROVED
      : ORDER_CONFIRMATION_REVIEW_STATUS.REVIEW_REJECTED
    confirmation.reviewedBy = userId
    confirmation.reviewComment = dto.comment?.trim() ?? null
    await this.confirmationRepo.save(confirmation)
    this.logger.log(`买家确认记录 ${confirmation.id} 复核${dto.approved ? '放行' : '驳回'}（复核人 ${userId}）`)
  }

  // ===== 私有辅助 =====

  /** 标准行冻结 SKU 版本快照，OEM 行直接落销售填写内容，行金额按数量 × 单价 */
  private async buildItemEntities(
    manager: EntityManager,
    quoteId: string,
    inputs: QuoteSaveDto['items'],
    lineAmounts: number[],
  ): Promise<OrderQuoteItemEntity[]> {
    const entities: OrderQuoteItemEntity[] = []
    const txSkuVersionRepo = manager.getRepository(PimSkuVersionEntity)

    for (let index = 0; index < inputs.length; index++) {
      const input = inputs[index]
      let skuCodeSnapshot: string | null = null
      let specSnapshot: Record<string, unknown> | null = null

      if (!input.isCustom) {
        if (!input.skuId || !input.skuVersionId) {
          throw businessError(`第 ${index + 1} 行为标准 SKU 行，必须绑定 skuId 与 skuVersionId`, {
            code: OrderErrorCode.QUOTE_ITEM_INVALID,
          })
        }
        const version = await txSkuVersionRepo.findOne({ where: { id: input.skuVersionId } })
        if (version?.skuId !== input.skuId) {
          throw businessError(`第 ${index + 1} 行的 SKU 版本快照不存在或与 SKU 不匹配`, {
            code: OrderErrorCode.QUOTE_ITEM_INVALID,
          })
        }
        skuCodeSnapshot = version.skuCodeSnapshot
        specSnapshot = version.specSnapshot
      }
      else {
        skuCodeSnapshot = input.skuCodeSnapshot?.trim() ?? null
        specSnapshot = input.specSnapshot ?? null
      }

      entities.push(this.quoteItemRepo.create({
        quoteId,
        lineNo: input.lineNo ?? index + 1,
        isCustom: input.isCustom,
        skuId: input.isCustom ? null : input.skuId!,
        skuVersionId: input.isCustom ? null : input.skuVersionId!,
        skuCodeSnapshot,
        itemName: input.itemName.trim(),
        specSnapshot,
        unit: input.unit.trim(),
        moq: input.moq,
        quantity: toMoneyString(input.quantity, 4),
        unitPrice: toMoneyString(input.unitPrice, 4),
        lineAmount: toMoneyString(lineAmounts[index] ?? computeLineAmount(input.quantity, input.unitPrice)),
        tierPricing: input.tierPricing?.length ? input.tierPricing : null,
        packingNote: input.packingNote?.trim() ?? null,
      }))
    }
    return entities
  }

  /** 组内下一个版本号（现有最大版本号 + 1） */
  private async peekNextVersionNo(quoteGroupNo: string): Promise<number> {
    const maxVersion = await this.quoteRepo
      .createQueryBuilder('q')
      .select('MAX(q.versionNo)', 'max')
      .where('q.quoteGroupNo = :quoteGroupNo', { quoteGroupNo })
      .getRawOne<{ max: string | number | null }>()
    const currentMax = Number(maxVersion?.max ?? 0)
    return Number.isFinite(currentMax) && currentMax > 0 ? currentMax + 1 : 1
  }

  private async lockVersion(manager: EntityManager, quote: OrderQuoteEntity) {
    const current = await manager.getRepository(OrderQuoteEntity).findOne({
      where: { id: quote.id }, lock: { mode: 'pessimistic_write' },
    })
    if (current?.status !== quote.status || current.updateTime?.getTime() !== quote.updateTime?.getTime()
      || current.mailMessageId !== quote.mailMessageId || (current.mailMessageId && !current.frozenAt)) {
      throw businessError('报价已变更或邮件投递中，请刷新后重试', { code: OrderErrorCode.QUOTE_STATUS_INVALID })
    }
    return current
  }

  private buildDefaultTriggerReason(quote: OrderQuoteEntity): string {
    const marginRate = quote.estimatedMarginRate != null ? toNumber(quote.estimatedMarginRate) : null
    if (marginRate !== null && requiresQuoteApproval(marginRate)) {
      return `预估毛利率 ${(marginRate * 100).toFixed(2)}% 低于阈值 ${ORDER_QUOTE_MIN_MARGIN_RATE * 100}%`
    }
    return '销售主动申请异常报价审批'
  }

  private async assertAccountExists(accountId?: string | null): Promise<void> {
    if (!accountId) {
      return
    }
    const account = await this.accountRepo.findOne({ where: { id: accountId } })
    if (!account) {
      throw businessError('所选买家客户不存在', { code: OrderErrorCode.QUOTE_ITEM_INVALID })
    }
  }

  private async getExists(id: string): Promise<OrderQuoteEntity> {
    const quote = await this.quoteRepo.findOne({ where: { id } })
    if (!quote) {
      throw businessError(OrderErrorCode.QUOTE_NOT_EXISTS.message, {
        code: OrderErrorCode.QUOTE_NOT_EXISTS,
      })
    }
    return quote
  }

  private async assertRecordAccess(userId: string, quote: OrderQuoteEntity): Promise<void> {
    await this.siteScopeService.assertRecordAccess(userId, {
      siteId: quote.siteId,
      ownerId: quote.ownerId,
      creatorId: quote.creator,
    })
  }

  private toVo(quote: OrderQuoteEntity, maps: OrderNameMaps): OrderQuoteVo {
    return {
      id: quote.id,
      quoteGroupNo: quote.quoteGroupNo,
      versionNo: quote.versionNo,
      opportunityId: quote.opportunityId,
      oppNo: maps.oppNos.get(quote.opportunityId) ?? null,
      siteId: quote.siteId,
      siteName: maps.siteNames.get(quote.siteId) ?? null,
      accountId: quote.accountId,
      companyName: quote.accountId ? maps.companyNames.get(quote.accountId) ?? null : null,
      ownerId: quote.ownerId,
      ownerName: quote.ownerId ? maps.userNames.get(quote.ownerId) ?? null : null,
      incoterm: quote.incoterm,
      namedPlace: quote.namedPlace,
      paymentTerms: quote.paymentTerms,
      leadTimeDays: quote.leadTimeDays,
      validUntil: quote.validUntil,
      currency: quote.currency,
      freightAmount: toNumber(quote.freightAmount),
      sampleFee: toNumber(quote.sampleFee),
      totalAmount: toNumber(quote.totalAmount),
      estimatedMarginRate: quote.estimatedMarginRate != null ? toNumber(quote.estimatedMarginRate) : null,
      status: quote.status,
      pdfStorageKey: quote.pdfStorageKey,
      pdfSha256: quote.pdfSha256,
      mailMessageId: quote.mailMessageId,
      sentAt: quote.sentAt,
      frozenAt: quote.frozenAt,
      createTime: quote.createTime,
      updateTime: quote.updateTime,
    }
  }

  private toItemVo(item: OrderQuoteItemEntity): OrderQuoteItemVo {
    return {
      id: item.id,
      quoteId: item.quoteId,
      lineNo: item.lineNo,
      isCustom: item.isCustom,
      skuId: item.skuId,
      skuVersionId: item.skuVersionId,
      skuCodeSnapshot: item.skuCodeSnapshot,
      itemName: item.itemName,
      specSnapshot: item.specSnapshot,
      unit: item.unit,
      moq: item.moq,
      quantity: toNumber(item.quantity),
      unitPrice: toNumber(item.unitPrice),
      lineAmount: toNumber(item.lineAmount),
      tierPricing: item.tierPricing,
      packingNote: item.packingNote,
    }
  }

  private toApprovalVo(approval: OrderQuoteApprovalEntity, maps: OrderNameMaps): OrderQuoteApprovalVo {
    return {
      id: approval.id,
      quoteId: approval.quoteId,
      triggerReason: approval.triggerReason,
      approverId: approval.approverId,
      approverName: approval.approverId ? maps.userNames.get(approval.approverId) ?? null : null,
      status: approval.status,
      comment: approval.comment,
      decidedAt: approval.decidedAt,
      createTime: approval.createTime,
    }
  }

  private toConfirmationVo(
    confirmation: OrderBuyerConfirmationEntity,
    maps: OrderNameMaps,
  ): OrderBuyerConfirmationVo {
    return {
      id: confirmation.id,
      quoteId: confirmation.quoteId,
      evidenceType: confirmation.evidenceType,
      mailMessageId: confirmation.mailMessageId,
      evidenceStorageKey: confirmation.evidenceStorageKey,
      requiresManagerReview: confirmation.requiresManagerReview,
      reviewedBy: confirmation.reviewedBy,
      reviewedByName: confirmation.reviewedBy
        ? maps.userNames.get(confirmation.reviewedBy) ?? null
        : null,
      reviewStatus: confirmation.reviewStatus,
      reviewComment: confirmation.reviewComment,
      confirmedAt: confirmation.confirmedAt,
      createTime: confirmation.createTime,
    }
  }
}
