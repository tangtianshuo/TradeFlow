/*
 * 作者: Void
 * 创建: 2026-12-24
 *
 * 描述: 历史询盘幂等导入服务：保留原受理编号与原始时间、支持已下架 SKU 快照标注、登记迁移映射，严禁触发发信与 SLA
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { CMS_LEGACY_ENTITY_TYPE } from '../../cms/cms.constants'
import { sha256Hex } from '../../cms/cms.utils'
import { CmsLegacyMigrationMapEntity } from '../../cms/entities/cms-legacy-migration-map.entity'
import { PimSkuEntity } from '../../pim/entities/pim-sku.entity'
import { PIM_SKU_STATUS } from '../../pim/pim.constants'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_ASSIGNMENT_STATUS,
  CRM_INQUIRY_SOURCE,
  CRM_VALIDITY_STATUS,
} from '../crm.constants'
import { CrmInquiryItemEntity } from '../entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from '../entities/crm-inquiry.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  ImportLegacyInquiryDto,
  ImportLegacyInquiryResultVo,
} from './dto/legacy-inquiry-import.dto'

@Injectable()
export class CrmLegacyInquiryImportService {
  constructor(
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepository: Repository<CrmInquiryEntity>,
    @InjectRepository(CmsLegacyMigrationMapEntity)
    private readonly migrationMapRepository: Repository<CmsLegacyMigrationMapEntity>,
    @InjectRepository(PimSkuEntity)
    private readonly skuRepository: Repository<PimSkuEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 幂等导入单条历史询盘（零发信、零回执、零 SLA 触发） */
  async importOne(
    dto: ImportLegacyInquiryDto,
    userId: string,
  ): Promise<ImportLegacyInquiryResultVo> {
    await this.siteScopeService.assertSiteAccess(userId, dto.siteId)

    const sourceHash = this.computeSourceHash(dto)
    const legacyInstance = dto.legacyInstance.trim()
    const legacyId = dto.legacyId.trim()
    const inquiryNo = dto.inquiryNo.trim()

    // 1. 优先按迁移映射表查幂等
    const existingMap = await this.migrationMapRepository.findOne({
      where: {
        legacyInstance,
        entityType: CMS_LEGACY_ENTITY_TYPE.INQUIRY,
        legacyId,
        siteId: dto.siteId,
      },
    })
    if (existingMap) {
      if (existingMap.sourceHash !== sourceHash) {
        throw businessError(CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT.message, {
          status: 409,
          code: CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT,
        })
      }
      return {
        action: 'skipped',
        inquiryId: existingMap.targetId,
        inquiryNo,
        legacySkuReviewCount: 0,
        mailEnqueued: false,
      }
    }

    // 2. 兜底按原受理编号查幂等
    const existingByNo = await this.inquiryRepository.findOne({ where: { inquiryNo } })
    if (existingByNo) {
      if (existingByNo.payloadHash !== sourceHash) {
        throw businessError(CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT.message, {
          status: 409,
          code: CrmErrorCode.INQUIRY_SUBMISSION_CONFLICT,
        })
      }
      return {
        action: 'skipped',
        inquiryId: existingByNo.id,
        inquiryNo: existingByNo.inquiryNo,
        legacySkuReviewCount: 0,
        mailEnqueued: false,
      }
    }

    // 3. 解析关联 SKU（缺失或已停用不阻断，保留快照并标待核对）
    const items = dto.items ?? []
    const skuCodes = [
      ...new Set(
        items
          .map(i => i.skuCode?.trim().toUpperCase())
          .filter((code): code is string => Boolean(code)),
      ),
    ]
    const skus = skuCodes.length > 0
      ? await this.skuRepository.find({ where: { skuCode: In(skuCodes) } })
      : []
    const skuByCode = new Map(skus.map(s => [s.skuCode.toUpperCase(), s]))

    let legacySkuReviewCount = 0

    // 4. 单事务写入询盘、产品快照行与迁移映射（严禁入队任何发信或通知 Outbox）
    const savedInquiry = await this.dataSource.transaction(async (manager) => {
      const inquiryRepo = manager.getRepository(CrmInquiryEntity)
      const itemRepo = manager.getRepository(CrmInquiryItemEntity)
      const mapRepo = manager.getRepository(CmsLegacyMigrationMapEntity)

      const inquiry = await inquiryRepo.save(
        inquiryRepo.create({
          inquiryNo,
          siteId: dto.siteId,
          sourceType: CRM_INQUIRY_SOURCE.FORM,
          submissionKey: `legacy:${legacyInstance}:${legacyId}`,
          payloadHash: sourceHash,
          accountId: null,
          contactId: null,
          opportunityId: null,
          ownerId: null,
          assignmentStatus:
            dto.processingStatus === 'processed'
              ? CRM_ASSIGNMENT_STATUS.ACCEPTED
              : CRM_ASSIGNMENT_STATUS.UNASSIGNED,
          validityStatus:
            dto.processingStatus === 'processed'
              ? CRM_VALIDITY_STATUS.VALID
              : CRM_VALIDITY_STATUS.PENDING,
          invalidReason: null,
          locale: dto.locale?.trim() ?? 'en',
          countryCode: dto.countryCode?.trim() ?? null,
          messageBody: dto.messageBody,
          sourceSnapshot: {
            importedLegacy: true,
            legacyInstance,
            legacyId,
            sourceUrl: dto.sourceUrl ?? null,
            consentAt: dto.consentAt ?? null,
            customizationType: dto.customizationType ?? null,
            estimatedQuantity: dto.estimatedQuantity ?? null,
            buyerName: dto.name.trim(),
            buyerEmail: dto.email.trim().toLowerCase(),
            buyerCompany: dto.company?.trim() ?? null,
            buyerPhone: dto.phone?.trim() ?? null,
          },
          sourceMailMessageId: null,
          acceptDeadlineAt: null,
          firstReplyDeadlineAt: null,
          acceptedAt: dto.processingStatus === 'processed' ? new Date(dto.receivedAt) : null,
          receivedAt: new Date(dto.receivedAt),
        }),
      )

      if (items.length > 0) {
        const itemEntities = items.map((item) => {
          const normalizedCode = item.skuCode?.trim().toUpperCase() ?? null
          const matchedSku = normalizedCode ? skuByCode.get(normalizedCode) : undefined
          const isActiveSku = matchedSku?.status === PIM_SKU_STATUS.ACTIVE
          if (normalizedCode && !isActiveSku)
            legacySkuReviewCount += 1

          return itemRepo.create({
            inquiryId: inquiry.id,
            productId: matchedSku?.productId ?? null,
            skuId: matchedSku?.id ?? null,
            skuVersionId: matchedSku?.currentVersionId ?? null,
            skuCodeSnapshot: normalizedCode,
            productNameSnapshot: item.productName?.trim() ?? null,
            specSnapshot: {
              parameters: item.parameters ?? [],
              url: item.url ?? null,
              skuStatus: isActiveSku ? 'active' : 'legacy_snapshot',
              needsReview: Boolean(normalizedCode && !isActiveSku),
            },
            quantity: item.quantity != null ? String(item.quantity) : null,
            unit: item.unit?.trim() ?? null,
            customRequirement: null,
          })
        })
        await itemRepo.save(itemEntities)
      }

      await mapRepo.save(
        mapRepo.create({
          legacyInstance,
          entityType: CMS_LEGACY_ENTITY_TYPE.INQUIRY,
          legacyId,
          siteId: dto.siteId,
          targetId: inquiry.id,
          sourceVersion: dto.receivedAt,
          sourceHash,
          importBatchId: dto.importBatchId ?? null,
        }),
      )

      return inquiry
    })

    return {
      action: 'created',
      inquiryId: savedInquiry.id,
      inquiryNo: savedInquiry.inquiryNo,
      legacySkuReviewCount,
      mailEnqueued: false,
    }
  }

  private computeSourceHash(dto: ImportLegacyInquiryDto): string {
    return sha256Hex(
      JSON.stringify({
        siteId: dto.siteId,
        legacyId: dto.legacyId.trim(),
        inquiryNo: dto.inquiryNo.trim(),
        email: dto.email.trim().toLowerCase(),
        messageBody: dto.messageBody,
        receivedAt: dto.receivedAt,
        customizationType: dto.customizationType ?? null,
        estimatedQuantity: dto.estimatedQuantity ?? null,
        items: dto.items ?? [],
      }),
    )
  }
}
