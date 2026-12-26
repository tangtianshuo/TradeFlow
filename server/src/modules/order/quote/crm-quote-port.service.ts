/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: CRM 快速报价协同端口实现（CrmQuotePortService）：按商机查报价、从询盘幂等转草稿与单人快捷自审发信
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull } from 'typeorm'
import type { Repository } from 'typeorm'

import type { OrderQuoteItemVo, OrderQuoteVo, QuoteItemInputDto } from './dto/quote.dto'
import { OrderQuoteService } from './quote.service'
import { businessError } from '../../../common/exceptions/business-error'
import type {
  CrmCreateQuoteDraftFromInquiryInput,
  CrmQuotePort,
  CrmSendQuoteFromInquiryInput,
} from '../../crm/crm-ports.registry'
import { CrmInquiryItemEntity } from '../../crm/entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmErrorCode } from '../../crm/error-codes'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { OrderQuoteItemEntity } from '../entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../entities/order-quote.entity'
import { ORDER_QUOTE_STATUS } from '../order.constants'
import { toNumber } from '../order.utils'

const DEFAULT_DRAFT_VALIDITY_MS = 15 * 24 * 60 * 60 * 1000

function nonEmptyText(val: string | null | undefined): string | null {
  const trimmed = val?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : null
}

