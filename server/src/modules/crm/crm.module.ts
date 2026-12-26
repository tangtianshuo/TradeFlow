/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 客户与销售（crm）模块装配：注册实体、权限点、私有附件策略、通知二次校验、站点发布联检与可扩展端口
 */
import { Module, OnModuleInit, Optional } from '@nestjs/common'
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import {
  CrmAiTriagePortRegistry,
  CrmHandoverHookRegistry,
  CrmMailPortRegistry,
  CrmOrderLookupRegistry,
  CrmQuotePortRegistry,
} from './crm-ports.registry'
import {
  CRM_AFTER_SALES_EVIDENCE_PREFIX,
  CRM_ASSIGNMENT_STATUS,
  CRM_ATTACHMENT_SCAN_STATUS,
  CRM_INQUIRY_ATTACHMENTS_PREFIX,
  CRM_OPPORTUNITY_STAGE,
  CRM_VALIDITY_STATUS,
} from './crm.constants'
import { CmsModule } from '../cms/cms.module'
import { CrmAccountController } from './account/account.controller'
import { CrmAccountService } from './account/account.service'
import { CrmContextEnsureService } from './account/crm-context-ensure.service'
import { CrmFollowUpController } from './account/follow-up.controller'
import { CrmFollowUpService } from './account/follow-up.service'
import { CrmOpportunityController } from './account/opportunity.controller'
import { CrmOpportunityService } from './account/opportunity.service'
import { CrmAccountEntity } from './entities/crm-account.entity'
import { CrmActivityLogEntity } from './entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from './entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from './entities/crm-after-sales-task.entity'
import { CrmContactIdentityEntity } from './entities/crm-contact-identity.entity'
import { CrmContactSuppressionEntity } from './entities/crm-contact-suppression.entity'
import { CrmHandoverItemEntity } from './entities/crm-handover-item.entity'
import { NotificationTargetVerifierRegistry } from '../notification/notification-target-verifier.registry'
import { NOTIFICATION_BIZ_TYPES, NOTIFICATION_EVENT_TYPES } from '../notification/notification.constants'
import { NotificationModule } from '../notification/notification.module'
import { PimModule } from '../pim/pim.module'
import { PermissionService } from '../system/permission.service'
import { PermissionRegistry } from '../system/permissions'
import { CrmContactEntity } from './entities/crm-contact.entity'
import { CrmHandoverBatchEntity } from './entities/crm-handover-batch.entity'
import { CrmInquiryAttachmentEntity } from './entities/crm-inquiry-attachment.entity'
import { CrmInquiryItemEntity } from './entities/crm-inquiry-item.entity'
import { CrmInquiryEntity } from './entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from './entities/crm-match-review.entity'
import { CrmOpportunityEntity } from './entities/crm-opportunity.entity'
import { CrmRecommendationRuleEntity } from './entities/crm-recommendation-rule.entity'
import { CrmRecommendationTaskEntity } from './entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from './entities/crm-repurchase-attribution.entity'
import { CrmRoutingCursorEntity } from './entities/crm-routing-cursor.entity'
import { CrmRoutingRuleEntity } from './entities/crm-routing-rule.entity'
import { CrmSiteIntakePolicyEntity } from './entities/crm-site-intake-policy.entity'
import { CrmSlaPolicyEntity } from './entities/crm-sla-policy.entity'
import { CrmTodoEntity } from './entities/crm-todo.entity'
import { CrmWorkCalendarEntity } from './entities/crm-work-calendar.entity'
import { CrmInquiryController } from './inquiry/inquiry.controller'
import { CrmInquiryService } from './inquiry/inquiry.service'
import { CrmLegacyInquiryImportService } from './inquiry/legacy-inquiry-import.service'
import { CrmFirstResponseService } from './intake/first-response.service'
import { CrmIntakePublicController } from './intake/intake-public.controller'
import { CrmIntakeService } from './intake/intake.service'
import { CrmDeliveryAfterSalesHandler } from './lifecycle/delivery-after-sales.handler'
import { CrmLifecycleController } from './lifecycle/lifecycle.controller'
import { CrmLifecycleService } from './lifecycle/lifecycle.service'
import { CrmRecommendationDispatchHandler } from './lifecycle/recommendation-dispatch.handler'
import { CrmRecommendationScanDueHandler } from './lifecycle/recommendation-scan-due.handler'
import { CRM_MODULE_NAME, CRM_PERMISSION_CODES, CRM_PERMISSIONS } from './permissions'
import { CrmAttachmentScanHandler } from './routing/attachment-scan.handler'
import { CrmHandoverController } from './routing/handover.controller'
import { CrmHandoverService } from './routing/handover.service'
import { CrmIntakePolicyController } from './routing/intake-policy.controller'
import { CrmIntakePolicyService } from './routing/intake-policy.service'
import { CrmRoutingController } from './routing/routing.controller'
import { CrmRoutingService } from './routing/routing.service'
import { CrmSlaCheckHandler } from './routing/sla-check.handler'
import { SitePublishCheckerRegistry } from '../cms/publish/site-publish-checker.registry'
import type { SitePublishCheckItem } from '../cms/publish/site-publish-checker.registry'
import { UserEntity } from '../system/entities/user.entity'
import { SiteScopeService } from '../system/scope/site-scope.service'
import { StorageAccessPolicyRegistry } from '../system/storage/storage-access-policy.registry'

