/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 协调询盘归档、商品推荐、内部核价、交易报价生成和人工审核发送
 */
import { Injectable } from '@nestjs/common'
import { DataSource, In, type EntityManager } from 'typeorm'

import { FollowService } from './follow.service'
import { LetterPolicy } from './letter-policy'
import { LetterWriter, plainHtml } from './letter-writer'
import { ProspectLetter } from './letter.entity'
import { pricingMail } from './pricing-mail'
import { catalog, pricingTotals, quoteItems } from './pricing-math'
import { pricingReport } from './pricing-report'
import type { PricingDraft, PricingSearch, PricingVersion, PricingSend } from './pricing.dto'
import type { SitePageDto } from './prospect.dto'
import { ProspectService } from './prospect.service'
import type { Requirements } from './reply-analysis'
import { ProspectReply } from './reply.entity'
import { RfqIntake, rfqRead, parseCount, submissionKey } from './rfq-intake'
import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import { CrmMailPortRegistry } from '../../crm/crm-ports.registry'
import { CRM_OPPORTUNITY_STAGE as Stage, CRM_VALIDITY_STATUS } from '../../crm/crm.constants'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { MAIL_PERMISSION_CODES as M } from '../../mail/permissions'
import { OrderQuoteItemEntity } from '../../order/entities/order-quote-item.entity'
import { OrderQuoteEntity } from '../../order/entities/order-quote.entity'
import { ORDER_QUOTE_MIN_MARGIN_RATE, ORDER_QUOTE_STATUS as Status } from '../../order/order.constants'
import { ORDER_PERMISSION_CODES as O } from '../../order/permissions'
import { OrderQuoteService } from '../../order/quote/quote.service'
import { PIM_PERMISSION_CODES as S } from '../../pim/permissions'
import { GROWTH_PERMISSION_CODES as P } from '../permissions'

const read = [...rfqRead, O.QUOTE_QUERY]
const write = [O.COST_QUERY, S.PRODUCT_QUERY, S.SKU_QUERY]
export interface Snapshot {
  itemId: string
  input: PricingDraft
  totals: ReturnType<typeof pricingTotals>
  quoteId: string
}
function stale(): never {
  throw businessError('询价、商品或报价已变化，请刷新后重新核对', { status: 409 })
}
@Injectable()
export class PricingService {
  constructor(
    private readonly db: DataSource,
    private readonly prospects: ProspectService,
    private readonly intake: RfqIntake,
    private readonly follow: FollowService,
    private readonly policy: LetterPolicy,
    private readonly crypto: CredentialsCryptoService,
    private readonly quotes: OrderQuoteService,
    private readonly writer: LetterWriter,
    private readonly mail: CrmMailPortRegistry,
  ) {}

  async list(user: string, q: SitePageDto) {
    await this.prospects.assertAccess(user, q.siteId, read)
    return pricingReport(this.db, user, q, await this.policy.allowed(user, [O.ORDER_QUERY]))
  }

  async convert(user: string, id: string, replyId: string) {
    await this.db.transaction(m => this.intake.create(m, id, replyId, user))
    return this.view(user, id, {})
  }

  private async project(m: EntityManager, user: string, id: string) {
    const ctx = await this.follow.context(m, user, id)
    const { row, thread, reply, first } = ctx
    const { siteId, accountId, contactId } = row
    await this.prospects.assertAccess(user, siteId, read)
    if (!reply) stale()
    const { account, contact } = await this.intake.parties(m, row, first.toAddresses[0])
    const inquiry = await m.findOneBy(CrmInquiryEntity, { siteId, submissionKey: submissionKey(id) })
    if (
      inquiry
      && (inquiry.ownerId !== user
        || inquiry.accountId !== accountId
        || inquiry.contactId !== contactId
        || inquiry.opportunityId !== thread.opportunityId)
    )
      stale()
    const opp = inquiry?.opportunityId
      ? await m.findOneBy(CrmOpportunityEntity, {
          id: inquiry.opportunityId,
          accountId,
          ownerId: user,
          originSiteId: siteId,
        })
      : null
    if (inquiry && (!opp || (opp.primaryContactId && opp.primaryContactId !== contactId))) stale()
    const quote
      = row.quoteGroupNo && opp
        ? await m.findOne(OrderQuoteEntity, {
            where: {
              quoteGroupNo: row.quoteGroupNo,
              accountId,
              siteId,
              opportunityId: opp.id,
              ownerId: user,
            },
            order: { versionNo: 'DESC' },
            ...(m.queryRunner?.isTransactionActive ? { lock: { mode: 'pessimistic_write' as const } } : {}),
          })
        : null
    if (row.quoteGroupNo && !quote) stale()
    const reason
      = opp && opp.stage >= Stage.WON
        ? '商机已结束'
        : inquiry && inquiry.validityStatus >= CRM_VALIDITY_STATUS.INVALID
          ? '询盘已标记为无效或重复'
          : reply.intent !== 'rfq'
            ? '请先在智能跟单核对最新询价意向'
            : (await m.existsBy(ProspectReply, { letterId: id, intent: In(['declined', 'unsubscribe']) }))
                ? '存在拒绝或退订记录'
                : ''
    return { ...ctx, reply, account, contact, inquiry, opp, quote, reason }
  }

