/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 统一询盘受理服务（CrmIntakeService）：站点与 SKU 快照校验、三层去重匹配、分单、待办与通知入队
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { In, Not } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { STORAGE_SERVICE } from '../../../common/storage/storage.interface'
import type { StorageService } from '../../../common/storage/storage.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import {
  NOTIFICATION_BIZ_TYPES,
  NOTIFICATION_EVENT_TYPES,
} from '../../notification/notification.constants'
import { NotificationService } from '../../notification/notification.service'
import { PimProductEntity } from '../../pim/entities/pim-product.entity'
import { PimSiteProductSkuEntity } from '../../pim/entities/pim-site-product-sku.entity'
import { PimSiteProductEntity } from '../../pim/entities/pim-site-product.entity'
import { PimSkuVersionEntity } from '../../pim/entities/pim-sku-version.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_PRODUCT_STATUS, PIM_SKU_STATUS } from '../../pim/pim.constants'
import {
  CRM_ACCOUNT_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_ATTACHMENT_MAX_BYTES,
  CRM_ATTACHMENT_SCAN_STATUS,
  CRM_IDENTITY_TYPE,
  CRM_INQUIRY_ATTACHMENTS_PREFIX,
  CRM_INQUIRY_SOURCE,
  CRM_MATCH_REVIEW_TYPE,
  CRM_OPPORTUNITY_STAGE,
  CRM_OUTBOX_TASKS,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import {
  computePayloadHash,
  generateBizNo,
  normalizePhoneValue,
  parseEmailIdentity,
} from '../crm.utils'
import { CrmAccountEntity } from '../entities/crm-account.entity'
import { CrmActivityLogEntity } from '../entities/crm-activity-log.entity'
import { CrmContactIdentityEntity } from '../entities/crm-contact-identity.entity'
import { CrmContactEntity } from '../entities/crm-contact.entity'
import { CrmInquiryAttachmentEntity } from '../entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../entities/crm-opportunity.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CrmRoutingService } from '../routing/routing.service'
import type {
  PublicInquiryAttachmentDto,
  PublicInquiryItemDto,
  PublicInquirySubmitDto,
  PublicInquirySubmitVo,
} from './dto/intake.dto'

export interface UnifiedIntakeInput extends PublicInquirySubmitDto {
  sourceType: number
  sourceMailMessageId?: string | null
  actorId?: string | null
  preferredOwnerId?: string | null
  autoClaimByActor?: boolean
  receivedAt?: Date
}

interface ResolvedInquiryItemSnapshot {
  productId: string | null
  skuId: string | null
  skuVersionId: string | null
  skuCodeSnapshot: string | null
  productNameSnapshot: string | null
  specSnapshot: Record<string, unknown>
  quantity: string | null
  unit: string | null
  customRequirement: string | null
}

interface PreparedAttachment {
  id: string
  fileName: string
  mimeType: string
  storageKey: string
  buffer: Buffer
}

const COUNTRY_NAME_TO_ISO2: Record<string, string> = {
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  america: 'US',
  美国: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  英国: 'GB',
  australia: 'AU',
  aus: 'AU',
  澳大利亚: 'AU',
  澳洲: 'AU',
  netherlands: 'NL',
  'the netherlands': 'NL',
  holland: 'NL',
  nld: 'NL',
  荷兰: 'NL',
  germany: 'DE',
  deutschland: 'DE',
  deu: 'DE',
  德国: 'DE',
  france: 'FR',
  fra: 'FR',
  法国: 'FR',
  canada: 'CA',
  can: 'CA',
  加拿大: 'CA',
  spain: 'ES',
  espana: 'ES',
  españa: 'ES',
  esp: 'ES',
  西班牙: 'ES',
  italy: 'IT',
  italia: 'IT',
  ita: 'IT',
  意大利: 'IT',
  japan: 'JP',
  jpn: 'JP',
  日本: 'JP',
  'south korea': 'KR',
  korea: 'KR',
  'republic of korea': 'KR',
  kor: 'KR',
  韩国: 'KR',
  singapore: 'SG',
  sgp: 'SG',
  新加坡: 'SG',
  malaysia: 'MY',
  mys: 'MY',
  马来西亚: 'MY',
  thailand: 'TH',
  tha: 'TH',
  泰国: 'TH',
  vietnam: 'VN',
  'viet nam': 'VN',
  vnm: 'VN',
  越南: 'VN',
  indonesia: 'ID',
  idn: 'ID',
  印度尼西亚: 'ID',
  印尼: 'ID',
  philippines: 'PH',
  'the philippines': 'PH',
  phl: 'PH',
  菲律宾: 'PH',
  india: 'IN',
  ind: 'IN',
  印度: 'IN',
  'united arab emirates': 'AE',
  uae: 'AE',
  dubai: 'AE',
  阿联酋: 'AE',
  'saudi arabia': 'SA',
  ksa: 'SA',
  sau: 'SA',
  沙特: 'SA',
  沙特阿拉伯: 'SA',
  brazil: 'BR',
  brasil: 'BR',
  bra: 'BR',
  巴西: 'BR',
  mexico: 'MX',
  méxico: 'MX',
  mex: 'MX',
  墨西哥: 'MX',
  chile: 'CL',
  chl: 'CL',
  智利: 'CL',
  'south africa': 'ZA',
  rsa: 'ZA',
  zaf: 'ZA',
  南非: 'ZA',
  'new zealand': 'NZ',
  nzl: 'NZ',
  新西兰: 'NZ',
  china: 'CN',
  prc: 'CN',
  chn: 'CN',
  中国: 'CN',
  中国大陆: 'CN',
  'hong kong': 'HK',
  hkg: 'HK',
  香港: 'HK',
  中国香港: 'HK',
  taiwan: 'TW',
  twn: 'TW',
  台湾: 'TW',
  中国台湾: 'TW',
  poland: 'PL',
  波兰: 'PL',
  sweden: 'SE',
  瑞典: 'SE',
  norway: 'NO',
  挪威: 'NO',
  denmark: 'DK',
  丹麦: 'DK',
  finland: 'FI',
  芬兰: 'FI',
  switzerland: 'CH',
  瑞士: 'CH',
  austria: 'AT',
  奥地利: 'AT',
  belgium: 'BE',
  比利时: 'BE',
  ireland: 'IE',
  爱尔兰: 'IE',
  portugal: 'PT',
  葡萄牙: 'PT',
  greece: 'GR',
  希腊: 'GR',
  'czech republic': 'CZ',
  czechia: 'CZ',
  捷克: 'CZ',
  turkey: 'TR',
  türkiye: 'TR',
  土耳其: 'TR',
  israel: 'IL',
  以色列: 'IL',
  qatar: 'QA',
  卡塔尔: 'QA',
  kuwait: 'KW',
  科威特: 'KW',
  oman: 'OM',
  阿曼: 'OM',
  egypt: 'EG',
  埃及: 'EG',
  nigeria: 'NG',
  尼日利亚: 'NG',
  kenya: 'KE',
  肯尼亚: 'KE',
  argentina: 'AR',
  阿根廷: 'AR',
  colombia: 'CO',
  哥伦比亚: 'CO',
  peru: 'PE',
  秘鲁: 'PE',
  russia: 'RU',
  'russian federation': 'RU',
  俄罗斯: 'RU',
}

export function normalizeInquiryCountry(
  rawCountry: string | null | undefined,
): { countryCode: string | null, preservedCountryName: string | null } {
  const trimmed = rawCountry?.trim() ?? ''
  if (!trimmed)
    return { countryCode: null, preservedCountryName: null }

  const lookupKey = trimmed
    .toLowerCase()
    .replaceAll(/[.,]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim()

  const mapped = COUNTRY_NAME_TO_ISO2[lookupKey]
  if (mapped)
    return { countryCode: mapped, preservedCountryName: null }

  if (trimmed.length <= 8)
    return { countryCode: trimmed.toUpperCase(), preservedCountryName: null }

  return {
    countryCode: trimmed.slice(0, 8).toUpperCase(),
    preservedCountryName: trimmed,
  }
}

@Injectable()
export class CrmIntakeService {
  private readonly logger = new Logger(CrmIntakeService.name)

  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(PimProductEntity)
    private readonly productRepo: Repository<PimProductEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepo: Repository<PimSkuEntity>,
    @InjectRepository(PimSkuVersionEntity)
    private readonly skuVersionRepo: Repository<PimSkuVersionEntity>,
    @InjectRepository(PimSiteProductEntity)
    private readonly siteProductRepo: Repository<PimSiteProductEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly routingService: CrmRoutingService,
    private readonly notificationService: NotificationService,
    private readonly outboxService: OutboxService,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    @Optional()
    @InjectRepository(PimSiteProductSkuEntity)
    private readonly siteProductSkuRepo?: Repository<PimSiteProductSkuEntity>,
  ) {}

  /** 独立站公开表单统一受理入口 */
  async submitPublicInquiry(dto: PublicInquirySubmitDto): Promise<PublicInquirySubmitVo> {
    if (!dto.fullName?.trim())
      throw businessError('联系人姓名不能为空')

    const hasContact = [dto.email, dto.phone, dto.whatsapp].some(val => Boolean(val?.trim()))
    if (!hasContact)
      throw businessError('请至少填写邮箱、电话或 WhatsApp 中的一项联系方式')

    const hasContent = Boolean(dto.messageBody?.trim()) || (dto.items?.length ?? 0) > 0
    if (!hasContent)
      throw businessError('请填写询盘需求留言或至少选择一项询价商品')

    return this.intake({
      ...dto,
      sourceType: CRM_INQUIRY_SOURCE.FORM,
    })
  }

  /**
   * 统一询盘受理引擎（支持独立站表单、站点邮件与销售手工登记）：
   * 1. 校验站点启用态、商品/SKU 在售与版本快照冻结
   * 2. 第 1 层：同 (siteId, submissionKey) 载荷哈希幂等与冲突拦截
   * 3. 第 2 层：三层身份去重匹配（精确唯一 / 共享邮箱与域名歧义 / 跨站撞单隔离 / 新建）
   * 4. 第 3 层：开放同项目商机归并或新开商机 + 分单规则 + SLA + 待办 + 非阻断通知 + 私有附件入库扫描
   */
  async intake(input: UnifiedIntakeInput): Promise<PublicInquirySubmitVo> {
    const site = await this.siteRepo.findOne({ where: { id: input.siteId } })
    if (site?.status !== CMS_SITE_STATUS.ACTIVE) {
      throw businessError(CrmErrorCode.INQUIRY_SITE_INVALID.message, {
        code: CrmErrorCode.INQUIRY_SITE_INVALID,
      })
    }

    const countryInfo = normalizeInquiryCountry(input.countryCode)
    const normalizedInput: UnifiedIntakeInput = {
      ...input,
      countryCode: countryInfo.countryCode ?? undefined,
      attribution: countryInfo.preservedCountryName
        ? { ...(input.attribution ?? {}), countryName: countryInfo.preservedCountryName }
        : input.attribution,
    }

    const submissionKey = (normalizedInput.submissionKey ?? '').trim() || null
    const payloadHash = computePayloadHash({
      siteId: normalizedInput.siteId,
      fullName: normalizedInput.fullName.trim(),
      email: normalizedInput.email?.trim().toLowerCase() ?? null,
      phone: normalizePhoneValue(normalizedInput.phone),
      whatsapp: normalizePhoneValue(normalizedInput.whatsapp),
      companyName: normalizedInput.companyName?.trim() ?? null,
      countryCode: countryInfo.countryCode,
      locale: normalizedInput.locale?.trim().toLowerCase() ?? 'en',
      projectTitle: normalizedInput.projectTitle?.trim() ?? null,
      messageBody: normalizedInput.messageBody?.trim() ?? null,
      items: normalizedInput.items ?? [],
    })

    // 第 1 层：表单幂等提交键检查
    if (submissionKey) {
      const existing = await this.inquiryRepo.findOne({
        where: { siteId: normalizedInput.siteId, submissionKey },
      })
      if (existing) {
        if (existing.payloadHash === payloadHash) {
          return {
            inquiryId: existing.id,
            inquiryNo: existing.inquiryNo,
            assignmentStatus: existing.assignmentStatus,
            deduplicated: true,
          }
        }
        throw businessError(CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT.message, {
          status: 409,
          code: CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT,
        })
      }
    }

    // 校验商品/SKU 有效性与该站上架状态，并冻结版本快照
    const resolvedItems = await this.validateAndFreezeItems(
      normalizedInput.siteId,
      normalizedInput.items ?? [],
    )

    const inquiryId = randomUUID()
    const preparedAttachments = await this.prepareAndStoreAttachments(
      normalizedInput.siteId,
      inquiryId,
      normalizedInput.attachments ?? [],
    )

    try {
      return await this.dataSource.transaction(async (manager) => {
        return this.executeIntakeInTx(
          manager,
          normalizedInput,
          inquiryId,
          submissionKey,
          payloadHash,
          resolvedItems,
          preparedAttachments,
        )
      })
    }
    catch (err: unknown) {
      // 事务回滚时清理刚落盘的私有附件，避免孤儿文件
      for (const att of preparedAttachments)
        await this.storageService.deleteObject(att.storageKey).catch(() => undefined)
      throw err
    }
  }

  private async executeIntakeInTx(
    manager: EntityManager,
    input: UnifiedIntakeInput,
    inquiryId: string,
    submissionKey: string | null,
    payloadHash: string,
    resolvedItems: ResolvedInquiryItemSnapshot[],
    preparedAttachments: PreparedAttachment[],
  ): Promise<PublicInquirySubmitVo> {
    const txAccountRepo = manager.getRepository(CrmAccountEntity)
    const txContactRepo = manager.getRepository(CrmContactEntity)
    const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)
    const txInquiryRepo = manager.getRepository(CrmInquiryEntity)
    const txItemRepo = manager.getRepository(CrmInquiryItemEntity)
    const txAttRepo = manager.getRepository(CrmInquiryAttachmentEntity)
    const txOppRepo = manager.getRepository(CrmOpportunityEntity)
    const txReviewRepo = manager.getRepository(CrmMatchReviewEntity)
    const txTodoRepo = manager.getRepository(CrmTodoEntity)
    const txLogRepo = manager.getRepository(CrmActivityLogEntity)

    const now = input.receivedAt ?? new Date()
    const locale = (input.locale ?? '').trim() || 'en'
    const countryCode = (input.countryCode ?? '').trim().toUpperCase() || null
    const emailInfo = parseEmailIdentity(input.email)
    const normalizedPhone = normalizePhoneValue(input.phone)
    const normalizedWhatsapp = normalizePhoneValue(input.whatsapp)

    const routeResult = input.preferredOwnerId
      ? {
          assignmentStatus: input.autoClaimByActor
            ? CRM_ASSIGNMENT_STATUS.ACCEPTED
            : CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
          ownerId: input.preferredOwnerId,
          ruleId: null,
          routingMode: null,
          reason: '手工登记指定负责人',
        }
      : await this.routingService.resolveRouting(
          { siteId: input.siteId, locale, countryCode },
          manager,
        )

    // 第 2 层：联系人 / 客户企业三层匹配
    const matchResult = await this.resolveIdentityAndAccount(manager, {
      siteId: input.siteId,
      fullName: input.fullName.trim(),
      jobTitle: (input.jobTitle ?? '').trim() || null,
      companyName: (input.companyName ?? '').trim() || null,
      countryCode,
      locale,
      emailInfo,
      phone: normalizedPhone,
      whatsapp: normalizedWhatsapp,
      routedOwnerId: routeResult.ownerId,
      routedStatus: routeResult.assignmentStatus,
    })

    const isDisputed = matchResult.disputed || routeResult.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
    const inquiryNo = generateBizNo('INQ', now)
    const deadlines = await this.routingService.computeDeadlines(input.siteId, now, manager)

    let finalAccountId: string | null = matchResult.accountId
    let finalContactId: string | null = matchResult.contactId
    let finalOpportunityId: string | null = null
    let finalOwnerId: string | null = isDisputed ? null : routeResult.ownerId
    let finalAssignmentStatus: number = isDisputed
      ? CRM_ASSIGNMENT_STATUS.DISPUTED
      : routeResult.assignmentStatus

    // 若为跨站冲突或身份歧义：暂不直接绑定跨站客户上下文到低权限询盘上，等待主管裁决
    if (matchResult.disputed) {
      finalAccountId = null
      finalContactId = null
    }
    else {
      // 第 3 层：检查开放中且同项目上下文的商机，实现一客多项目归并或新开商机
      const openOpp = await this.findMatchingOpenOpportunity(
        txOppRepo,
        finalAccountId,
        finalContactId,
        input.siteId,
        input.projectTitle?.trim() ?? null,
      )

      if (openOpp) {
        finalOpportunityId = openOpp.id
        if (openOpp.ownerId && !input.preferredOwnerId) {
          finalOwnerId = openOpp.ownerId
          finalAssignmentStatus = CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
        }
      }
      else {
        const oppTitle = (input.projectTitle ?? '').trim()
          || (resolvedItems[0]?.productNameSnapshot ?? '')
          || `${(input.companyName ?? '').trim() || input.fullName.trim()} 采购咨询`
        const createdOpp = await txOppRepo.save(
          txOppRepo.create({
            oppNo: generateBizNo('OPP', now),
            title: oppTitle.slice(0, 180),
            accountId: finalAccountId,
            primaryContactId: finalContactId,
            originSiteId: input.siteId,
            ownerId: finalOwnerId,
            stage: input.autoClaimByActor
              ? CRM_OPPORTUNITY_STAGE.QUALIFYING
              : CRM_OPPORTUNITY_STAGE.NEW,
            currency: 'USD',
          }),
        )
        finalOpportunityId = createdOpp.id
      }

      // 若客户公司尚无主负责人且本次已分配责任人，同步补齐
      if (finalAccountId && finalOwnerId) {
        const acc = await txAccountRepo.findOne({ where: { id: finalAccountId } })
        if (acc && !acc.ownerId) {
          acc.ownerId = finalOwnerId
          await txAccountRepo.save(acc)
        }
      }
      if (finalContactId && finalOwnerId) {
        const contact = await txContactRepo.findOne({ where: { id: finalContactId } })
        if (contact && !contact.ownerId) {
          contact.ownerId = finalOwnerId
          await txContactRepo.save(contact)
        }
      }
    }

    const inquiry = await txInquiryRepo.save(
      txInquiryRepo.create({
        id: inquiryId,
        inquiryNo,
        siteId: input.siteId,
        sourceType: input.sourceType,
        submissionKey,
        payloadHash,
        accountId: finalAccountId,
        contactId: finalContactId,
        opportunityId: finalOpportunityId,
        ownerId: finalOwnerId,
        assignmentStatus: finalAssignmentStatus,
        validityStatus: CRM_VALIDITY_STATUS.PENDING,
        locale,
        countryCode,
        messageBody: input.messageBody?.trim() ?? null,
        sourceSnapshot: {
          firstTouch: input.firstTouch ?? null,
          submitTouch: input.submitTouch ?? null,
          ...(input.attribution ? { attribution: input.attribution } : {}),
          routingRuleId: routeResult.ruleId,
          routingReason: routeResult.reason,
          submittedContact: {
            fullName: input.fullName.trim(),
            email: emailInfo.email,
            phone: normalizedPhone,
            whatsapp: normalizedWhatsapp,
            companyName: input.companyName?.trim() ?? null,
          },
        },
        sourceMailMessageId: input.sourceMailMessageId ?? null,
        acceptDeadlineAt: finalOwnerId ? deadlines.acceptDeadlineAt : null,
        firstReplyDeadlineAt: deadlines.firstReplyDeadlineAt,
        acceptedAt: finalAssignmentStatus === CRM_ASSIGNMENT_STATUS.ACCEPTED ? now : null,
        receivedAt: now,
      }),
    )

    // 写入冻结快照的产品明细行
    if (resolvedItems.length > 0) {
      await txItemRepo.save(
        resolvedItems.map(item =>
          txItemRepo.create({
            inquiryId: inquiry.id,
            ...item,
          }),
        ),
      )
    }

    // 写入私有附件并入队异步安全扫描任务
    if (preparedAttachments.length > 0) {
      await txAttRepo.save(
        preparedAttachments.map(att =>
          txAttRepo.create({
            id: att.id,
            inquiryId: inquiry.id,
            siteId: input.siteId,
            fileName: att.fileName,
            storageKey: att.storageKey,
            mimeType: att.mimeType,
            fileSize: String(att.buffer.length),
            scanStatus: CRM_ATTACHMENT_SCAN_STATUS.PENDING,
            scanDetail: null,
          }),
        ),
      )

      for (const att of preparedAttachments) {
        await this.outboxService.enqueue(
          {
            taskType: CRM_OUTBOX_TASKS.ATTACHMENT_SCAN,
            idempotencyKey: `crm:att:scan:${att.id}`,
            connectionKey: null,
            isOutbound: false,
            payload: {
              attachmentId: att.id,
              inquiryId: inquiry.id,
              siteId: input.siteId,
              storageKey: att.storageKey,
            },
          },
          manager,
        )
      }
    }

    // 若存在身份歧义或跨站撞单，写入匹配裁决队列
    if (matchResult.reviewType !== null) {
      await txReviewRepo.save(
        txReviewRepo.create({
          inquiryId: inquiry.id,
          reviewType: matchResult.reviewType,
          candidateAccountIds: matchResult.candidateAccountIds,
          candidateContactIds: matchResult.candidateContactIds,
        }),
      )
    }

    // 同事务写入销售待办 + 非阻断派发提醒通知
    if (finalOwnerId && finalAssignmentStatus === CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT) {
      await txTodoRepo.save(
        txTodoRepo.create({
          siteId: input.siteId,
          opportunityId: finalOpportunityId,
          inquiryId: inquiry.id,
          assigneeId: finalOwnerId,
          todoType: CRM_TODO_TYPE.ACCEPT,
          title: `新询盘待接单：${inquiry.inquiryNo}`,
          dueAt: deadlines.acceptDeadlineAt,
          status: CRM_TODO_STATUS.PENDING,
        }),
      )

      await this.dispatchNotificationSafely(
        {
          recipientUserId: finalOwnerId,
          siteId: input.siteId,
          eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED,
          bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
          bizId: inquiry.id,
          title: `【新询盘指派】${inquiry.inquiryNo}`,
          summary: '您有一条新的独立站/渠道询盘待接单确认，请在工作台查看详情。',
          deepLinkPath: `/crm/inquiries/${inquiry.id}`,
          dueAt: deadlines.acceptDeadlineAt,
        },
        manager,
      )
    }
    else if (finalOwnerId && finalAssignmentStatus === CRM_ASSIGNMENT_STATUS.ACCEPTED) {
      await txTodoRepo.save(
        txTodoRepo.create({
          siteId: input.siteId,
          opportunityId: finalOpportunityId,
          inquiryId: inquiry.id,
          assigneeId: finalOwnerId,
          todoType: CRM_TODO_TYPE.FIRST_REPLY,
          title: `新询盘待首复：${inquiry.inquiryNo}`,
          dueAt: deadlines.firstReplyDeadlineAt,
          status: CRM_TODO_STATUS.PENDING,
        }),
      )
    }

    // 记录时间线审计日志
    await txLogRepo.save(
      txLogRepo.create({
        accountId: finalAccountId,
        opportunityId: finalOpportunityId,
        inquiryId: inquiry.id,
        actorId: input.actorId ?? null,
        activityType: 'INQUIRY_CREATED',
        summary: matchResult.disputed
          ? `受理询盘 ${inquiry.inquiryNo}，触发${matchResult.reviewType === CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT ? '跨站撞单争议' : '身份歧义'}待主管裁决`
          : `受理询盘 ${inquiry.inquiryNo}（${routeResult.reason}）`,
        metadata: {
          siteId: input.siteId,
          sourceType: input.sourceType,
          assignmentStatus: finalAssignmentStatus,
          reviewType: matchResult.reviewType,
          attachmentCount: preparedAttachments.length,
        },
        occurredAt: now,
      }),
    )

    // 保留未引用仓库警告清理（若后续通过 txContactRepo/txIdentityRepo 查找已用）
    void txContactRepo
    void txIdentityRepo

    return {
      inquiryId: inquiry.id,
      inquiryNo: inquiry.inquiryNo,
      assignmentStatus: inquiry.assignmentStatus,
      deduplicated: false,
    }
  }

  private async validateAndFreezeItems(
    siteId: string,
    items: PublicInquiryItemDto[],
  ): Promise<ResolvedInquiryItemSnapshot[]> {
    const snapshots: ResolvedInquiryItemSnapshot[] = []

    for (const item of items) {
      // 纯自定义咨询行（无 productId 且无 skuId）
      if (!item.skuId && !item.productId) {
        if (!item.customRequirement?.trim() && !item.skuCode?.trim() && !item.productName?.trim()) {
          throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
            code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
          })
        }
        snapshots.push({
          productId: null,
          skuId: null,
          skuVersionId: null,
          skuCodeSnapshot: item.skuCode?.trim() ?? null,
          productNameSnapshot: item.productName?.trim() ?? null,
          specSnapshot: {},
          quantity: item.quantity !== undefined ? item.quantity.toFixed(4) : null,
          unit: item.unit?.trim() ?? null,
          customRequirement: item.customRequirement?.trim() ?? null,
        })
        continue
      }

      let product: PimProductEntity | null = null
      let sku: PimSkuEntity | null = null

      if (item.skuId) {
        sku = await this.skuRepo.findOne({ where: { id: item.skuId } })
        if (sku?.status !== PIM_SKU_STATUS.ACTIVE) {
          throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
            code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
          })
        }
        if (item.productId && item.productId !== sku.productId) {
          throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
            code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
          })
        }
        product = await this.productRepo.findOne({ where: { id: sku.productId } })
      }
      else if (item.productId) {
        product = await this.productRepo.findOne({ where: { id: item.productId } })
      }

      if (product?.status !== PIM_PRODUCT_STATUS.ACTIVE) {
        throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
        })
      }

      const siteProduct = await this.siteProductRepo.findOne({
        where: { siteId, productId: product.id },
      })
      if (!siteProduct?.isPublished) {
        throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
        })
      }

      if (sku && this.siteProductSkuRepo) {
        const whitelistRows = await this.siteProductSkuRepo.find({
          where: { siteProductId: siteProduct.id },
        })
        if (whitelistRows.length > 0 && !whitelistRows.some(row => row.skuId === sku.id)) {
          throw businessError(CrmErrorCode.INQUIRY_PRODUCT_INVALID.message, {
            code: CrmErrorCode.INQUIRY_PRODUCT_INVALID,
          })
        }
      }

      const version = sku?.currentVersionId
        ? await this.skuVersionRepo.findOne({ where: { id: sku.currentVersionId } })
        : null

      const productNameSnapshot = version?.nameI18nSnapshot?.en
        ?? version?.nameI18nSnapshot?.['zh-CN']
        ?? sku?.nameI18n?.en
        ?? sku?.nameI18n?.['zh-CN']
        ?? product.nameI18n?.en
        ?? product.nameI18n?.['zh-CN']
        ?? item.productName?.trim()
        ?? product.spuCode

      snapshots.push({
        productId: product.id,
        skuId: sku?.id ?? null,
        skuVersionId: version?.id ?? sku?.currentVersionId ?? null,
        skuCodeSnapshot: version?.skuCodeSnapshot ?? sku?.skuCode ?? item.skuCode?.trim() ?? null,
        productNameSnapshot: productNameSnapshot.slice(0, 200),
        specSnapshot: version?.specSnapshot ?? sku?.specs ?? {},
        quantity: item.quantity !== undefined ? item.quantity.toFixed(4) : null,
        unit: item.unit?.trim() ?? version?.unitSnapshot ?? sku?.unit ?? null,
        customRequirement: item.customRequirement?.trim() ?? null,
      })
    }

    return snapshots
  }

  private async prepareAndStoreAttachments(
    siteId: string,
    inquiryId: string,
    attachments: PublicInquiryAttachmentDto[],
  ): Promise<PreparedAttachment[]> {
    const prepared: PreparedAttachment[] = []

    for (const att of attachments) {
      const cleanName = att.fileName.trim().replace(/[/\\]/g, '_')
      if (!cleanName || cleanName.includes('..')) {
        throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
        })
      }

      const buffer = Buffer.from(att.contentBase64, 'base64')
      if (buffer.length === 0 || buffer.length > CRM_ATTACHMENT_MAX_BYTES) {
        throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
        })
      }

      const id = randomUUID()
      const storageKey = `${CRM_INQUIRY_ATTACHMENTS_PREFIX}/${siteId}/${inquiryId}/${id}`
      await this.storageService.putObject(storageKey, buffer, {
        contentType: att.mimeType.trim(),
      })

      prepared.push({
        id,
        fileName: cleanName.slice(0, 200),
        mimeType: att.mimeType.trim().slice(0, 100),
        storageKey,
        buffer,
      })
    }

    return prepared
  }

  private async resolveIdentityAndAccount(
    manager: EntityManager,
    params: {
      siteId: string
      fullName: string
      jobTitle: string | null
      companyName: string | null
      countryCode: string | null
      locale: string
      emailInfo: ReturnType<typeof parseEmailIdentity>
      phone: string | null
      whatsapp: string | null
      routedOwnerId: string | null
      routedStatus: number
    },
  ): Promise<{
    accountId: string | null
    contactId: string | null
    disputed: boolean
    reviewType: number | null
    candidateAccountIds: string[]
    candidateContactIds: string[]
  }> {
    const txAccountRepo = manager.getRepository(CrmAccountEntity)
    const txContactRepo = manager.getRepository(CrmContactEntity)
    const txIdentityRepo = manager.getRepository(CrmContactIdentityEntity)

    const queries: { identityType: number, identityValue: string }[] = []
    if (params.emailInfo.email)
      queries.push({ identityType: CRM_IDENTITY_TYPE.EMAIL, identityValue: params.emailInfo.email })
    if (params.whatsapp)
      queries.push({ identityType: CRM_IDENTITY_TYPE.WHATSAPP, identityValue: params.whatsapp })
    if (params.phone)
      queries.push({ identityType: CRM_IDENTITY_TYPE.PHONE, identityValue: params.phone })

    const exactMatches = queries.length > 0
      ? await txIdentityRepo.find({
          where: queries.map(q => ({
            identityType: q.identityType,
            identityValue: q.identityValue,
            isSharedMailbox: false,
          })),
        })
      : []

    const matchedContactIds = [...new Set(exactMatches.map(m => m.contactId))]

    // 多个不同联系人跨渠道冲突 -> 身份歧义裁决
    if (matchedContactIds.length > 1) {
      const contacts = await txContactRepo.find({ where: { id: In(matchedContactIds) } })
      const accountIds = [...new Set(contacts.map(c => c.accountId).filter((v): v is string => Boolean(v)))]
      return {
        accountId: null,
        contactId: null,
        disputed: true,
        reviewType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
        candidateAccountIds: accountIds,
        candidateContactIds: matchedContactIds,
      }
    }

    // 命中唯一非共享身份
    if (matchedContactIds.length === 1) {
      const contact = await txContactRepo.findOne({ where: { id: matchedContactIds[0] } })
      let account = contact?.accountId
        ? await txAccountRepo.findOne({ where: { id: contact.accountId } })
        : null
      if (account?.status === CRM_ACCOUNT_STATUS.MERGED_ARCHIVED && account.mergedIntoId) {
        account = await txAccountRepo.findOne({ where: { id: account.mergedIntoId } })
      }

      // 跨站撞单检测：同一客户公司已有原负责人且归属其他站点，且当前站点分单结果与原负责人不一致
      const hasCrossSiteConflict = Boolean(
        account?.ownerId
        && account.primarySiteId
        && account.primarySiteId !== params.siteId
        && (
          params.routedStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
          || params.routedStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
          || (params.routedOwnerId && params.routedOwnerId !== account.ownerId)
        ),
      )

      if (hasCrossSiteConflict && account && contact) {
        return {
          accountId: account.id,
          contactId: contact.id,
          disputed: true,
          reviewType: CRM_MATCH_REVIEW_TYPE.CROSS_SITE_CONFLICT,
          candidateAccountIds: [account.id],
          candidateContactIds: [contact.id],
        }
      }

      // 补充登记新渠道身份（如本次新增了 whatsapp 或 phone）
      if (contact) {
        await this.appendMissingIdentities(txIdentityRepo, contact.id, params)
      }

      return {
        accountId: account?.id ?? null,
        contactId: contact?.id ?? null,
        disputed: false,
        reviewType: null,
        candidateAccountIds: [],
        candidateContactIds: [],
      }
    }

    // 检查共享邮箱（info@ / purchasing@ 等）或仅企业域名重合 -> 身份歧义待人工核对
    if (params.emailInfo.isSharedMailbox && params.emailInfo.email) {
      const sharedHits = await txIdentityRepo.find({
        where: {
          identityType: CRM_IDENTITY_TYPE.EMAIL,
          identityValue: params.emailInfo.email,
        },
      })
      const domainAccounts = params.emailInfo.corporateDomain
        ? await txAccountRepo.find({
            where: {
              emailDomain: params.emailInfo.corporateDomain,
              status: CRM_ACCOUNT_STATUS.ACTIVE,
            },
          })
        : []

      if (sharedHits.length > 0 || domainAccounts.length > 0) {
        return {
          accountId: null,
          contactId: null,
          disputed: true,
          reviewType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
          candidateAccountIds: [...new Set(domainAccounts.map(a => a.id))],
          candidateContactIds: [...new Set(sharedHits.map(h => h.contactId))],
        }
      }
    }

    if (params.emailInfo.corporateDomain) {
      const domainAccounts = await txAccountRepo.find({
        where: {
          emailDomain: params.emailInfo.corporateDomain,
          status: CRM_ACCOUNT_STATUS.ACTIVE,
        },
      })
      if (domainAccounts.length > 0) {
        return {
          accountId: null,
          contactId: null,
          disputed: true,
          reviewType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
          candidateAccountIds: domainAccounts.map(a => a.id),
          candidateContactIds: [],
        }
      }
    }

    // 无命中：新建客户公司（当提供公司名或企业邮箱域名时）与联系人及身份映射
    let newAccountId: string | null = null
    if (params.companyName || params.emailInfo.corporateDomain) {
      const account = await txAccountRepo.save(
        txAccountRepo.create({
          accountNo: generateBizNo('ACC'),
          companyName: params.companyName ?? params.emailInfo.corporateDomain ?? params.fullName,
          countryCode: params.countryCode,
          emailDomain: params.emailInfo.corporateDomain,
          ownerId: null,
          primarySiteId: params.siteId,
          status: CRM_ACCOUNT_STATUS.ACTIVE,
        }),
      )
      newAccountId = account.id
    }

    const contact = await txContactRepo.save(
      txContactRepo.create({
        accountId: newAccountId,
        fullName: params.fullName,
        jobTitle: params.jobTitle,
        primaryEmail: params.emailInfo.email,
        phone: params.phone,
        locale: params.locale,
        ownerId: null,
        isPrimary: true,
      }),
    )

    await this.appendMissingIdentities(txIdentityRepo, contact.id, params)

    return {
      accountId: newAccountId,
      contactId: contact.id,
      disputed: false,
      reviewType: null,
      candidateAccountIds: [],
      candidateContactIds: [],
    }
  }

  private async appendMissingIdentities(
    txIdentityRepo: Repository<CrmContactIdentityEntity>,
    contactId: string,
    params: {
      emailInfo: ReturnType<typeof parseEmailIdentity>
      phone: string | null
      whatsapp: string | null
    },
  ): Promise<void> {
    const candidates: { identityType: number, identityValue: string, isSharedMailbox: boolean }[] = []
    if (params.emailInfo.email) {
      candidates.push({
        identityType: CRM_IDENTITY_TYPE.EMAIL,
        identityValue: params.emailInfo.email,
        isSharedMailbox: params.emailInfo.isSharedMailbox,
      })
    }
    if (params.whatsapp) {
      candidates.push({
        identityType: CRM_IDENTITY_TYPE.WHATSAPP,
        identityValue: params.whatsapp,
        isSharedMailbox: false,
      })
    }
    if (params.phone) {
      candidates.push({
        identityType: CRM_IDENTITY_TYPE.PHONE,
        identityValue: params.phone,
        isSharedMailbox: false,
      })
    }

    for (const item of candidates) {
      const exists = await txIdentityRepo.findOne({
        where: {
          identityType: item.identityType,
          identityValue: item.identityValue,
        },
      })
      if (!exists) {
        await txIdentityRepo.save(
          txIdentityRepo.create({
            contactId,
            identityType: item.identityType,
            identityValue: item.identityValue,
            isSharedMailbox: item.isSharedMailbox,
            verified: false,
          }),
        )
      }
    }
  }

  private async findMatchingOpenOpportunity(
    txOppRepo: Repository<CrmOpportunityEntity>,
    accountId: string | null,
    contactId: string | null,
    siteId: string,
    projectTitle: string | null,
  ): Promise<CrmOpportunityEntity | null> {
    if (!accountId && !contactId)
      return null

    const whereClause = accountId
      ? {
          accountId,
          originSiteId: siteId,
          stage: Not(In([CRM_OPPORTUNITY_STAGE.WON, CRM_OPPORTUNITY_STAGE.LOST])),
        }
      : {
          primaryContactId: contactId!,
          originSiteId: siteId,
          stage: Not(In([CRM_OPPORTUNITY_STAGE.WON, CRM_OPPORTUNITY_STAGE.LOST])),
        }

    const candidates = await txOppRepo.find({
      where: whereClause,
      order: { updateTime: 'DESC' },
    })
    if (candidates.length === 0)
      return null

    if (projectTitle) {
      const normalizedTitle = projectTitle.toLowerCase()
      const exactTitle = candidates.find(o => o.title.toLowerCase() === normalizedTitle)
      if (exactTitle)
        return exactTitle
      return null
    }

    return candidates[0]
  }

  /**
   * 非阻断派发提醒通知：使用 SAVEPOINT（若处于真实事务）保证通知故障绝不拖垮询盘受理事务
   */
  private async dispatchNotificationSafely(
    input: Parameters<NotificationService['dispatchNotification']>[0],
    manager: EntityManager,
  ): Promise<void> {
    const canSavepoint = Boolean(manager.queryRunner?.isTransactionActive && typeof manager.query === 'function')
    if (canSavepoint)
      await manager.query('SAVEPOINT crm_intake_notify')

    try {
      await this.notificationService.dispatchNotification(input, manager)
      if (canSavepoint)
        await manager.query('RELEASE SAVEPOINT crm_intake_notify')
    }
    catch (err: unknown) {
      if (canSavepoint)
        await manager.query('ROLLBACK TO SAVEPOINT crm_intake_notify').catch(() => undefined)
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`询盘受理通知派发失败（已降级放行，不影响受理）[bizId=${input.bizId}]：${msg}`)
    }
  }
}
