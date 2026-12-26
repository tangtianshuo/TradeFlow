/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 统一询盘受理服务（CrmIntakeService）：站点与 SKU 快照校验、三层去重匹配、单人直通分单、自动回执、AI 预审派单与待办通知入队
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { createHash, randomUUID } from 'node:crypto'
import { In, Not } from 'typeorm'
import type { DataSource, EntityManager, ObjectLiteral, Repository } from 'typeorm'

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
import { UserEntity } from '../../system/entities/user.entity'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CrmAiTriagePortRegistry,
  CrmMailPortRegistry,
} from '../crm-ports.registry'
import {
  CRM_ACCOUNT_STATUS,
  CRM_AI_TRIAGE_STATUS,
  CRM_ASSIGNMENT_STATUS,
  CRM_ATTACHMENT_SCAN_STATUS,
  CRM_ATTACHMENT_SINGLE_MAX_BYTES,
  CRM_ATTACHMENT_TOTAL_MAX_BYTES,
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
import type {
  CrmAutoReceiptTemplateI18n,
  CrmInquiryCustomizationMeta,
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
import { CrmSiteIntakePolicyEntity } from '../entities/crm-site-intake-policy.entity'
import { CrmTodoEntity } from '../entities/crm-todo.entity'
import { CrmErrorCode } from '../error-codes'
import { CRM_PERMISSION_CODES } from '../permissions'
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

interface IntakeTxOutput {
  vo: PublicInquirySubmitVo
  inquiry: CrmInquiryEntity
  policy: CrmSiteIntakePolicyEntity | null
  email: string | null
}

const MAX_INQUIRY_ATTACHMENT_COUNT = 5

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

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

function normalizeCustomizationMeta(
  meta?: CrmInquiryCustomizationMeta | null,
): CrmInquiryCustomizationMeta | null {
  if (!meta || typeof meta !== 'object')
    return null

  const normalized: CrmInquiryCustomizationMeta = {}
  if (meta.customizationType)
    normalized.customizationType = meta.customizationType
  if (meta.estimatedQuantity !== undefined && meta.estimatedQuantity !== null)
    normalized.estimatedQuantity = Number(meta.estimatedQuantity)
  if (meta.targetMarket?.trim())
    normalized.targetMarket = meta.targetMarket.trim()
  if (meta.customNotes?.trim())
    normalized.customNotes = meta.customNotes.trim()

  return Object.keys(normalized).length > 0 ? normalized : null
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
    @Optional()
    @InjectRepository(CrmSiteIntakePolicyEntity)
    private readonly intakePolicyRepo?: Repository<CrmSiteIntakePolicyEntity>,
    @Optional()
    @InjectRepository(UserEntity)
    private readonly userRepo?: Repository<UserEntity>,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
    @Optional()
    private readonly mailPortRegistry?: CrmMailPortRegistry,
    @Optional()
    private readonly aiTriagePortRegistry?: CrmAiTriagePortRegistry,
    @Optional()
    private readonly permissionService?: PermissionService,
  ) {}

  /** 独立站公开表单统一受理入口 */
  async submitPublicInquiry(dto: PublicInquirySubmitDto): Promise<PublicInquirySubmitVo> {
    if (!dto.fullName?.trim())
      throw businessError('联系人姓名不能为空')

    const hasContact = [dto.email, dto.phone, dto.whatsapp].some(val => Boolean(val?.trim()))
    if (!hasContact)
      throw businessError('请至少填写邮箱、电话或 WhatsApp 中的一项联系方式')

    const normalizedMeta = normalizeCustomizationMeta(dto.customizationMeta)
    const hasContent = Boolean(dto.messageBody?.trim())
      || (dto.items?.length ?? 0) > 0
      || normalizedMeta !== null
    if (!hasContent)
      throw businessError('请填写询盘需求留言或至少选择一项询价商品')

    return this.intake({
      ...dto,
      sourceType: CRM_INQUIRY_SOURCE.FORM,
    })
  }

  /**
   * 统一询盘受理引擎（支持独立站表单、站点邮件与销售手工登记）：
   * 1. 校验站点启用态、商品/SKU 在售与版本快照冻结、附件体积上限
   * 2. 第 1 层：同 (siteId, submissionKey) 载荷哈希幂等与冲突拦截
   * 3. 第 2 层：三层身份去重匹配（支持单人直通模式免裁决归并）
   * 4. 第 3 层：开放同项目商机归并或新开商机 + 分单规则/单人直通 + 待办 + 通知 + 自动回执 + 线程回填 + AI 预审触发
   */
  async intake(input: UnifiedIntakeInput): Promise<PublicInquirySubmitVo> {
    const site = await this.siteRepo.findOne({ where: { id: input.siteId } })
    if (site?.status !== CMS_SITE_STATUS.ACTIVE) {
      throw businessError(CrmErrorCode.INQUIRY_SITE_INVALID.message, {
        code: CrmErrorCode.INQUIRY_SITE_INVALID,
      })
    }

    const countryInfo = normalizeInquiryCountry(input.countryCode)
    const normalizedCustomizationMeta = normalizeCustomizationMeta(input.customizationMeta)
    const normalizedInput: UnifiedIntakeInput = {
      ...input,
      countryCode: countryInfo.countryCode ?? undefined,
      customizationMeta: normalizedCustomizationMeta ?? undefined,
      attribution: countryInfo.preservedCountryName
        ? { ...(input.attribution ?? {}), countryName: countryInfo.preservedCountryName }
        : input.attribution,
    }

    const attachmentDigests = (normalizedInput.attachments?.length ?? 0) > 0
      ? normalizedInput.attachments!.map(att => ({
          fileName: att.fileName.trim(),
          mimeType: att.mimeType.trim(),
          sha256: createHash('sha256').update(att.contentBase64.trim()).digest('hex'),
        }))
      : undefined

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
      customizationMeta: normalizedCustomizationMeta ?? undefined,
      attachments: attachmentDigests,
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
            accountId: existing.accountId ?? null,
            contactId: existing.contactId ?? null,
            opportunityId: existing.opportunityId ?? null,
            ownerId: existing.ownerId ?? null,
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

    let txOutput: IntakeTxOutput
    try {
      txOutput = await this.dataSource.transaction(async (manager) => {
        return this.executeIntakeInTx(
          manager,
          normalizedInput,
          inquiryId,
          submissionKey,
          payloadHash,
          normalizedCustomizationMeta,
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

    await this.runPostCommitHooks({
      siteName: site.name ?? 'Official Store',
      input: normalizedInput,
      txOutput,
      resolvedItems,
    })

    return txOutput.vo
  }

  private async executeIntakeInTx(
    manager: EntityManager,
    input: UnifiedIntakeInput,
    inquiryId: string,
    submissionKey: string | null,
    payloadHash: string,
    customizationMeta: CrmInquiryCustomizationMeta | null,
    resolvedItems: ResolvedInquiryItemSnapshot[],
    preparedAttachments: PreparedAttachment[],
  ): Promise<IntakeTxOutput> {
    const txAccountRepo = manager.getRepository(CrmAccountEntity)
    const txContactRepo = manager.getRepository(CrmContactEntity)
    const txInquiryRepo = manager.getRepository(CrmInquiryEntity)
    const txItemRepo = manager.getRepository(CrmInquiryItemEntity)
    const txAttRepo = manager.getRepository(CrmInquiryAttachmentEntity)
    const txOppRepo = manager.getRepository(CrmOpportunityEntity)
    const txReviewRepo = manager.getRepository(CrmMatchReviewEntity)
    const txTodoRepo = manager.getRepository(CrmTodoEntity)
    const txLogRepo = manager.getRepository(CrmActivityLogEntity)

    const txPolicyRepo = this.resolveOptionalRepo(manager, CrmSiteIntakePolicyEntity, this.intakePolicyRepo)
    const txUserRepo = this.resolveOptionalRepo(manager, UserEntity, this.userRepo)

    const now = input.receivedAt ?? new Date()
    const locale = (input.locale ?? '').trim() || 'en'
    const countryCode = (input.countryCode ?? '').trim().toUpperCase() || null
    const emailInfo = parseEmailIdentity(input.email)
    const normalizedPhone = normalizePhoneValue(input.phone)
    const normalizedWhatsapp = normalizePhoneValue(input.whatsapp)

    const policy = typeof txPolicyRepo?.findOne === 'function'
      ? await txPolicyRepo.findOne({ where: { siteId: input.siteId } })
      : null
    const soloDirectOwnerId = !input.preferredOwnerId
      ? await this.resolveActiveSoloDirectOwner(policy, input.siteId, txUserRepo)
      : null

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
      : soloDirectOwnerId
        ? {
            assignmentStatus: CRM_ASSIGNMENT_STATUS.ACCEPTED,
            ownerId: soloDirectOwnerId,
            ruleId: null,
            routingMode: null,
            reason: '站点单人直通自动接单',
          }
        : await this.routingService.resolveRouting(
            { siteId: input.siteId, locale, countryCode },
            manager,
          )

    // 第 2 层：联系人 / 客户企业三层匹配（单人直通模式下对同负责人共享邮箱与跨站客户自动免裁决归并）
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
      soloDirectOwnerId,
      txUserRepo,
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
        if (soloDirectOwnerId) {
          if (!openOpp.ownerId || openOpp.ownerId === soloDirectOwnerId) {
            finalOwnerId = soloDirectOwnerId
            finalAssignmentStatus = CRM_ASSIGNMENT_STATUS.ACCEPTED
            if (!openOpp.ownerId) {
              openOpp.ownerId = soloDirectOwnerId
              await txOppRepo.save(openOpp)
            }
          }
          else if (!input.preferredOwnerId) {
            finalOwnerId = openOpp.ownerId
            finalAssignmentStatus = CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
          }
        }
        else if (openOpp.ownerId && !input.preferredOwnerId) {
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

    const shouldTriggerAiTriage = Boolean(policy?.aiTriageEnabled && policy?.aiWorkerId)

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
        customizationMeta,
        aiTriageStatus: shouldTriggerAiTriage
          ? CRM_AI_TRIAGE_STATUS.RUNNING
          : CRM_AI_TRIAGE_STATUS.IDLE,
        aiTriageTaskId: null,
        aiTriageSnapshot: null,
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

    const inquiryDeepLink = `/crm/inquiry?inquiryId=${inquiry.id}`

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
          deepLinkPath: inquiryDeepLink,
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

      if (!input.autoClaimByActor || input.actorId !== finalOwnerId) {
        await this.dispatchNotificationSafely(
          {
            recipientUserId: finalOwnerId,
            siteId: input.siteId,
            eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED,
            bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
            bizId: inquiry.id,
            title: `【新询盘待首复】${inquiry.inquiryNo}`,
            summary: '您有一条新的独立站/渠道询盘已自动接单，请及时审阅并完成首次回复。',
            deepLinkPath: inquiryDeepLink,
            dueAt: deadlines.firstReplyDeadlineAt,
          },
          manager,
        )
      }
    }
    else if (
      !finalOwnerId
      && (
        finalAssignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
        || finalAssignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
      )
    ) {
      await this.notifyFallbackSiteAdmins(
        manager,
        txUserRepo,
        inquiry,
        deadlines.acceptDeadlineAt,
        finalAssignmentStatus,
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

    return {
      vo: {
        inquiryId: inquiry.id,
        inquiryNo: inquiry.inquiryNo,
        assignmentStatus: inquiry.assignmentStatus,
        deduplicated: false,
        accountId: inquiry.accountId,
        contactId: inquiry.contactId,
        opportunityId: inquiry.opportunityId,
        ownerId: inquiry.ownerId,
      },
      inquiry,
      policy,
      email: emailInfo.email,
    }
  }

  /**
   * 事务提交后非阻塞协同钩子：
   * 1. 入站邮件回填原 mail_thread 的客户/联系人/商机/负责人
   * 2. 独立站表单买家固定模板收件确认回执（仅 FORM + 开启策略 + 未命中抑制）
   * 3. 事件驱动 AI 询盘分诊派单（异常降级置 FAILED，绝不回滚或阻断询盘提交）
   */
  private async runPostCommitHooks(params: {
    siteName: string
    input: UnifiedIntakeInput
    txOutput: IntakeTxOutput
    resolvedItems: ResolvedInquiryItemSnapshot[]
  }): Promise<void> {
    const { siteName, input, txOutput, resolvedItems } = params
    const { inquiry, policy, email, vo } = txOutput

    // 1. 回填来源邮件线程 CRM 上下文（覆盖实时入站与 MailIntakeRetryHandler 重试路径）
    if (input.sourceMailMessageId && this.mailPortRegistry?.getPort()?.backfillThreadCrmContext) {
      try {
        await this.mailPortRegistry.backfillThreadCrmContext({
          mailMessageId: input.sourceMailMessageId,
          accountId: vo.accountId ?? null,
          contactId: vo.contactId ?? null,
          opportunityId: vo.opportunityId ?? null,
          ownerId: vo.ownerId ?? null,
        })
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`入站邮件线程回填 CRM 上下文失败（不影响受理）[inquiryId=${inquiry.id}]：${msg}`)
      }
    }

    // 2. 实时独立站表单固定模板买家确认回执（AUTO_REPLY，不计入人工首复 SLA）
    if (
      input.sourceType === CRM_INQUIRY_SOURCE.FORM
      && email
      && policy?.autoReceiptEnabled === true
      && this.mailPortRegistry?.getPort()?.enqueueAutoReceiptMail
    ) {
      try {
        const suppression = await this.mailPortRegistry.checkEmailSuppression(email)
        if (!suppression.suppressed) {
          const rendered = this.renderAutoReceiptTemplate({
            siteName,
            locale: inquiry.locale,
            inquiryNo: inquiry.inquiryNo,
            fullName: input.fullName.trim(),
            items: resolvedItems,
            templateI18n: policy.autoReceiptTemplateI18n,
          })
          await this.mailPortRegistry.enqueueAutoReceiptMail({
            siteId: inquiry.siteId,
            toEmail: email,
            senderIdentityId: policy.autoReceiptSenderIdentityId ?? null,
            subject: rendered.subject,
            bodyHtml: rendered.bodyHtml,
            inquiryId: inquiry.id,
            ownerId: inquiry.ownerId,
          })
        }
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`买家固定模板确认回执入队失败（不影响受理）[inquiryId=${inquiry.id}]：${msg}`)
      }
    }

    // 3. 事件驱动 AI 询盘分诊派单
    if (policy?.aiTriageEnabled === true && policy.aiWorkerId) {
      const triageOwnerId = inquiry.ownerId ?? policy.directOwnerId
      if (!triageOwnerId || !this.aiTriagePortRegistry?.hasPort()) {
        await this.persistInquiryAiTriageState(inquiry, CRM_AI_TRIAGE_STATUS.FAILED, null)
        return
      }

      try {
        const dispatched = await this.aiTriagePortRegistry.dispatchInquiryTriage({
          inquiryId: inquiry.id,
          siteId: inquiry.siteId,
          workerId: policy.aiWorkerId,
          ownerUserId: triageOwnerId,
        })
        if (dispatched?.taskId) {
          await this.persistInquiryAiTriageState(inquiry, CRM_AI_TRIAGE_STATUS.RUNNING, dispatched.taskId)
        }
        else {
          await this.persistInquiryAiTriageState(inquiry, CRM_AI_TRIAGE_STATUS.FAILED, null)
        }
      }
      catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        this.logger.warn(`AI 询盘预审自动派单降级为 FAILED（不影响受理）[inquiryId=${inquiry.id}]：${msg}`)
        await this.persistInquiryAiTriageState(inquiry, CRM_AI_TRIAGE_STATUS.FAILED, null)
      }
    }
  }

  private async persistInquiryAiTriageState(
    inquiry: CrmInquiryEntity,
    status: number,
    taskId: string | null,
  ): Promise<void> {
    if (inquiry.aiTriageStatus !== CRM_AI_TRIAGE_STATUS.READY)
      inquiry.aiTriageStatus = status
    if (taskId !== null || status !== CRM_AI_TRIAGE_STATUS.RUNNING)
      inquiry.aiTriageTaskId = taskId

    try {
      if (typeof this.inquiryRepo?.createQueryBuilder === 'function') {
        const res = await this.inquiryRepo
          .createQueryBuilder()
          .update(CrmInquiryEntity)
          .set({
            aiTriageStatus: status,
            ...(taskId !== null || status !== CRM_AI_TRIAGE_STATUS.RUNNING
              ? { aiTriageTaskId: taskId }
              : {}),
          })
          .where('id = :id AND deleted_at IS NULL AND ai_triage_status <> :readyStatus', {
            id: inquiry.id,
            readyStatus: CRM_AI_TRIAGE_STATUS.READY,
          })
          .execute()

        if (
          status === CRM_AI_TRIAGE_STATUS.RUNNING
          && (res.affected ?? 0) === 0
          && taskId !== null
        ) {
          await this.inquiryRepo
            .createQueryBuilder()
            .update(CrmInquiryEntity)
            .set({ aiTriageTaskId: taskId })
            .where('id = :id AND deleted_at IS NULL AND ai_triage_task_id IS NULL', {
              id: inquiry.id,
            })
            .execute()
        }
        return
      }

      if (typeof this.inquiryRepo?.update === 'function') {
        const res = await this.inquiryRepo.update(
          {
            id: inquiry.id,
            aiTriageStatus: Not(CRM_AI_TRIAGE_STATUS.READY),
          },
          {
            aiTriageStatus: status,
            ...(taskId !== null || status !== CRM_AI_TRIAGE_STATUS.RUNNING
              ? { aiTriageTaskId: taskId }
              : {}),
          },
        )
        if (
          status === CRM_AI_TRIAGE_STATUS.RUNNING
          && (res.affected ?? 0) === 0
          && taskId !== null
        ) {
          await this.inquiryRepo.update(
            { id: inquiry.id },
            { aiTriageTaskId: taskId },
          )
        }
        return
      }

      if (typeof this.inquiryRepo?.save === 'function')
        await this.inquiryRepo.save(inquiry)
    }
    catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`回写询盘 AI 预审状态失败 [inquiryId=${inquiry.id}]：${msg}`)
    }
  }

  private renderAutoReceiptTemplate(params: {
    siteName: string
    locale: string
    inquiryNo: string
    fullName: string
    items: ResolvedInquiryItemSnapshot[]
    templateI18n?: CrmAutoReceiptTemplateI18n | null
  }): { subject: string, bodyHtml: string } {
    const isZh = params.locale.toLowerCase().startsWith('zh')
    const customTpl = isZh
      ? (params.templateI18n?.['zh-CN'] ?? params.templateI18n?.zh ?? params.templateI18n?.en)
      : (params.templateI18n?.en ?? params.templateI18n?.['zh-CN'])

    const itemNames = params.items
      .map(item => item.productNameSnapshot ?? item.skuCodeSnapshot ?? item.customRequirement)
      .filter((v): v is string => Boolean(v?.trim()))
    const itemsSummaryText = itemNames.length > 0
      ? itemNames.slice(0, 5).join(', ')
      : (isZh ? '通用咨询需求' : 'General Inquiry')

    const safeSiteName = escapeHtml(params.siteName)
    const safeInquiryNo = escapeHtml(params.inquiryNo)
    const safeFullName = escapeHtml(params.fullName)
    const safeItemsSummary = escapeHtml(itemsSummaryText)

    const applyTokens = (tpl: string, escapeValues: boolean): string =>
      tpl
        .replaceAll('{{siteName}}', escapeValues ? safeSiteName : params.siteName)
        .replaceAll('{{inquiryNo}}', escapeValues ? safeInquiryNo : params.inquiryNo)
        .replaceAll('{{fullName}}', escapeValues ? safeFullName : params.fullName)
        .replaceAll('{{itemsSummary}}', escapeValues ? safeItemsSummary : itemsSummaryText)

    if (customTpl?.subject?.trim() && customTpl.bodyHtml?.trim()) {
      return {
        subject: applyTokens(customTpl.subject.trim(), false).slice(0, 200),
        bodyHtml: applyTokens(customTpl.bodyHtml.trim(), true),
      }
    }

    if (isZh) {
      return {
        subject: `【${params.siteName}】已收到您的询盘（受理编号：${params.inquiryNo}）`,
        bodyHtml: [
          `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;">`,
          `<p>尊敬的 ${safeFullName}，您好：</p>`,
          `<p>感谢您联系 <strong>${safeSiteName}</strong>。我们已收到您的咨询信息，系统受理编号为 <strong>${safeInquiryNo}</strong>。</p>`,
          `<p>咨询摘要：${safeItemsSummary}</p>`,
          `<p>我们的业务顾问将在工作时间内尽快审阅您的需求并与您取得联系。此邮件为系统自动收件确认，不包含任何报价或规格承诺。</p>`,
          `<p>顺祝商祺，<br/>${safeSiteName} 团队</p>`,
          `</div>`,
        ].join(''),
      }
    }

    return {
      subject: `[${params.siteName}] We have received your inquiry (${params.inquiryNo})`,
      bodyHtml: [
        `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;">`,
        `<p>Dear ${safeFullName},</p>`,
        `<p>Thank you for contacting <strong>${safeSiteName}</strong>. We have received your inquiry under reference number <strong>${safeInquiryNo}</strong>.</p>`,
        `<p>Inquiry summary: ${safeItemsSummary}</p>`,
        `<p>Our specialist is reviewing your request and will get back to you within business hours. Please note this is an automated acknowledgement and does not constitute a price or specification commitment.</p>`,
        `<p>Best regards,<br/>${safeSiteName} Team</p>`,
        `</div>`,
      ].join(''),
    }
  }

  private resolveOptionalRepo<T extends ObjectLiteral>(
    manager: EntityManager,
    entity: new () => T,
    fallback?: Repository<T>,
  ): Repository<T> | undefined {
    try {
      const txRepo = typeof manager.getRepository === 'function'
        ? manager.getRepository(entity)
        : undefined
      if (txRepo && typeof txRepo.findOne === 'function')
        return txRepo
    }
    catch {
      // data-source-stub 等未注册新实体的桩回退至构造注入仓储
    }
    return fallback
  }

  private async resolveActiveSoloDirectOwner(
    policy: CrmSiteIntakePolicyEntity | null,
    siteId: string,
    txUserRepo?: Repository<UserEntity>,
  ): Promise<string | null> {
    if (!policy?.directAssignEnabled || !policy.directOwnerId)
      return null

    const ownerId = policy.directOwnerId
    if (typeof txUserRepo?.findOne === 'function') {
      const owner = await txUserRepo.findOne({ where: { id: ownerId } })
      if (!owner?.status || owner.isAi) {
        this.logger.warn(`站点单人直通负责人不存在或已停用，回退常规分单 [siteId=${siteId}, ownerId=${ownerId}]`)
        return null
      }
    }

    if (typeof this.siteScopeService?.assertSiteAccess === 'function') {
      try {
        await this.siteScopeService.assertSiteAccess(ownerId, siteId)
      }
      catch {
        this.logger.warn(`站点单人直通负责人无该站访问权，回退常规分单 [siteId=${siteId}, ownerId=${ownerId}]`)
        return null
      }
    }

    return ownerId
  }

  private async isOwnedByAnotherActiveHuman(
    candidateOwnerId: string | null | undefined,
    soloDirectOwnerId: string,
    txUserRepo?: Repository<UserEntity>,
  ): Promise<boolean> {
    if (!candidateOwnerId || candidateOwnerId === soloDirectOwnerId)
      return false

    if (typeof txUserRepo?.findOne === 'function') {
      const owner = await txUserRepo.findOne({ where: { id: candidateOwnerId } })
      return Boolean(owner?.status && !owner.isAi)
    }

    return true
  }

  private async notifyFallbackSiteAdmins(
    manager: EntityManager,
    txUserRepo: Repository<UserEntity> | undefined,
    inquiry: CrmInquiryEntity,
    dueAt: Date | null,
    assignmentStatus: number,
  ): Promise<void> {
    if (
      typeof txUserRepo?.find !== 'function'
      || typeof this.permissionService?.getUserPermissionCodes !== 'function'
    ) {
      return
    }

    try {
      const activeUsers = await txUserRepo.find({ where: { status: true } })
      const title = assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
        ? `【新询盘待裁决】${inquiry.inquiryNo}`
        : `【新询盘待分配】${inquiry.inquiryNo}`

      for (const user of activeUsers) {
        if (user.isAi)
          continue
        const codes = await this.permissionService.getUserPermissionCodes(user.id)
        if (!codes.includes(CRM_PERMISSION_CODES.INQUIRY_ASSIGN))
          continue
        if (typeof this.siteScopeService?.canAccessSite === 'function') {
          const allowed = await this.siteScopeService.canAccessSite(user.id, inquiry.siteId)
          if (!allowed)
            continue
        }

        await this.dispatchNotificationSafely(
          {
            recipientUserId: user.id,
            siteId: inquiry.siteId,
            eventType: NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED,
            bizType: NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
            bizId: inquiry.id,
            title,
            summary: '收到一条尚未指派负责人的新询盘，请前往工作台分配或裁决。',
            deepLinkPath: `/crm/inquiry?inquiryId=${inquiry.id}`,
            dueAt,
          },
          manager,
        )
      }
    }
    catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.logger.warn(`无主询盘主管兜底通知查询异常（已降级放行）[inquiryId=${inquiry.id}]：${msg}`)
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
    if (attachments.length > MAX_INQUIRY_ATTACHMENT_COUNT) {
      throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
        code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
      })
    }

    const decodedCandidates: PreparedAttachment[] = []
    let totalBytes = 0

    for (const att of attachments) {
      const cleanName = att.fileName.trim().replace(/[/\\]/g, '_')
      if (!cleanName || cleanName.includes('..')) {
        throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
        })
      }

      const rawBase64 = att.contentBase64.trim().replace(/^data:[^,]+;base64,/i, '')
      if (!rawBase64) {
        throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
        })
      }

      const buffer = Buffer.from(rawBase64, 'base64')
      totalBytes += buffer.length
      if (
        buffer.length === 0
        || buffer.length > CRM_ATTACHMENT_SINGLE_MAX_BYTES
        || totalBytes > CRM_ATTACHMENT_TOTAL_MAX_BYTES
      ) {
        throw businessError(CrmErrorCode.INQUIRY_ATTACHMENT_INVALID.message, {
          code: CrmErrorCode.INQUIRY_ATTACHMENT_INVALID,
        })
      }

      const id = randomUUID()
      const storageKey = `${CRM_INQUIRY_ATTACHMENTS_PREFIX}/${siteId}/${inquiryId}/${id}`
      decodedCandidates.push({
        id,
        fileName: cleanName.slice(0, 200),
        mimeType: att.mimeType.trim().slice(0, 100),
        storageKey,
        buffer,
      })
    }

    const uploaded: PreparedAttachment[] = []
    try {
      for (const item of decodedCandidates) {
        await this.storageService.putObject(item.storageKey, item.buffer, {
          contentType: item.mimeType,
        })
        uploaded.push(item)
      }
      return uploaded
    }
    catch (err: unknown) {
      for (const item of uploaded)
        await this.storageService.deleteObject(item.storageKey).catch(() => undefined)
      throw err
    }
  }

  private sortAccountsNewestFirst(accounts: CrmAccountEntity[]): CrmAccountEntity[] {
    return [...accounts].sort((a, b) => {
      const ta = a.createTime instanceof Date ? a.createTime.getTime() : 0
      const tb = b.createTime instanceof Date ? b.createTime.getTime() : 0
      return tb - ta
    })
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
      soloDirectOwnerId: string | null
      txUserRepo?: Repository<UserEntity>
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

    // 多个不同联系人跨渠道冲突 -> 单人模式同负责人免裁决，多人模式进入身份歧义裁决
    if (matchedContactIds.length > 1) {
      const contacts = await txContactRepo.find({ where: { id: In(matchedContactIds) } })
      const accountIds = [...new Set(contacts.map(c => c.accountId).filter((v): v is string => Boolean(v)))]

      if (params.soloDirectOwnerId) {
        const accounts = accountIds.length > 0
          ? await txAccountRepo.find({ where: { id: In(accountIds) } })
          : []
        let hasOtherOwner = false
        for (const acc of accounts) {
          if (await this.isOwnedByAnotherActiveHuman(acc.ownerId, params.soloDirectOwnerId, params.txUserRepo)) {
            hasOtherOwner = true
            break
          }
        }
        if (!hasOtherOwner) {
          for (const cnt of contacts) {
            if (await this.isOwnedByAnotherActiveHuman(cnt.ownerId, params.soloDirectOwnerId, params.txUserRepo)) {
              hasOtherOwner = true
              break
            }
          }
        }
        if (!hasOtherOwner) {
          const activeAccounts = this.sortAccountsNewestFirst(
            accounts.filter(a => a.status === CRM_ACCOUNT_STATUS.ACTIVE),
          )
          const targetAccount = activeAccounts[0] ?? null
          const targetContact = (targetAccount
            ? contacts.find(c => c.accountId === targetAccount.id)
            : null) ?? contacts[0]
          if (targetContact)
            await this.appendMissingIdentities(txIdentityRepo, targetContact.id, params)
          return {
            accountId: targetAccount?.id ?? targetContact?.accountId ?? null,
            contactId: targetContact?.id ?? null,
            disputed: false,
            reviewType: null,
            candidateAccountIds: [],
            candidateContactIds: [],
          }
        }
      }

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

      // 跨站撞单检测：单人直通模式下仅当候选客户属于另一位启用真人销售时才进入待裁决
      const hasCrossSiteConflict = params.soloDirectOwnerId
        ? Boolean(
            account?.primarySiteId
            && account.primarySiteId !== params.siteId
            && await this.isOwnedByAnotherActiveHuman(
              account.ownerId,
              params.soloDirectOwnerId,
              params.txUserRepo,
            ),
          )
        : Boolean(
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

    // 检查共享邮箱（info@ / purchasing@ 等）或仅企业域名重合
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
        if (params.soloDirectOwnerId) {
          const sharedContactIds = [...new Set(sharedHits.map(h => h.contactId))]
          const sharedContacts = sharedContactIds.length > 0
            ? await txContactRepo.find({ where: { id: In(sharedContactIds) } })
            : []

          const extraAccountIds = sharedContacts
            .map(c => c.accountId)
            .filter((id): id is string => Boolean(id) && !domainAccounts.some(a => a.id === id))
          const extraAccounts = extraAccountIds.length > 0
            ? await txAccountRepo.find({
                where: { id: In(extraAccountIds), status: CRM_ACCOUNT_STATUS.ACTIVE },
              })
            : []

          const candidateAccounts = this.sortAccountsNewestFirst([
            ...domainAccounts,
            ...extraAccounts,
          ])

          let hasOtherOwner = false
          for (const acc of candidateAccounts) {
            if (await this.isOwnedByAnotherActiveHuman(acc.ownerId, params.soloDirectOwnerId, params.txUserRepo)) {
              hasOtherOwner = true
              break
            }
          }
          if (!hasOtherOwner) {
            for (const cnt of sharedContacts) {
              if (await this.isOwnedByAnotherActiveHuman(cnt.ownerId, params.soloDirectOwnerId, params.txUserRepo)) {
                hasOtherOwner = true
                break
              }
            }
          }

          if (hasOtherOwner) {
            return {
              accountId: null,
              contactId: null,
              disputed: true,
              reviewType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
              candidateAccountIds: [...new Set(candidateAccounts.map(a => a.id))],
              candidateContactIds: sharedContactIds,
            }
          }

          if (candidateAccounts.length > 0) {
            const targetAccount = candidateAccounts[0]
            const existingContact = sharedContacts.find(
              c => c.accountId === targetAccount.id && c.fullName.toLowerCase() === params.fullName.toLowerCase(),
            ) ?? sharedContacts.find(c => c.accountId === targetAccount.id)

            const contact = existingContact ?? await txContactRepo.save(
              txContactRepo.create({
                accountId: targetAccount.id,
                fullName: params.fullName,
                jobTitle: params.jobTitle,
                primaryEmail: params.emailInfo.email,
                phone: params.phone,
                locale: params.locale,
                ownerId: params.soloDirectOwnerId,
                isPrimary: false,
              }),
            )
            await this.appendMissingIdentities(txIdentityRepo, contact.id, params)

            return {
              accountId: targetAccount.id,
              contactId: contact.id,
              disputed: false,
              reviewType: null,
              candidateAccountIds: [],
              candidateContactIds: [],
            }
          }
          // 仅共享邮箱且无既有客户主档：向下落入默认建独立联系人/客户分支并归属 directOwnerId
        }
        else {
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
    }

    if (params.emailInfo.corporateDomain) {
      const domainAccounts = await txAccountRepo.find({
        where: {
          emailDomain: params.emailInfo.corporateDomain,
          status: CRM_ACCOUNT_STATUS.ACTIVE,
        },
      })
      if (domainAccounts.length > 0) {
        if (params.soloDirectOwnerId) {
          let hasOtherOwner = false
          for (const acc of domainAccounts) {
            if (await this.isOwnedByAnotherActiveHuman(acc.ownerId, params.soloDirectOwnerId, params.txUserRepo)) {
              hasOtherOwner = true
              break
            }
          }
          if (!hasOtherOwner) {
            const targetAccount = this.sortAccountsNewestFirst(domainAccounts)[0]
            const contact = await txContactRepo.save(
              txContactRepo.create({
                accountId: targetAccount.id,
                fullName: params.fullName,
                jobTitle: params.jobTitle,
                primaryEmail: params.emailInfo.email,
                phone: params.phone,
                locale: params.locale,
                ownerId: params.soloDirectOwnerId,
                isPrimary: false,
              }),
            )
            await this.appendMissingIdentities(txIdentityRepo, contact.id, params)
            return {
              accountId: targetAccount.id,
              contactId: contact.id,
              disputed: false,
              reviewType: null,
              candidateAccountIds: [],
              candidateContactIds: [],
            }
          }
        }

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
          ownerId: params.soloDirectOwnerId ?? null,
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
        ownerId: params.soloDirectOwnerId ?? null,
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