const CRM_ENTITIES = [
  CrmAccountEntity,
  CrmContactEntity,
  CrmContactIdentityEntity,
  CrmInquiryEntity,
  CrmInquiryItemEntity,
  CrmInquiryAttachmentEntity,
  CrmOpportunityEntity,
  CrmMatchReviewEntity,
  CrmRoutingRuleEntity,
  CrmRoutingCursorEntity,
  CrmSiteIntakePolicyEntity,
  CrmWorkCalendarEntity,
  CrmSlaPolicyEntity,
  CrmTodoEntity,
  CrmActivityLogEntity,
  CrmHandoverBatchEntity,
  CrmHandoverItemEntity,
  CrmAfterSalesTaskEntity,
  CrmAfterSalesIssueEntity,
  CrmRecommendationRuleEntity,
  CrmRecommendationTaskEntity,
  CrmContactSuppressionEntity,
  CrmRepurchaseAttributionEntity,
  UserEntity,
]

@Module({
  imports: [
    TypeOrmModule.forFeature(CRM_ENTITIES),
    PimModule,
    CmsModule,
    NotificationModule,
  ],
  controllers: [
    CrmIntakePublicController,
    CrmInquiryController,
    CrmAccountController,
    CrmFollowUpController,
    CrmOpportunityController,
    CrmIntakePolicyController,
    CrmRoutingController,
    CrmHandoverController,
    CrmLifecycleController,
  ],
  providers: [
    CrmHandoverHookRegistry,
    CrmMailPortRegistry,
    CrmOrderLookupRegistry,
    CrmAiTriagePortRegistry,
    CrmQuotePortRegistry,
    CrmIntakePolicyService,
    CrmRoutingService,
    CrmIntakeService,
    CrmFirstResponseService,
    CrmInquiryService,
    CrmLegacyInquiryImportService,
    CrmContextEnsureService,
    CrmAccountService,
    CrmFollowUpService,
    CrmOpportunityService,
    CrmHandoverService,
    CrmLifecycleService,
    CrmAttachmentScanHandler,
    CrmSlaCheckHandler,
    CrmDeliveryAfterSalesHandler,
    CrmRecommendationDispatchHandler,
    CrmRecommendationScanDueHandler,
  ],
  exports: [
    CrmIntakePolicyService,
    CrmRoutingService,
    TypeOrmModule,
    CrmIntakeService,
    CrmFirstResponseService,
    CrmInquiryService,
    CrmContextEnsureService,
    CrmLifecycleService,
    CrmHandoverHookRegistry,
    CrmMailPortRegistry,
    CrmOrderLookupRegistry,
    CrmAiTriagePortRegistry,
    CrmQuotePortRegistry,
    CrmAttachmentScanHandler,
    CrmSlaCheckHandler,
    CrmDeliveryAfterSalesHandler,
    CrmRecommendationDispatchHandler,
    CrmRecommendationScanDueHandler,
  ],
})
export class CrmModule implements OnModuleInit {
  constructor(
    @InjectRepository(CrmInquiryAttachmentEntity)
    private readonly attachmentRepo: Repository<CrmInquiryAttachmentEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(CrmRoutingRuleEntity)
    private readonly routingRuleRepo: Repository<CrmRoutingRuleEntity>,
    @InjectRepository(CrmAfterSalesIssueEntity)
    private readonly issueRepo: Repository<CrmAfterSalesIssueEntity>,
    @InjectRepository(CrmAfterSalesTaskEntity)
    private readonly afterSalesTaskRepo: Repository<CrmAfterSalesTaskEntity>,
    @Optional()
    private readonly permissionRegistry?: PermissionRegistry,
    @Optional()
    private readonly storageAccessPolicyRegistry?: StorageAccessPolicyRegistry,
    @Optional()
    private readonly permissionService?: PermissionService,
    @Optional()
    private readonly siteScopeService?: SiteScopeService,
    @Optional()
    private readonly notificationVerifierRegistry?: NotificationTargetVerifierRegistry,
    @Optional()
    private readonly sitePublishCheckerRegistry?: SitePublishCheckerRegistry,
  ) {}