  private async snapshot(m: EntityManager, id: string) {
    const row = await m
      .createQueryBuilder(ProspectLetter, 'l')
      .select(['l.id', 'l.pricingEncrypted'])
      .where('l.id=:id', { id })
      .getOne()
    return row?.pricingEncrypted ? (JSON.parse(this.crypto.decrypt(row.pricingEncrypted)) as Snapshot) : null
  }

  async view(user: string, id: string, q: PricingSearch) {
    const m = this.db.manager
    const { row, reply, analysis, text, account, contact, first, inquiry, opp, reason, quote }
      = await this.project(m, user, id)
    const canPrice = await this.policy.allowed(user, write)
    const afterSend = !!quote?.sentAt && reply.createTime > quote.sentAt
    // 买家确认邮件里的总额不应覆盖原询盘的目标价和产品。
    const original = inquiry?.sourceSnapshot.needs as Requirements | undefined
    const needs = afterSend ? original ?? {} : analysis?.needs ?? {}
    const snapshot = canPrice && quote ? await this.snapshot(m, id) : null
    const current = snapshot && snapshot.quoteId === quote?.id && await m.existsBy(OrderQuoteItemEntity, { id: snapshot.itemId, quoteId: quote.id }) ? snapshot : null
    const candidates = canPrice && !quote?.sentAt ? await catalog(m, row.siteId, needs, text, q.keyword) : []
    if (current && !q.keyword && !quote?.sentAt) {
      const extra = current.input.lines
        .map(l => l.versionId)
        .filter(v => !candidates.some(c => c.versionId === v))
      if (extra.length) candidates.push(...(await catalog(m, row.siteId, needs, text, '', extra)))
    }
    return {
      id,
      company: account.companyName,
      contact: contact.fullName,
      recipient: first.toAddresses[0],
      from: first.fromAddress,
      replyId: reply.id,
      afterSend,
      needs,
      count: parseCount(needs.quantity),
      text,
      reason,
      canPrice,
      candidates,
      threshold: ORDER_QUOTE_MIN_MARGIN_RATE,
      inquiry: inquiry ? { id: inquiry.id, no: inquiry.inquiryNo } : null,
      opportunity: opp ? { id: opp.id, no: opp.oppNo, stage: opp.stage } : null,
      quote: quote
        ? {
            id: quote.id,
            no: quote.quoteGroupNo,
            version: quote.versionNo,
            revision: quote.updateTime.getTime(),
            status: quote.status,
            amount: Number(quote.totalAmount),
            currency: quote.currency,
            validUntil: quote.validUntil,
            sentAt: quote.sentAt,
            queued: !!quote.mailMessageId && !quote.sentAt,
            pdf: !!quote.pdfStorageKey,
          }
        : null,
      snapshot: current,
    }
  }

  async draft(user: string, id: string, d: PricingDraft) {
    await this.db.transaction(async (m) => {
      const { row, reply, opp, quote, reason, text, analysis, inquiry } = await this.project(m, user, id)
      if (reason) throw businessError(reason)
      if (!opp || !inquiry || reply.id !== d.replyId || quote?.updateTime.getTime() !== d.previous) stale()
      if (quote && (quote.versionNo !== 1 || quote.status !== Status.DRAFT || quote.mailMessageId))
        throw businessError('请在交易履约中处理当前报价版本')
      await this.prospects.assertAccess(user, row.siteId, [...write, quote ? O.QUOTE_UPDATE : O.QUOTE_CREATE])
      const products = await catalog(
        m,
        row.siteId,
        analysis!.needs,
        text,
        '',
        d.lines.map(l => l.versionId),
      )
      const items = quoteItems(d, products)
      const totals = pricingTotals(d)
      const saved = await this.quotes.createDraft(
        m,
        {
          opportunityId: opp.id,
          accountId: row.accountId,
          siteId: row.siteId,
          currency: products[0].currency,
          items,
          validUntil: Date.now() + d.validDays * 86400000,
          incoterm: d.incoterm,
          namedPlace: d.place,
          paymentTerms: d.payment,
          leadTimeDays: d.leadDays,
          freightAmount: d.freight,
          sampleFee: 0,
          estimatedMarginRate: totals.margin,
        },
        user,
        quote ?? undefined,
      )
      const item = await m.findOneByOrFail(OrderQuoteItemEntity, { quoteId: saved.id })
      const snapshot: Snapshot = { quoteId: saved.id, input: d, totals, itemId: item.id }
      await m.update(ProspectLetter, id, {
        quoteGroupNo: saved.quoteGroupNo,
        pricingEncrypted: this.crypto.encrypt(JSON.stringify(snapshot)),
      })
      await m.save(CrmActivityLogEntity, {
        accountId: row.accountId,
        actorId: user,
        inquiryId: inquiry.id,
        opportunityId: opp.id,
        occurredAt: new Date(),
        activityType: 'prospect.quote',
        summary: '已核价 · ' + saved.quoteGroupNo,
        metadata: { quoteId: saved.id, letterId: id, replyId: reply.id },
      })
    })
    return this.view(user, id, {})
  }