@Injectable()
export class CrmQuotePortService implements CrmQuotePort {
  constructor(
    @InjectRepository(OrderQuoteEntity)
    private readonly quoteRepo: Repository<OrderQuoteEntity>,
    @InjectRepository(OrderQuoteItemEntity)
    private readonly quoteItemRepo: Repository<OrderQuoteItemEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmInquiryItemEntity)
    private readonly inquiryItemRepo: Repository<CrmInquiryItemEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepo: Repository<PimSkuEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly skuVersionRepo: Repository<PimSkuVersionEntity>,
    private readonly quoteService: OrderQuoteService,
  ) {}

  /** 按商机查询关联报价版本列表（经 OrderQuoteService.getPage 强制校验站点与负责人数据范围） */
  async listQuotesByOpportunity(opportunityId: string, userId: string): Promise<OrderQuoteVo[]> {
    const page = await this.quoteService.getPage(
      {
        pageNo: 1,
        pageSize: 100,
        opportunityId,
      },
      userId,
    )
    if (page.list.length === 0)
      return []

    const quoteIds = page.list.map(q => q.id)
    const rawItems = await this.quoteItemRepo.find({
      where: { quoteId: In(quoteIds) },
      order: { lineNo: 'ASC' },
    })
    const itemsByQuoteId = new Map<string, OrderQuoteItemVo[]>()
    for (const row of rawItems) {
      const bucket = itemsByQuoteId.get(row.quoteId) ?? []
      bucket.push({
        id: row.id,
        quoteId: row.quoteId,
        lineNo: row.lineNo,
        isCustom: row.isCustom,
        skuId: row.skuId,
        skuVersionId: row.skuVersionId,
        skuCodeSnapshot: row.skuCodeSnapshot,
        itemName: row.itemName,
        specSnapshot: row.specSnapshot,
        unit: row.unit,
        moq: row.moq,
        quantity: toNumber(row.quantity),
        unitPrice: toNumber(row.unitPrice),
        lineAmount: toNumber(row.lineAmount),
        tierPricing: row.tierPricing,
        packingNote: row.packingNote,
      })
      itemsByQuoteId.set(row.quoteId, bucket)
    }

    return page.list.map(vo => ({
      ...vo,
      items: itemsByQuoteId.get(vo.id) ?? [],
    }))
  }

  /** 基于询盘商品明细与定制参数幂等创建（或复用商机下既有未发送）草稿报价单 */
  async createDraftFromInquiry(
    input: CrmCreateQuoteDraftFromInquiryInput,
  ): Promise<OrderQuoteVo> {
    const existingDraft = await this.quoteRepo.findOne({
      where: {
        opportunityId: input.opportunityId,
        siteId: input.siteId,
        status: ORDER_QUOTE_STATUS.DRAFT,
        mailMessageId: IsNull(),
      },
      order: { updateTime: 'DESC' },
    })
    if (existingDraft) {
      return this.quoteService.getDetail(existingDraft.id, input.userId)
    }

    const inquiry = await this.inquiryRepo.findOne({ where: { id: input.inquiryId } })
    if (!inquiry) {
      throw businessError(CrmErrorCode.INQUIRY_NOT_EXISTS.message, {
        code: CrmErrorCode.INQUIRY_NOT_EXISTS,
      })
    }

    const inquiryItems = await this.inquiryItemRepo.find({
      where: { inquiryId: input.inquiryId },
      order: { createTime: 'ASC' },
    })

    const quoteItems = inquiryItems.length > 0
      ? await this.buildQuoteItemsFromInquiryRows(inquiry, inquiryItems)
      : [this.synthesizeCustomItemFromInquiry(inquiry)]

    return this.quoteService.create(
      {
        opportunityId: input.opportunityId,
        siteId: input.siteId,
        accountId: input.accountId,
        incoterm: 'FOB',
        namedPlace: '',
        paymentTerms: 'T/T 30% deposit, 70% before shipment',
        leadTimeDays: 15,
        validUntil: Date.now() + DEFAULT_DRAFT_VALIDITY_MS,
        currency: 'USD',
        freightAmount: 0,
        sampleFee: 0,
        items: quoteItems,
      },
      input.userId,
    )
  }

  /** 从询盘跟单抽屉快捷核准并经品牌邮箱发送报价单 PDF */
  async sendQuoteFromInquiry(input: CrmSendQuoteFromInquiryInput): Promise<void> {
    await this.quoteService.send(
      input.quoteId,
      {
        channel: 'MAIL',
        recipientEmail: input.recipientEmail,
        senderIdentityId: input.senderIdentityId ?? undefined,
        subject: input.subject ?? undefined,
        bodyHtml: input.bodyHtml ?? undefined,
        autoApproveIfPermitted: input.autoApproveIfPermitted ?? true,
      },
      input.userId,
    )
  }

  private async buildQuoteItemsFromInquiryRows(
    inquiry: CrmInquiryEntity,
    rows: CrmInquiryItemEntity[],
  ): Promise<QuoteItemInputDto[]> {
    const items: QuoteItemInputDto[] = []
    const estQty = inquiry.customizationMeta?.estimatedQuantity
    const fallbackQty = typeof estQty === 'number' && Number.isFinite(estQty) && estQty > 0 ? estQty : 1

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index]
      const rawQty = row.quantity !== null ? Number(row.quantity) : Number.NaN
      const packingNote = row.customRequirement?.trim()
        ? row.customRequirement.trim().slice(0, 255)
        : null

      if (row.skuId) {
        const sku = await this.skuRepo.findOne({ where: { id: row.skuId } })
        let version: PimSkuVersionEntity | null = null
        if (row.skuVersionId) {
          version = await this.skuVersionRepo.findOne({ where: { id: row.skuVersionId } })
        }
        if (!version && sku?.currentVersionId) {
          version = await this.skuVersionRepo.findOne({ where: { id: sku.currentVersionId } })
        }

        if (version?.skuId === row.skuId) {
          const moq = Math.max(1, Number(version.moqSnapshot ?? sku?.moq ?? 1))
          const quantity = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : moq
          const refPriceRaw = version.referencePriceSnapshot ?? sku?.referencePrice ?? null
          const parsedPrice = refPriceRaw !== null ? Number(refPriceRaw) : 0
          const unitPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0
          const itemName = (
            nonEmptyText(row.productNameSnapshot)
            ?? nonEmptyText(version.nameI18nSnapshot?.['zh-CN'])
            ?? nonEmptyText(version.nameI18nSnapshot?.en)
            ?? nonEmptyText(sku?.nameI18n?.['zh-CN'])
            ?? nonEmptyText(sku?.nameI18n?.en)
            ?? nonEmptyText(version.skuCodeSnapshot)
            ?? '标准询价商品'
          ).slice(0, 200)
          const unit = (
            nonEmptyText(row.unit)
            ?? nonEmptyText(version.unitSnapshot)
            ?? nonEmptyText(sku?.unit)
            ?? 'pcs'
          ).slice(0, 32)

          items.push({
            lineNo: index + 1,
            isCustom: false,
            skuId: row.skuId,
            skuVersionId: version.id,
            itemName,
            unit,
            moq,
            quantity,
            unitPrice,
            packingNote,
          })
          continue
        }
      }

      // 无绑定有效 SKU 版本快照（定制/OEM 行或历史迁移下架快照行）统一转为非标定制行
      const itemName = (
        nonEmptyText(row.productNameSnapshot)
        ?? nonEmptyText(row.customRequirement)
        ?? nonEmptyText(row.skuCodeSnapshot)
        ?? 'OEM / 定制询价商品'
      ).slice(0, 200)
      const unit = (nonEmptyText(row.unit) ?? 'pcs').slice(0, 32)
      const quantity = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : fallbackQty

      items.push({
        lineNo: index + 1,
        isCustom: true,
        skuCodeSnapshot: row.skuCodeSnapshot?.trim().slice(0, 64) ?? null,
        itemName,
        specSnapshot: row.specSnapshot ?? null,
        unit,
        moq: 1,
        quantity,
        unitPrice: 0,
        packingNote,
      })
    }

    return items
  }

  private synthesizeCustomItemFromInquiry(inquiry: CrmInquiryEntity): QuoteItemInputDto {
    const snapshotTitle = typeof inquiry.sourceSnapshot?.projectTitle === 'string'
      ? inquiry.sourceSnapshot.projectTitle.trim()
      : ''
    const metaType = inquiry.customizationMeta?.customizationType
      ? inquiry.customizationMeta.customizationType.toUpperCase()
      : ''
    const metaNotes = inquiry.customizationMeta?.customNotes?.trim() ?? ''
    const bodySnippet = (inquiry.messageBody ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

    const itemName = (
      snapshotTitle
      || (metaType && metaNotes ? `${metaType} 定制需求：${metaNotes}` : '')
      || (metaType ? `${metaType} 定制询价项（${inquiry.inquiryNo}）` : '')
      || bodySnippet
      || `询盘定制项目（${inquiry.inquiryNo}）`
    ).slice(0, 200)

    const estQty = inquiry.customizationMeta?.estimatedQuantity
    const quantity = typeof estQty === 'number' && Number.isFinite(estQty) && estQty > 0 ? estQty : 1

    return {
      lineNo: 1,
      isCustom: true,
      itemName,
      specSnapshot: inquiry.customizationMeta ? { ...inquiry.customizationMeta } : null,
      unit: 'pcs',
      moq: 1,
      quantity,
      unitPrice: 0,
      packingNote: metaNotes ? metaNotes.slice(0, 255) : null,
    }
  }
}