  onModuleInit(): void {
    if (this.permissionRegistry) {
      this.permissionRegistry.registerModule({
        module: CRM_MODULE_NAME,
        points: CRM_PERMISSIONS,
      })
    }

    this.registerStoragePolicies()
    this.registerNotificationVerifiers()
    this.registerSitePublishCheckers()
  }

  private registerStoragePolicies(): void {
    if (!this.storageAccessPolicyRegistry || !this.permissionService || !this.siteScopeService)
      return

    const permissionService = this.permissionService
    const siteScopeService = this.siteScopeService

    this.storageAccessPolicyRegistry.register({
      prefix: CRM_INQUIRY_ATTACHMENTS_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(CRM_PERMISSION_CODES.INQUIRY_QUERY))
          return false

        const attachment = await this.attachmentRepo.findOne({ where: { storageKey: key } })
        if (attachment?.scanStatus !== CRM_ATTACHMENT_SCAN_STATUS.SAFE)
          return false

        const inquiry = await this.inquiryRepo.findOne({ where: { id: attachment.inquiryId } })
        if (!inquiry)
          return false

        try {
          if (
            inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
            || inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
          ) {
            await siteScopeService.assertSiteAccess(userId, inquiry.siteId)
          }
          else {
            await siteScopeService.assertRecordAccess(userId, {
              siteId: inquiry.siteId,
              ownerId: inquiry.ownerId,
              creatorId: inquiry.creator,
            })
          }
          return true
        }
        catch {
          return false
        }
      },
    })

    this.storageAccessPolicyRegistry.register({
      prefix: CRM_AFTER_SALES_EVIDENCE_PREFIX,
      verify: async ({ userId, key }) => {
        const codes = await permissionService.getUserPermissionCodes(userId)
        if (!codes.includes(CRM_PERMISSION_CODES.AFTER_SALES_QUERY))
          return false

        const issue = await this.issueRepo.findOne({ where: { evidenceStorageKey: key } })
        if (!issue) {
          const scope = await siteScopeService.getScopeContext(userId)
          return scope.hasValidScope
        }

        const task = await this.afterSalesTaskRepo.findOne({ where: { id: issue.taskId } })
        if (!task)
          return false

        try {
          await siteScopeService.assertRecordAccess(userId, {
            siteId: task.siteId,
            ownerId: task.ownerId,
            creatorId: task.creator,
          })
          return true
        }
        catch {
          return false
        }
      },
    })
  }

  private registerNotificationVerifiers(): void {
    if (!this.notificationVerifierRegistry)
      return

    this.notificationVerifierRegistry.register(
      NOTIFICATION_BIZ_TYPES.CRM_INQUIRY,
      async (ctx) => {
        const inquiry = await this.inquiryRepo.findOne({ where: { id: ctx.bizId } })
        if (!inquiry)
          return { shouldSend: false, reason: '询盘不存在或已删除' }
        if (inquiry.validityStatus === CRM_VALIDITY_STATUS.INVALID)
          return { shouldSend: false, reason: '询盘已判定为无效，跳过通知' }

        // 无主待分配或待裁决询盘：允许持有该站 crm:inquiry:assign 权限的主管/管理员接收兜底提醒
        if (
          !inquiry.ownerId
          && (
            inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.UNASSIGNED
            || inquiry.assignmentStatus === CRM_ASSIGNMENT_STATUS.DISPUTED
          )
        ) {
          if (this.permissionService) {
            const codes = await this.permissionService.getUserPermissionCodes(ctx.recipientUserId)
            if (!codes.includes(CRM_PERMISSION_CODES.INQUIRY_ASSIGN))
              return { shouldSend: false, reason: '接收人无询盘分单裁决权限' }
          }
          if (this.siteScopeService) {
            const canAccess = await this.siteScopeService.canAccessSite(ctx.recipientUserId, inquiry.siteId)
            if (!canAccess)
              return { shouldSend: false, reason: '接收人无该站点数据权限' }
          }
          return { shouldSend: true }
        }

        if (inquiry.ownerId !== ctx.recipientUserId)
          return { shouldSend: false, reason: '询盘负责人已变更或已改派' }

        if (ctx.eventType === NOTIFICATION_EVENT_TYPES.SLA_ACCEPT_WARN) {
          if (inquiry.assignmentStatus !== CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT)
            return { shouldSend: false, reason: '询盘已被认领，不再发送接单超时提醒' }
        }
        else if (
          ctx.eventType === NOTIFICATION_EVENT_TYPES.INQUIRY_ASSIGNED
          || ctx.eventType === NOTIFICATION_EVENT_TYPES.INQUIRY_REASSIGNED
        ) {
          if (
            inquiry.assignmentStatus !== CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT
            && inquiry.assignmentStatus !== CRM_ASSIGNMENT_STATUS.ACCEPTED
          ) {
            return { shouldSend: false, reason: '询盘状态不再需要指派提醒' }
          }
        }

        return { shouldSend: true }
      },
    )

    this.notificationVerifierRegistry.register(
      NOTIFICATION_BIZ_TYPES.CRM_OPPORTUNITY,
      async (ctx) => {
        const opp = await this.oppRepo.findOne({ where: { id: ctx.bizId } })
        if (!opp)
          return { shouldSend: false, reason: '商机不存在或已删除' }
        if (opp.ownerId !== ctx.recipientUserId)
          return { shouldSend: false, reason: '商机负责人已变更' }
        if (opp.stage >= CRM_OPPORTUNITY_STAGE.WON)
          return { shouldSend: false, reason: '商机已成交或丢单关闭' }
        if (
          ctx.eventType === NOTIFICATION_EVENT_TYPES.SLA_REPLY_OVERDUE
          && opp.firstResponseAt !== null
        ) {
          return { shouldSend: false, reason: '商机已完成首次人工回复' }
        }

        return { shouldSend: true }
      },
    )
  }

  private registerSitePublishCheckers(): void {
    if (!this.sitePublishCheckerRegistry)
      return

    this.sitePublishCheckerRegistry.register({
      name: 'crm.inquiry_form',
      check: async (context) => {
        const enabledPageIds = new Set(
          context.pages.filter(p => p.isEnabled).map(p => p.id),
        )
        const visibleInquiryBlocks = context.blocks.filter(
          block =>
            block.isVisible
            && block.blockType === 'INQUIRY_FORM'
            && (enabledPageIds.size === 0 || enabledPageIds.has(block.pageId)),
        )

        const items: SitePublishCheckItem[] = []
        if (visibleInquiryBlocks.length === 0) {
          items.push({
            key: 'crm.inquiry_form.block',
            label: '询盘表单区块',
            passed: false,
            blocking: true,
            message: '站点启用页面中至少需要配置 1 个可见的 INQUIRY_FORM 询盘表单区块',
          })
        }
        else {
          items.push({
            key: 'crm.inquiry_form.block',
            label: '询盘表单区块',
            passed: true,
            blocking: true,
            message: `已配置 ${visibleInquiryBlocks.length} 个可见 INQUIRY_FORM 表单区块`,
          })
        }

        const enabledRules = await this.routingRuleRepo.find({ where: { isEnabled: true } })
        const matchedRules = enabledRules.filter(
          rule => !rule.siteIds?.length || rule.siteIds.includes(context.site.id),
        )

        items.push({
          key: 'crm.inquiry_form.routing',
          label: '询盘分单规则',
          passed: matchedRules.length > 0,
          blocking: false,
          message: matchedRules.length > 0
            ? `已匹配 ${matchedRules.length} 条启用中的分单规则`
            : '尚未为该站配置启用中的分单规则，表单询盘将转入主管待裁决队列',
        })

        return items
      },
    })
  }
}