  private async verified(m: EntityManager, user: string, id: string, v: PricingVersion) {
    const ctx = await this.project(m, user, id)
    const { reply, quote, row, reason, opp } = ctx
    if (reason) throw businessError(reason)
    if (
      !opp
      || quote?.id !== v.quoteId
      || quote.updateTime.getTime() !== v.revision
      || reply.id !== v.replyId
    )
      stale()
    await this.prospects.assertAccess(user, row.siteId, [...write, O.QUOTE_UPDATE])
    this.quotes.assertSendable(quote)
    if (quote.validUntil <= new Date()) throw businessError('报价已过有效期')
    const snapshot = await this.snapshot(m, id)
    if (snapshot?.quoteId !== quote.id || snapshot.input.replyId !== reply.id || !await m.existsBy(OrderQuoteItemEntity, { id: snapshot.itemId, quoteId: quote.id }))
      throw businessError('请根据最新询价重新核价，派生版本在报价管理中处理')
    return { ...ctx, quote, opp, snapshot }
  }

  async compose(user: string, id: string, v: PricingVersion) {
    const { quote, account, contact, snapshot } = await this.verified(this.db.manager, user, id, v)
    const items = await this.db.manager.find(OrderQuoteItemEntity, {
      where: { quoteId: quote.id },
      order: { lineNo: 'ASC' },
    })
    const language = snapshot.input.language
    const mail = await pricingMail(
      this.writer,
      await this.policy.allowed(user, [P.AI_GENERATE]),
      quote,
      items,
      language,
      contact.fullName,
      account.companyName,
    )
    const pdf = await this.quotes.generatePdf(quote.id, { templateLang: language }, user, v.revision)
    const fresh = await this.db.manager.findOneByOrFail(OrderQuoteEntity, { id: quote.id })
    if (!pdf.pdfSha256 || fresh.pdfSha256 !== pdf.pdfSha256) stale()
    return {
      ...mail,
      revision: fresh.updateTime.getTime(),
      quoteId: quote.id,
      replyId: v.replyId,
      pdfSha256: pdf.pdfSha256,
    }
  }

  async send(user: string, id: string, v: PricingSend) {
    return this.db.transaction(async (m) => {
      const { quote, row, anchor, opp, first } = await this.verified(m, user, id, v)
      await this.prospects.assertAccess(user, row.siteId, [O.QUOTE_SEND, M.MESSAGE_SEND])
      if (v.confirmed !== true || !quote.pdfStorageKey || quote.pdfSha256 !== v.pdfSha256) stale()
      const sender = first.routingEvidence.senderIdentityId
      const port = this.mail.getPort()
      if (typeof sender !== 'string' || !port) throw businessError('请检查品牌邮箱和发信身份')
      const result = await port.enqueueOneToOneMail(
        {
          recommendationTaskId: 'quote:' + quote.id + ':v' + quote.versionNo,
          siteId: row.siteId,
          accountId: row.accountId,
          contactId: row.contactId,
          ownerId: user,
          senderIdentityId: sender,
          toEmail: first.toAddresses[0],
          subject: v.subject.trim(),
          bodyHtml: plainHtml(v.body.trim()),
          attachmentStorageKey: quote.pdfStorageKey, attachmentSha256: quote.pdfSha256,
          attachmentFileName: 'Quotation-' + quote.quoteGroupNo + '-v' + quote.versionNo + '.pdf',
          quoteReply: {
            threadId: first.threadId,
            opportunityId: opp.id,
            letterId: id,
            replyId: anchor.id,
            rfc: anchor.rfcMessageId ?? first.rfcMessageId,
            mailboxId: first.mailboxId,
            from: first.fromAddress,
          },
        },
        m,
      )
      await m.update(OrderQuoteEntity, quote.id, { mailMessageId: result.mailMessageId })
      return { queued: true }
    })
  }
}
