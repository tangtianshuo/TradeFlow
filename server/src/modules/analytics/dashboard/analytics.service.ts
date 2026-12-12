/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板聚合服务：站群邮箱健康、获客首复漏斗（双栏来源隔离）、履约资金毛利（权限受控）、
 * 售后复购三口径归因与受控下钻明细；指标只经各业务模块实体 Repository 聚合，不反向依赖其 Service
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { CMS_SITE_STATUS, CMS_TLS_STATUS } from '../../cms/cms.constants'
import { CmsSiteDomainEntity } from '../../cms/entities/cms-site-domain.entity'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import {
  CRM_AFTER_SALES_ISSUE_STATUS,
  CRM_AFTER_SALES_TASK_STATUS,
  CRM_MATCH_REVIEW_STATUS,
  CRM_MATCH_REVIEW_TYPE,
  CRM_OPPORTUNITY_STAGE,
  CRM_REPURCHASE_ATTRIBUTION_KIND,
  CRM_TODO_STATUS,
  CRM_TODO_TYPE,
  CRM_VALIDITY_STATUS,
} from '../../crm/crm.constants'
import { CrmAccountEntity } from '../../crm/entities/crm-account.entity'
import { CrmActivityLogEntity } from '../../crm/entities/crm-activity-log.entity'
import { CrmAfterSalesIssueEntity } from '../../crm/entities/crm-after-sales-issue.entity'
import { CrmAfterSalesTaskEntity } from '../../crm/entities/crm-after-sales-task.entity'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmMatchReviewEntity } from '../../crm/entities/crm-match-review.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmRecommendationTaskEntity } from '../../crm/entities/crm-recommendation-task.entity'
import { CrmRepurchaseAttributionEntity } from '../../crm/entities/crm-repurchase-attribution.entity'
import { CrmTodoEntity } from '../../crm/entities/crm-todo.entity'
import { GrowthGscPageMetricEntity } from '../../growth/entities/growth-gsc-page-metric.entity'
import { UserEntity } from '../../system/entities/user.entity'
import { PermissionService } from '../../system/permission.service'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import type { DataScopeContext } from '../../system/scope/site-scope.service'
import { DATA_SCOPE_SELF, DATA_SCOPE_TEAM } from '../../system/system.constants'
import {
  ANALYTICS_BUYER_SOURCE_LABELS,
  ANALYTICS_BASE_CURRENCY,
  ANALYTICS_CERT_EXPIRING_WINDOW_DAYS,
  ANALYTICS_CHANNEL_UNKNOWN,
  ANALYTICS_DEFAULT_TIMEZONE,
  ANALYTICS_DEFAULT_WINDOW_DAYS,
  ANALYTICS_GSC_PAGE_LIMIT,
  ANALYTICS_MAX_QUERY_RANGE_DAYS,
} from '../analytics.constants'
import {
  ANALYTICS_AFTER_SALES_ISSUE_STATUS_LABELS,
  ANALYTICS_DRILLDOWN_METRIC_KEYS,
  ANALYTICS_DRILLDOWN_ROUTE_NAMES,
  ANALYTICS_ORDER_COST_PERMISSION,
  ANALYTICS_OPPORTUNITY_STAGE_LABELS,
  ANALYTICS_QUOTED_STAGES,
  ANALYTICS_REPURCHASE_KIND_LABELS,
  ANALYTICS_TLS_STATUS_LABELS,
  ANALYTICS_VALIDITY_STATUS_LABELS,
} from '../analytics.metrics'
import { addDays, countRangeDays, enumerateDates, isValidTimezone, safeRatio, toNumber, toNumberOrNull, toText, toTimestampMs, zonedDayStart, zonedToday } from '../analytics.utils'
import type { AnalyticsWindow } from '../analytics.utils'
import { AnalyticsErrorCode } from '../error-codes'
import { ANALYTICS_PERMISSION_CODES } from '../permissions'
import { AnalyticsDrilldownDto, AnalyticsQueryDto } from './dto/analytics.dto'
import type {
  AnalyticsAfterSalesSummaryVo,
  AnalyticsBuyerSourceItemVo,
  AnalyticsDrilldownRowVo,
  AnalyticsFinanceVo,
  AnalyticsFirstResponseMetricsVo,
  AnalyticsFunnelVo,
  AnalyticsGscMetricItemVo,
  AnalyticsLifecycleVo,
  AnalyticsOpsHealthVo,
  AnalyticsRepurchaseSummaryVo,
} from './dto/analytics.dto'

/** 询盘可核实主来源渠道派生表达式（UTM 快照优先，回落来源类型，无来源落显式 unknown） */
const BUYER_CHANNEL_EXPR
  = `COALESCE(NULLIF(i.sourceSnapshot -> 'firstTouch' ->> 'utmSource', ''), `
    + `CASE i.sourceType WHEN 2 THEN 'mail' WHEN 3 THEN 'manual' WHEN 1 THEN 'site_form' ELSE '${ANALYTICS_CHANNEL_UNKNOWN}' END)`

/** 看板数据范围：null 表示该维度不受限；空数组表示授权为空（全部指标短路为空结果） */
interface AnalyticsScope {
  siteIds: string[] | null
  ownerIds: string[] | null
}

@Injectable()
export class AnalyticsDashboardService {
  private readonly logger = new Logger(AnalyticsDashboardService.name)

  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(CmsSiteDomainEntity)
    private readonly domainRepo: Repository<CmsSiteDomainEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmOpportunityEntity)
    private readonly oppRepo: Repository<CrmOpportunityEntity>,
    @InjectRepository(CrmAccountEntity)
    private readonly accountRepo: Repository<CrmAccountEntity>,
    @InjectRepository(CrmActivityLogEntity)
    private readonly activityLogRepo: Repository<CrmActivityLogEntity>,
    @InjectRepository(CrmMatchReviewEntity)
    private readonly reviewRepo: Repository<CrmMatchReviewEntity>,
    @InjectRepository(CrmAfterSalesTaskEntity)
    private readonly afterSalesTaskRepo: Repository<CrmAfterSalesTaskEntity>,
    @InjectRepository(CrmAfterSalesIssueEntity)
    private readonly afterSalesIssueRepo: Repository<CrmAfterSalesIssueEntity>,
    @InjectRepository(CrmRecommendationTaskEntity)
    private readonly recTaskRepo: Repository<CrmRecommendationTaskEntity>,
    @InjectRepository(CrmRepurchaseAttributionEntity)
    private readonly repurchaseRepo: Repository<CrmRepurchaseAttributionEntity>,
    @InjectRepository(CrmTodoEntity)
    private readonly todoRepo: Repository<CrmTodoEntity>,
    @InjectRepository(GrowthGscPageMetricEntity)
    private readonly gscRepo: Repository<GrowthGscPageMetricEntity>,
    private readonly siteScopeService: SiteScopeService,
    private readonly permissionService: PermissionService,
  ) {}

  /** 面板 1：站群与邮箱健康总览（实时聚合；日期参数仅做合法性校验，不影响实时口径） */
  async getOpsHealth(dto: AnalyticsQueryDto, userId: string): Promise<AnalyticsOpsHealthVo> {
    this.resolveWindow(dto)
    const scope = await this.resolveScope(userId, dto)
    if (this.isSiteScopeEmpty(scope))
      return this.buildEmptyOpsHealth()

    const [siteCounts, certDomains, pendingReviews] = await Promise.all([
      this.withSiteScope(
        this.siteRepo
          .createQueryBuilder('s')
          .select('COUNT(*) FILTER (WHERE s.status = :publishedStatus)', 'published')
          .addSelect('COUNT(*) FILTER (WHERE s.status = :draftStatus)', 'pending')
          .where('s.deletedAt IS NULL')
          .setParameters({
            publishedStatus: CMS_SITE_STATUS.ACTIVE,
            draftStatus: CMS_SITE_STATUS.DRAFT,
          }),
        's.id',
        scope,
      ).getRawOne<Record<string, unknown>>(),
      this.withSiteScope(
        this.domainRepo
          .createQueryBuilder('d')
          .leftJoin(CmsSiteEntity, 'site', 'site.id = d.siteId AND site.deletedAt IS NULL')
          .select('d.id', 'id')
          .addSelect('d.host', 'host')
          .addSelect('d.siteId', 'siteId')
          .addSelect('d.tlsStatus', 'tlsStatus')
          .addSelect('d.tlsExpiresAt', 'tlsExpiresAt')
          .addSelect('d.lastCheckedAt', 'lastCheckedAt')
          .where('d.deletedAt IS NULL')
          .andWhere(
            '(d.tlsStatus IN (:...badTlsStatuses) OR (d.tlsExpiresAt IS NOT NULL AND d.tlsExpiresAt <= :certDeadline))',
          )
          .setParameters({
            badTlsStatuses: [CMS_TLS_STATUS.EXPIRING, CMS_TLS_STATUS.ERROR],
            certDeadline: new Date(Date.now() + ANALYTICS_CERT_EXPIRING_WINDOW_DAYS * 24 * 60 * 60 * 1000),
          })
          .orderBy('d.tlsExpiresAt', 'ASC')
          .addOrderBy('d.id', 'ASC'),
        'd.siteId',
        scope,
      ).getRawMany<Record<string, unknown>>(),
      this.withSiteScope(
        this.reviewRepo
          .createQueryBuilder('r')
          .innerJoin(CrmInquiryEntity, 'i', 'i.id = r.inquiryId AND i.deletedAt IS NULL')
          .select('r.id', 'id')
          .addSelect('r.createTime', 'createTime')
          .where('r.deletedAt IS NULL')
          .andWhere('r.status = :pendingReview AND r.reviewType = :identityType')
          .setParameters({
            pendingReview: CRM_MATCH_REVIEW_STATUS.PENDING,
            identityType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
          })
          .orderBy('r.createTime', 'ASC')
          .addOrderBy('r.id', 'ASC'),
        'i.siteId',
        scope,
      ).getRawMany<Record<string, unknown>>(),
    ])

    const certScoped = certDomains
    const reviewScoped = pendingReviews

    // Mail 模块未接入：物理邮箱健康事实源缺位， unhealthyMailboxCount 恒为 0（不冒算）
    const earliestCert = certScoped[0]
    const earliestReview = reviewScoped[0]
    const earliestCertAt = earliestCert
      ? toTimestampMs(earliestCert.tlsExpiresAt) ?? toTimestampMs(earliestCert.lastCheckedAt)
      : null
    const earliestReviewAt = earliestReview ? toTimestampMs(earliestReview.createTime) : null

    let earliestUnresolvedIssueAt: number | null = null
    let earliestUnresolvedIssueSummary: string | null = null
    if (earliestCertAt !== null && (earliestReviewAt === null || earliestCertAt <= earliestReviewAt)) {
      earliestUnresolvedIssueAt = earliestCertAt
      earliestUnresolvedIssueSummary = `域名 ${toText(earliestCert?.host)} ${ANALYTICS_TLS_STATUS_LABELS[Number(earliestCert?.tlsStatus)] ?? 'TLS 证书状态异常'}`
    }
    else if (earliestReviewAt !== null) {
      earliestUnresolvedIssueAt = earliestReviewAt
      earliestUnresolvedIssueSummary = '存在待裁决的共享邮箱/身份歧义询盘'
    }

    return {
      publishedSiteCount: toNumber(siteCounts?.published),
      pendingSiteCount: toNumber(siteCounts?.pending),
      expiringOrAbnormalCertCount: certScoped.length,
      unhealthyMailboxCount: 0,
      ambiguousMailCount: reviewScoped.length,
      earliestUnresolvedIssueAt,
      earliestUnresolvedIssueSummary,
      computedAt: Date.now(),
    }
  }

  private buildEmptyOpsHealth(): AnalyticsOpsHealthVo {
    return {
      publishedSiteCount: 0,
      pendingSiteCount: 0,
      expiringOrAbnormalCertCount: 0,
      unhealthyMailboxCount: 0,
      ambiguousMailCount: 0,
      earliestUnresolvedIssueAt: null,
      earliestUnresolvedIssueSummary: null,
      computedAt: Date.now(),
    }
  }

  /** 面板 2：获客与首复漏斗（双栏来源隔离） */
  async getFunnel(dto: AnalyticsQueryDto, userId: string): Promise<AnalyticsFunnelVo> {
    const window = this.resolveWindow(dto)
    const scope = await this.resolveScope(userId, dto)
    const cutoffAt = new Date()
    if (this.isScopeEmpty(scope)) {
      return this.assembleFunnelVo(window, cutoffAt, null, null, [], [])
    }

    const funnelRow = await this.withSiteScope(
      this.inquiryRepo
        .createQueryBuilder('i')
        .leftJoin(CrmOpportunityEntity, 'opp', 'opp.id = i.opportunityId AND opp.deletedAt IS NULL')
        .select('COUNT(*)', 'total')
        .addSelect('COUNT(*) FILTER (WHERE i.validityStatus = :validStatus)', 'valid')
        .addSelect(
          'COUNT(DISTINCT i.opportunityId) FILTER (WHERE i.validityStatus = :validStatus '
          + 'AND opp.id IS NOT NULL AND opp.stage IN (:...quotedStages))',
          'quoted',
        )
        .addSelect(
          'COUNT(DISTINCT i.opportunityId) FILTER (WHERE i.validityStatus = :validStatus AND opp.stage = :wonStage)',
          'won',
        )
        .where('i.deletedAt IS NULL')
        .andWhere('i.receivedAt >= :windowStart AND i.receivedAt < :windowEnd')
        .setParameters({
          validStatus: CRM_VALIDITY_STATUS.VALID,
          quotedStages: ANALYTICS_QUOTED_STAGES,
          wonStage: CRM_OPPORTUNITY_STAGE.WON,
          windowStart: window.startAt,
          windowEnd: window.endAt,
        }),
      'i.siteId',
      scope,
    ).getRawOne<Record<string, unknown>>()

    const firstResponseRow = await this.withSiteScope(
      this.inquiryRepo
        .createQueryBuilder('i')
        .leftJoin(CrmOpportunityEntity, 'opp', 'opp.id = i.opportunityId AND opp.deletedAt IS NULL')
        .select('COUNT(opp.firstResponseDurationSec)', 'verified')
        .addSelect('PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY opp.firstResponseDurationSec)', 'medianSec')
        .addSelect('PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY opp.firstResponseDurationSec)', 'p95Sec')
        .addSelect(
          'COUNT(*) FILTER (WHERE opp.firstResponseAt IS NOT NULL AND i.firstReplyDeadlineAt IS NOT NULL '
          + 'AND opp.firstResponseAt > i.firstReplyDeadlineAt)',
          'overdue',
        )
        .addSelect('COUNT(*) FILTER (WHERE opp.firstResponseAt IS NULL)', 'unreplied')
        .where('i.deletedAt IS NULL')
        .andWhere('i.validityStatus = :validStatus')
        .andWhere('i.receivedAt >= :windowStart AND i.receivedAt < :windowEnd')
        .setParameters({
          validStatus: CRM_VALIDITY_STATUS.VALID,
          windowStart: window.startAt,
          windowEnd: window.endAt,
        }),
      'i.siteId',
      scope,
    ).getRawOne<Record<string, unknown>>()

    const buyerSourceRows = await this.withSiteScope(
      this.inquiryRepo
        .createQueryBuilder('i')
        .leftJoin(CrmOpportunityEntity, 'opp', 'opp.id = i.opportunityId AND opp.deletedAt IS NULL')
        .select(BUYER_CHANNEL_EXPR, 'channel')
        .addSelect('COUNT(*)', 'inquiryCount')
        .addSelect('COUNT(*) FILTER (WHERE i.validityStatus = :validStatus)', 'validCount')
        .addSelect(
          'COUNT(DISTINCT i.opportunityId) FILTER (WHERE i.validityStatus = :validStatus AND opp.stage = :wonStage)',
          'wonCount',
        )
        .where('i.deletedAt IS NULL')
        .andWhere('i.receivedAt >= :windowStart AND i.receivedAt < :windowEnd')
        .setParameters({
          validStatus: CRM_VALIDITY_STATUS.VALID,
          wonStage: CRM_OPPORTUNITY_STAGE.WON,
          windowStart: window.startAt,
          windowEnd: window.endAt,
        })
        .groupBy(BUYER_CHANNEL_EXPR)
        .orderBy('inquiryCount', 'DESC'),
      'i.siteId',
      scope,
    ).getRawMany<Record<string, unknown>>()

    const gscRows = await this.withSiteScope(
      this.gscRepo
        .createQueryBuilder('m')
        .leftJoin(CmsSiteEntity, 'site', 'site.id = m.siteId AND site.deletedAt IS NULL')
        .select('m.siteId', 'siteId')
        .addSelect('MAX(site.name)', 'siteName')
        .addSelect('m.pageUrl', 'pagePath')
        .addSelect('SUM(m.impressions)', 'impressions')
        .addSelect('SUM(m.clicks)', 'clicks')
        .addSelect(
          'CASE WHEN SUM(m.impressions) > 0 THEN ROUND(SUM(m.clicks)::numeric / SUM(m.impressions), 6) ELSE 0 END',
          'ctr',
        )
        .addSelect(
          'CASE WHEN SUM(m.impressions) > 0 THEN ROUND(SUM(m.avgPosition * m.impressions) / SUM(m.impressions), 2) ELSE 0 END',
          'avgPosition',
        )
        .where('m.deletedAt IS NULL')
        .andWhere('m.metricDate >= :startDate AND m.metricDate <= :endDate')
        .setParameters({
          startDate: window.startDate,
          endDate: window.endDate,
        })
        .groupBy('m.siteId')
        .addGroupBy('m.pageUrl')
        .orderBy('impressions', 'DESC')
        .limit(ANALYTICS_GSC_PAGE_LIMIT),
      'm.siteId',
      scope,
    ).getRawMany<Record<string, unknown>>()

    return this.assembleFunnelVo(window, cutoffAt, funnelRow, firstResponseRow, buyerSourceRows, gscRows)
  }

  private assembleFunnelVo(
    window: AnalyticsWindow,
    cutoffAt: Date,
    funnelRow: Record<string, unknown> | null | undefined,
    firstResponseRow: Record<string, unknown> | null | undefined,
    buyerSourceRows: Record<string, unknown>[],
    gscRows: Record<string, unknown>[],
  ): AnalyticsFunnelVo {
    const totalInquiries = toNumber(funnelRow?.total)
    const validInquiries = toNumber(funnelRow?.valid)
    const quotedOpportunities = toNumber(funnelRow?.quoted)
    const wonOrders = toNumber(funnelRow?.won)

    const firstResponse: AnalyticsFirstResponseMetricsVo = {
      medianSec: toNumberOrNull(firstResponseRow?.medianSec),
      p95Sec: toNumberOrNull(firstResponseRow?.p95Sec),
      overdueCount: toNumber(firstResponseRow?.overdue),
      unrepliedCount: toNumber(firstResponseRow?.unreplied),
      verifiedRepliedCount: toNumber(firstResponseRow?.verified),
    }

    const buyerSources: AnalyticsBuyerSourceItemVo[] = buyerSourceRows.map((row) => {
      const rawChannel = toText(row.channel)
      const channel = rawChannel === '' ? ANALYTICS_CHANNEL_UNKNOWN : rawChannel
      return {
        channel,
        label: ANALYTICS_BUYER_SOURCE_LABELS[channel] ?? channel,
        inquiryCount: toNumber(row.inquiryCount),
        validInquiryCount: toNumber(row.validCount),
        wonOrderCount: toNumber(row.wonCount),
        // order 模块接入前无成交本位币金额，保持 null 不冒算
        orderBaseAmount: null,
      }
    })

    const gscMetrics: AnalyticsGscMetricItemVo[] = gscRows.map(row => ({
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      pagePath: (row.pagePath as string | null) ?? null,
      impressions: toNumber(row.impressions),
      clicks: toNumber(row.clicks),
      ctr: toNumber(row.ctr),
      avgPosition: toNumberOrNull(row.avgPosition),
    }))

    return {
      timezone: window.timezone,
      startAt: window.startAt.getTime(),
      endAt: window.endAt.getTime(),
      cutoffAt: cutoffAt.getTime(),
      totalInquiries,
      validInquiries,
      validRate: safeRatio(validInquiries, totalInquiries),
      quotedOpportunities,
      quoteRate: safeRatio(quotedOpportunities, validInquiries),
      wonOrders,
      winRate: safeRatio(wonOrders, quotedOpportunities),
      firstResponse,
      buyerSources,
      gscMetrics,
    }
  }

  /** 面板 3：履约与资金毛利（成本毛利字段按权限剥离） */
  async getFinance(dto: AnalyticsQueryDto, userId: string): Promise<AnalyticsFinanceVo> {
    const window = this.resolveWindow(dto)
    const scope = await this.resolveScope(userId, dto)

    const wonRow = this.isScopeEmpty(scope)
      ? null
      : await this.withOwnerScope(
          this.withSiteScope(
            this.activityLogRepo
              .createQueryBuilder('log')
              .innerJoin(CrmOpportunityEntity, 'opp', 'opp.id = log.opportunityId AND opp.deletedAt IS NULL')
              .select('COUNT(DISTINCT log.opportunityId)', 'orderCount')
              .where('log.deletedAt IS NULL')
              .andWhere('log.activityType = :stageChangedType')
              .andWhere('log.metadata ->> \'nextStage\' = :wonStageKey')
              .andWhere('log.occurredAt >= :windowStart AND log.occurredAt < :windowEnd')
              .setParameters({
                stageChangedType: 'OPPORTUNITY_STAGE_CHANGED',
                wonStageKey: String(CRM_OPPORTUNITY_STAGE.WON),
                windowStart: window.startAt,
                windowEnd: window.endAt,
              }),
            'opp.originSiteId',
            scope,
          ),
          'opp.ownerId',
          scope,
        ).getRawOne<Record<string, unknown>>()

    const hasProfitAccess = await this.hasProfitAccess(userId)

    // order 模块接入前：金额类指标以 0 呈现（无 FX 换算事实源，严禁以商机估算额冒算本位币金额）；
    // 成交订单数以「商机推进至成交」活动日志为可核实事实源
    const orderCount = toNumber(wonRow?.orderCount)
    const totalOrderBaseAmount = 0
    const totalCostBaseAmount = 0

    const finance: AnalyticsFinanceVo = {
      baseCurrency: ANALYTICS_BASE_CURRENCY,
      orderCount,
      totalOrderBaseAmount,
      standardSkuBaseAmount: 0,
      customOemBaseAmount: 0,
      deliveredBaseAmount: 0,
      netReceivedBaseAmount: 0,
      receivableDueBaseAmount: 0,
      receivableOverdueBaseAmount: 0,
      refundBaseAmount: 0,
    }

    if (!hasProfitAccess) {
      finance.estimatedProfitBaseAmount = null
      finance.estimatedMarginRate = null
      finance.confirmedCostBaseAmount = null
      finance.estimatedCostBaseAmount = null
      finance.totalCostBaseAmount = null
      finance.costCompleteOrderCount = null
      finance.costCompletenessRate = null
      finance.confirmedCostRatio = null
      return finance
    }

    finance.estimatedProfitBaseAmount = totalOrderBaseAmount - totalCostBaseAmount
    finance.estimatedMarginRate = safeRatio(totalOrderBaseAmount - totalCostBaseAmount, totalOrderBaseAmount)
    finance.confirmedCostBaseAmount = 0
    finance.estimatedCostBaseAmount = 0
    finance.totalCostBaseAmount = totalCostBaseAmount
    finance.costCompleteOrderCount = 0
    finance.costCompletenessRate = safeRatio(0, orderCount)
    finance.confirmedCostRatio = safeRatio(0, orderCount)
    return finance
  }

  /** 面板 4：售后关闭率与复购三口径归因对比 */
  async getLifecycle(dto: AnalyticsQueryDto, userId: string): Promise<AnalyticsLifecycleVo> {
    const window = this.resolveWindow(dto)
    const scope = await this.resolveScope(userId, dto)
    if (this.isScopeEmpty(scope)) {
      return {
        afterSales: this.buildEmptyAfterSales(),
        repurchase: this.buildEmptyRepurchase(),
      }
    }

    const now = new Date()

    const [taskRow, issueRow, todoRow, recRow, attributionRows] = await Promise.all([
      this.withOwnerScope(
        this.withSiteScope(
          this.afterSalesTaskRepo
            .createQueryBuilder('task')
            .select('COUNT(*) FILTER (WHERE task.createTime >= :windowStart AND task.createTime < :windowEnd)', 'createdInWindow')
            .addSelect(
              'COUNT(*) FILTER (WHERE task.createTime >= :windowStart AND task.createTime < :windowEnd '
              + 'AND task.status = :closedStatus)',
              'closedInWindow',
            )
            .addSelect('COUNT(*) FILTER (WHERE task.status = :pendingTaskStatus)', 'pendingNow')
            .where('task.deletedAt IS NULL')
            .setParameters({
              closedStatus: CRM_AFTER_SALES_TASK_STATUS.CLOSED,
              pendingTaskStatus: CRM_AFTER_SALES_TASK_STATUS.PENDING,
              windowStart: window.startAt,
              windowEnd: window.endAt,
            }),
          'task.siteId',
          scope,
        ),
        'task.ownerId',
        scope,
      ).getRawOne<Record<string, unknown>>(),
      this.withOwnerScope(
        this.withSiteScope(
          this.afterSalesIssueRepo
            .createQueryBuilder('issue')
            .innerJoin(CrmAfterSalesTaskEntity, 'task', 'task.id = issue.taskId AND task.deletedAt IS NULL')
            .select('COUNT(*) FILTER (WHERE issue.status IN (:...openIssueStatuses))', 'openNow')
            .addSelect(
              'COUNT(*) FILTER (WHERE issue.resolvedAt >= :windowStart AND issue.resolvedAt < :windowEnd)',
              'resolvedInWindow',
            )
            .addSelect(
              'AVG(EXTRACT(EPOCH FROM (issue.resolvedAt - issue.createTime)) / 3600) '
              + 'FILTER (WHERE issue.resolvedAt >= :windowStart AND issue.resolvedAt < :windowEnd)',
              'avgResolveHours',
            )
            .where('issue.deletedAt IS NULL')
            .setParameters({
              openIssueStatuses: [CRM_AFTER_SALES_ISSUE_STATUS.OPEN, CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS],
              windowStart: window.startAt,
              windowEnd: window.endAt,
            }),
          'task.siteId',
          scope,
        ),
        'task.ownerId',
        scope,
      ).getRawOne<Record<string, unknown>>(),
      this.withOwnerScope(
        this.withSiteScope(
          this.todoRepo
            .createQueryBuilder('todo')
            .select('COUNT(*)', 'dueCount')
            .where('todo.deletedAt IS NULL')
            .andWhere('todo.todoType = :repurchaseType AND todo.status = :pendingTodoStatus')
            .andWhere('todo.dueAt IS NOT NULL AND todo.dueAt <= :now')
            .setParameters({
              repurchaseType: CRM_TODO_TYPE.REPURCHASE,
              pendingTodoStatus: CRM_TODO_STATUS.PENDING,
              now,
            }),
          'todo.siteId',
          scope,
        ),
        'todo.assigneeId',
        scope,
      ).getRawOne<Record<string, unknown>>(),
      this.withOwnerScope(
        this.withSiteScope(
          this.recTaskRepo
            .createQueryBuilder('rec')
            .select('COUNT(*) FILTER (WHERE rec.sentAt >= :windowStart AND rec.sentAt < :windowEnd)', 'touch')
            .addSelect('COUNT(*) FILTER (WHERE rec.repliedAt >= :windowStart AND rec.repliedAt < :windowEnd)', 'reply')
            .where('rec.deletedAt IS NULL')
            .setParameters({
              windowStart: window.startAt,
              windowEnd: window.endAt,
            }),
          'rec.siteId',
          scope,
        ),
        'rec.ownerId',
        scope,
      ).getRawOne<Record<string, unknown>>(),
      this.withOwnerScope(
        this.withSiteScope(
          this.repurchaseRepo
            .createQueryBuilder('attr')
            .innerJoin(CrmOpportunityEntity, 'opp', 'opp.id = attr.repurchaseOpportunityId AND opp.deletedAt IS NULL')
            .select('attr.attributionKind', 'kind')
            .addSelect('COUNT(*)', 'cnt')
            .where('attr.deletedAt IS NULL')
            .andWhere('attr.attributedAt >= :windowStart AND attr.attributedAt < :windowEnd')
            .setParameters({
              windowStart: window.startAt,
              windowEnd: window.endAt,
            })
            .groupBy('attr.attributionKind'),
          'attr.activeSiteId',
          scope,
        ),
        'opp.ownerId',
        scope,
      ).getRawMany<Record<string, unknown>>(),
    ])

    const kindCount = (kind: number): number =>
      toNumber(attributionRows.find(row => Number(row.kind) === kind)?.cnt)

    const manualTouchCount = toNumber(recRow?.touch)
    const buyerReplyCount = toNumber(recRow?.reply)

    const afterSales: AnalyticsAfterSalesSummaryVo = {
      pendingCallbackCount: toNumber(taskRow?.pendingNow),
      openIssueCount: toNumber(issueRow?.openNow),
      avgResolveHours: toNumberOrNull(issueRow?.avgResolveHours),
      closeRate: safeRatio(toNumber(taskRow?.closedInWindow), toNumber(taskRow?.createdInWindow)),
    }

    const repurchase: AnalyticsRepurchaseSummaryVo = {
      dueTaskCount: toNumber(todoRow?.dueCount),
      manualTouchCount,
      buyerReplyCount,
      buyerReplyRate: safeRatio(buyerReplyCount, manualTouchCount),
      directRepurchaseCount: kindCount(CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_RECOMMENDATION),
      directRepurchaseBaseAmount: null,
      historicalAssistedNaturalCount: kindCount(CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY),
      historicalAssistedNaturalBaseAmount: null,
      pureOrganicRepurchaseCount: kindCount(CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_ORGANIC),
      pureOrganicRepurchaseBaseAmount: null,
    }

    return { afterSales, repurchase }
  }

  private buildEmptyAfterSales(): AnalyticsAfterSalesSummaryVo {
    return { pendingCallbackCount: 0, openIssueCount: 0, avgResolveHours: null, closeRate: 0 }
  }

  private buildEmptyRepurchase(): AnalyticsRepurchaseSummaryVo {
    return {
      dueTaskCount: 0,
      manualTouchCount: 0,
      buyerReplyCount: 0,
      buyerReplyRate: 0,
      directRepurchaseCount: 0,
      directRepurchaseBaseAmount: null,
      historicalAssistedNaturalCount: 0,
      historicalAssistedNaturalBaseAmount: null,
      pureOrganicRepurchaseCount: 0,
      pureOrganicRepurchaseBaseAmount: null,
    }
  }

  /** 受控下钻分页明细：按指标标识路由到源记录查询，严格注入站点与负责人范围 */
  async getDrilldown(dto: AnalyticsDrilldownDto, userId: string): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const metricKey = dto.metricKey.trim()
    if (!(ANALYTICS_DRILLDOWN_METRIC_KEYS).includes(metricKey)) {
      throw businessError(AnalyticsErrorCode.ANALYTICS_DRILLDOWN_METRIC_UNKNOWN.message, {
        code: AnalyticsErrorCode.ANALYTICS_DRILLDOWN_METRIC_UNKNOWN,
      })
    }

    const window = this.resolveWindow(dto)
    const scope = await this.resolveScope(userId, dto)
    if (this.isScopeEmpty(scope))
      return { list: [], total: 0 }

    const trimmedChannel = dto.sourceChannel?.trim()
    const channelFilter = trimmedChannel !== undefined && trimmedChannel !== '' ? trimmedChannel : null
    const skip = (dto.pageNo - 1) * dto.pageSize

    switch (metricKey) {
      // ===== 站群与邮箱健康下钻 =====
      case 'OPS_SITE_CERT_ABNORMAL':
        return this.drillCertDomains(scope, skip, dto.pageSize)
      case 'OPS_MAILBOX_UNHEALTHY':
        // Mail 模块未接入：无物理邮箱健康事实源，返回空页
        return { list: [], total: 0 }
      case 'OPS_MAIL_AMBIGUOUS':
        return this.drillAmbiguousReviews(scope, skip, dto.pageSize)
      // ===== 获客漏斗下钻 =====
      case 'FUNNEL_INQUIRY_TOTAL':
        return this.drillInquiries(scope, window, skip, dto.pageSize, { validity: null, requireUnreplied: false, channel: channelFilter })
      case 'FUNNEL_INQUIRY_VALID':
        return this.drillInquiries(scope, window, skip, dto.pageSize, { validity: CRM_VALIDITY_STATUS.VALID, requireUnreplied: false, channel: channelFilter })
      case 'FUNNEL_UNREPLIED':
        return this.drillInquiries(scope, window, skip, dto.pageSize, { validity: CRM_VALIDITY_STATUS.VALID, requireUnreplied: true, channel: channelFilter })
      case 'FUNNEL_QUOTED_OPP':
        return this.drillOpportunities(scope, window, skip, dto.pageSize, { quotedOnly: true, wonOnly: false, viaWonLog: false, userId })
      case 'FUNNEL_WON_ORDER':
        return this.drillOpportunities(scope, window, skip, dto.pageSize, { quotedOnly: false, wonOnly: true, viaWonLog: false, userId })
      // ===== 履约与资金下钻 =====
      case 'FINANCE_ORDER':
        return this.drillOpportunities(scope, window, skip, dto.pageSize, { quotedOnly: false, wonOnly: false, viaWonLog: true, userId })
      case 'FINANCE_RECEIVABLE_OVERDUE':
      case 'FINANCE_REFUND':
        // order 模块未接入：无应收/退款事实源，返回空页
        return { list: [], total: 0 }
      // ===== 售后与复购下钻 =====
      case 'LIFECYCLE_AFTER_SALES_OPEN':
        return this.drillOpenAfterSalesIssues(scope, skip, dto.pageSize)
      case 'LIFECYCLE_REPURCHASE_DIRECT':
        return this.drillRepurchaseAttributions(scope, window, skip, dto.pageSize, CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_RECOMMENDATION)
      case 'LIFECYCLE_REPURCHASE_ASSISTED_ORGANIC':
        return this.drillRepurchaseAttributions(scope, window, skip, dto.pageSize, CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY)
      case 'LIFECYCLE_REPURCHASE_PURE_ORGANIC':
        return this.drillRepurchaseAttributions(scope, window, skip, dto.pageSize, CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_ORGANIC)
      default:
        throw businessError(AnalyticsErrorCode.ANALYTICS_DRILLDOWN_METRIC_UNKNOWN.message, {
          code: AnalyticsErrorCode.ANALYTICS_DRILLDOWN_METRIC_UNKNOWN,
        })
    }
  }

  /** TLS 证书异常/临期域名下钻 */
  private async drillCertDomains(
    scope: AnalyticsScope,
    skip: number,
    pageSize: number,
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const qb = this.domainRepo
      .createQueryBuilder('d')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = d.siteId AND site.deletedAt IS NULL')
      .select('d.id', 'recordId')
      .addSelect('d.host', 'recordNo')
      .addSelect('d.siteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('d.tlsStatus', 'tlsStatus')
      .addSelect('d.tlsExpiresAt', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('d.deletedAt IS NULL')
      .andWhere(
        '(d.tlsStatus IN (:...badTlsStatuses) OR (d.tlsExpiresAt IS NOT NULL AND d.tlsExpiresAt <= :certDeadline))',
      )
      .setParameters({
        badTlsStatuses: [CMS_TLS_STATUS.EXPIRING, CMS_TLS_STATUS.ERROR],
        certDeadline: new Date(Date.now() + ANALYTICS_CERT_EXPIRING_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })
      .orderBy('d.tlsExpiresAt', 'ASC')
      .addOrderBy('d.id', 'ASC')
      .offset(skip)
      .limit(pageSize)

    const rows = await this.withSiteScope(qb, 'd.siteId', scope).getRawMany<Record<string, unknown>>()
    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'SITE_DOMAIN',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      statusLabel: ANALYTICS_TLS_STATUS_LABELS[Number(row.tlsStatus)] ?? '证书状态异常',
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: `域名 ${toText(row.recordNo)} TLS 证书状态异常`,
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.SITE_DOMAIN,
      routeQuery: { id: toText(row.siteId) },
    }))
  }

  /** 待归站身份歧义裁决下钻 */
  private async drillAmbiguousReviews(
    scope: AnalyticsScope,
    skip: number,
    pageSize: number,
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const qb = this.reviewRepo
      .createQueryBuilder('r')
      .innerJoin(CrmInquiryEntity, 'i', 'i.id = r.inquiryId AND i.deletedAt IS NULL')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = i.siteId AND site.deletedAt IS NULL')
      .leftJoin(CrmAccountEntity, 'acc', 'acc.id = i.accountId AND acc.deletedAt IS NULL')
      .leftJoin(UserEntity, 'owner', 'owner.id = i.ownerId')
      .select('r.id', 'recordId')
      .addSelect('i.inquiryNo', 'recordNo')
      .addSelect('i.siteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('acc.companyName', 'accountName')
      .addSelect('owner.username', 'ownerName')
      .addSelect('i.receivedAt', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('r.deletedAt IS NULL')
      .andWhere('r.status = :pendingReview AND r.reviewType = :identityType')
      .setParameters({
        pendingReview: CRM_MATCH_REVIEW_STATUS.PENDING,
        identityType: CRM_MATCH_REVIEW_TYPE.IDENTITY_AMBIGUITY,
      })
      .orderBy('i.receivedAt', 'ASC')
      .addOrderBy('r.id', 'ASC')
      .offset(skip)
      .limit(pageSize)

    const scopedQb = this.withSiteScope(qb, 'i.siteId', scope)
    this.withOwnerScope(scopedQb, 'i.ownerId', scope)
    const rows = await scopedQb.getRawMany<Record<string, unknown>>()

    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'MATCH_REVIEW',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      accountName: (row.accountName as string | null) ?? null,
      ownerName: (row.ownerName as string | null) ?? null,
      statusLabel: '待裁决身份歧义',
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: '共享邮箱/身份歧义待人工归并裁决',
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.MATCH_REVIEW,
      routeQuery: { id: toText(row.recordId) },
    }))
  }

  /** 询盘明细下钻（受理总数/有效/未首复共用，按开关收紧） */
  private async drillInquiries(
    scope: AnalyticsScope,
    window: AnalyticsWindow,
    skip: number,
    pageSize: number,
    options: {
      validity: number | null
      requireUnreplied: boolean
      channel: string | null
    },
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const qb = this.inquiryRepo
      .createQueryBuilder('i')
      .leftJoin(CrmOpportunityEntity, 'opp', 'opp.id = i.opportunityId AND opp.deletedAt IS NULL')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = i.siteId AND site.deletedAt IS NULL')
      .leftJoin(CrmAccountEntity, 'acc', 'acc.id = i.accountId AND acc.deletedAt IS NULL')
      .leftJoin(UserEntity, 'owner', 'owner.id = i.ownerId')
      .select('i.id', 'recordId')
      .addSelect('i.inquiryNo', 'recordNo')
      .addSelect('i.siteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('acc.companyName', 'accountName')
      .addSelect('owner.username', 'ownerName')
      .addSelect('i.validityStatus', 'validityStatus')
      .addSelect('i.countryCode', 'countryCode')
      .addSelect('i.receivedAt', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('i.deletedAt IS NULL')
      .andWhere('i.receivedAt >= :windowStart AND i.receivedAt < :windowEnd')
      .setParameters({
        windowStart: window.startAt,
        windowEnd: window.endAt,
      })

    if (options.validity !== null)
      qb.andWhere('i.validityStatus = :validityStatus').setParameters({ validityStatus: options.validity })

    // 未首复：无关联商机，或关联商机尚无可核实首复时刻（与漏斗聚合口径一致）
    if (options.requireUnreplied)
      qb.andWhere('(opp.id IS NULL OR opp.firstResponseAt IS NULL)')

    if (options.channel)
      qb.andWhere(`${BUYER_CHANNEL_EXPR} = :channelFilter`).setParameters({ channelFilter: options.channel })

    const scopedQb = this.withSiteScope(qb, 'i.siteId', scope)
    this.withOwnerScope(scopedQb, 'i.ownerId', scope)
    const rows = await scopedQb
      .orderBy('i.receivedAt', 'DESC')
      .addOrderBy('i.id', 'DESC')
      .offset(skip)
      .limit(pageSize)
      .getRawMany<Record<string, unknown>>()

    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'INQUIRY',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      accountName: (row.accountName as string | null) ?? null,
      ownerName: (row.ownerName as string | null) ?? null,
      statusLabel: ANALYTICS_VALIDITY_STATUS_LABELS[Number(row.validityStatus)] ?? '状态未知',
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: row.countryCode ? `买家地区：${toText(row.countryCode)}` : null,
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.INQUIRY,
      routeQuery: { id: toText(row.recordId) },
    }))
  }

  /** 商机明细下钻（报价/成交/财务成交明细共用） */
  private async drillOpportunities(
    scope: AnalyticsScope,
    window: AnalyticsWindow,
    skip: number,
    pageSize: number,
    options: {
      quotedOnly: boolean
      wonOnly: boolean
      viaWonLog: boolean
      userId: string
    },
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const includeAmount = await this.hasProfitAccess(options.userId)

    if (options.viaWonLog) {
      // 财务口径：以商机阶段变更活动日志（推进至成交）为成交时刻事实源
      const qb = this.activityLogRepo
        .createQueryBuilder('log')
        .innerJoin(CrmOpportunityEntity, 'opp', 'opp.id = log.opportunityId AND opp.deletedAt IS NULL')
        .leftJoin(CmsSiteEntity, 'site', 'site.id = opp.originSiteId AND site.deletedAt IS NULL')
        .leftJoin(CrmAccountEntity, 'acc', 'acc.id = opp.accountId AND acc.deletedAt IS NULL')
        .leftJoin(UserEntity, 'owner', 'owner.id = opp.ownerId')
        .select('opp.id', 'recordId')
        .addSelect('opp.oppNo', 'recordNo')
        .addSelect('opp.originSiteId', 'siteId')
        .addSelect('site.name', 'siteName')
        .addSelect('acc.companyName', 'accountName')
        .addSelect('owner.username', 'ownerName')
        .addSelect('opp.title', 'extraSummary')
        .addSelect('opp.stage', 'stage')
        .addSelect('opp.currency', 'currency')
        .addSelect('opp.estimatedAmount', 'baseAmount')
        .addSelect('log.occurredAt', 'occurredAt')
        .addSelect('COUNT(*) OVER()', 'totalCount')
        .where('log.deletedAt IS NULL')
        .andWhere('log.activityType = :stageChangedType')
        .andWhere('log.metadata ->> \'nextStage\' = :wonStageKey')
        .andWhere('log.occurredAt >= :windowStart AND log.occurredAt < :windowEnd')
        .setParameters({
          stageChangedType: 'OPPORTUNITY_STAGE_CHANGED',
          wonStageKey: String(CRM_OPPORTUNITY_STAGE.WON),
          windowStart: window.startAt,
          windowEnd: window.endAt,
        })
        .orderBy('log.occurredAt', 'DESC')
        .addOrderBy('opp.id', 'DESC')
        .offset(skip)
        .limit(pageSize)

      const scopedQb = this.withSiteScope(qb, 'opp.originSiteId', scope)
      this.withOwnerScope(scopedQb, 'opp.ownerId', scope)
      const rows = await scopedQb.getRawMany<Record<string, unknown>>()
      return this.wrapOpportunityPage(rows, includeAmount)
    }

    const qb = this.oppRepo
      .createQueryBuilder('opp')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = opp.originSiteId AND site.deletedAt IS NULL')
      .leftJoin(CrmAccountEntity, 'acc', 'acc.id = opp.accountId AND acc.deletedAt IS NULL')
      .leftJoin(UserEntity, 'owner', 'owner.id = opp.ownerId')
      .select('opp.id', 'recordId')
      .addSelect('opp.oppNo', 'recordNo')
      .addSelect('opp.originSiteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('acc.companyName', 'accountName')
      .addSelect('owner.username', 'ownerName')
      .addSelect('opp.title', 'extraSummary')
      .addSelect('opp.stage', 'stage')
      .addSelect('opp.currency', 'currency')
      .addSelect('opp.estimatedAmount', 'baseAmount')
      .addSelect('opp.createTime', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('opp.deletedAt IS NULL')
      .andWhere('opp.createTime >= :windowStart AND opp.createTime < :windowEnd')
      .setParameters({
        windowStart: window.startAt,
        windowEnd: window.endAt,
      })

    if (options.wonOnly) {
      qb.andWhere('opp.stage = :wonStage').setParameters({ wonStage: CRM_OPPORTUNITY_STAGE.WON })
    }
    else if (options.quotedOnly) {
      qb.andWhere('opp.stage IN (:...quotedStages)').setParameters({ quotedStages: ANALYTICS_QUOTED_STAGES })
    }

    const scopedQb = this.withSiteScope(qb, 'opp.originSiteId', scope)
    this.withOwnerScope(scopedQb, 'opp.ownerId', scope)
    const rows = await scopedQb
      .orderBy('opp.createTime', 'DESC')
      .addOrderBy('opp.id', 'DESC')
      .offset(skip)
      .limit(pageSize)
      .getRawMany<Record<string, unknown>>()

    return this.wrapOpportunityPage(rows, includeAmount)
  }

  private wrapOpportunityPage(
    rows: Record<string, unknown>[],
    includeAmount: boolean,
  ): PageResult<AnalyticsDrilldownRowVo> {
    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'OPPORTUNITY',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      accountName: (row.accountName as string | null) ?? null,
      ownerName: (row.ownerName as string | null) ?? null,
      statusLabel: ANALYTICS_OPPORTUNITY_STAGE_LABELS[Number(row.stage)] ?? '商机',
      currency: (row.currency as string | null) ?? null,
      // 商机估算额为其原生币种金额；无成本权限时金额字段剥离
      baseAmount: includeAmount ? toNumberOrNull(row.baseAmount) : null,
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: (row.extraSummary as string | null) ?? null,
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.OPPORTUNITY,
      routeQuery: { id: toText(row.recordId) },
    }))
  }

  /** 未关闭售后问题工单下钻 */
  private async drillOpenAfterSalesIssues(
    scope: AnalyticsScope,
    skip: number,
    pageSize: number,
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const qb = this.afterSalesIssueRepo
      .createQueryBuilder('issue')
      .innerJoin(CrmAfterSalesTaskEntity, 'task', 'task.id = issue.taskId AND task.deletedAt IS NULL')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = task.siteId AND site.deletedAt IS NULL')
      .leftJoin(CrmAccountEntity, 'acc', 'acc.id = issue.accountId AND acc.deletedAt IS NULL')
      .leftJoin(UserEntity, 'assignee', 'assignee.id = issue.assigneeId')
      .select('issue.id', 'recordId')
      .addSelect('task.sourceOrderId', 'recordNo')
      .addSelect('task.siteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('acc.companyName', 'accountName')
      .addSelect('assignee.username', 'ownerName')
      .addSelect('issue.status', 'issueStatus')
      .addSelect('issue.description', 'extraSummary')
      .addSelect('issue.createTime', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('issue.deletedAt IS NULL')
      .andWhere('issue.status IN (:...openIssueStatuses)')
      .setParameters({
        openIssueStatuses: [CRM_AFTER_SALES_ISSUE_STATUS.OPEN, CRM_AFTER_SALES_ISSUE_STATUS.IN_PROGRESS],
      })
      .orderBy('issue.createTime', 'DESC')
      .addOrderBy('issue.id', 'DESC')
      .offset(skip)
      .limit(pageSize)

    const scopedQb = this.withSiteScope(qb, 'task.siteId', scope)
    this.withOwnerScope(scopedQb, 'task.ownerId', scope)
    const rows = await scopedQb.getRawMany<Record<string, unknown>>()

    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'AFTER_SALES_ISSUE',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      accountName: (row.accountName as string | null) ?? null,
      ownerName: (row.ownerName as string | null) ?? null,
      statusLabel: ANALYTICS_AFTER_SALES_ISSUE_STATUS_LABELS[Number(row.issueStatus)] ?? '处理中',
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: (row.extraSummary as string | null) ?? null,
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.AFTER_SALES,
      routeQuery: { id: toText(row.recordId) },
    }))
  }

  /** 复购归因明细下钻（三口径各自路由） */
  private async drillRepurchaseAttributions(
    scope: AnalyticsScope,
    window: AnalyticsWindow,
    skip: number,
    pageSize: number,
    attributionKind: number,
  ): Promise<PageResult<AnalyticsDrilldownRowVo>> {
    const qb = this.repurchaseRepo
      .createQueryBuilder('attr')
      .innerJoin(CrmOpportunityEntity, 'opp', 'opp.id = attr.repurchaseOpportunityId AND opp.deletedAt IS NULL')
      .leftJoin(CmsSiteEntity, 'site', 'site.id = attr.activeSiteId AND site.deletedAt IS NULL')
      .leftJoin(CrmAccountEntity, 'acc', 'acc.id = attr.accountId AND acc.deletedAt IS NULL')
      .leftJoin(UserEntity, 'owner', 'owner.id = opp.ownerId')
      .select('attr.id', 'recordId')
      .addSelect('opp.oppNo', 'recordNo')
      .addSelect('attr.activeSiteId', 'siteId')
      .addSelect('site.name', 'siteName')
      .addSelect('acc.companyName', 'accountName')
      .addSelect('owner.username', 'ownerName')
      .addSelect('opp.title', 'extraSummary')
      .addSelect('attr.attributionKind', 'kind')
      .addSelect('attr.attributedAt', 'occurredAt')
      .addSelect('COUNT(*) OVER()', 'totalCount')
      .where('attr.deletedAt IS NULL')
      .andWhere('attr.attributionKind = :attributionKind')
      .andWhere('attr.attributedAt >= :windowStart AND attr.attributedAt < :windowEnd')
      .setParameters({
        attributionKind,
        windowStart: window.startAt,
        windowEnd: window.endAt,
      })
      .orderBy('attr.attributedAt', 'DESC')
      .addOrderBy('attr.id', 'DESC')
      .offset(skip)
      .limit(pageSize)

    const scopedQb = this.withSiteScope(qb, 'attr.activeSiteId', scope)
    this.withOwnerScope(scopedQb, 'opp.ownerId', scope)
    const rows = await scopedQb.getRawMany<Record<string, unknown>>()

    return this.wrapDrilldownPage(rows, row => ({
      recordId: toText(row.recordId),
      recordNo: toText(row.recordNo),
      recordType: 'REPURCHASE_OPPORTUNITY',
      siteId: (row.siteId as string | null) ?? null,
      siteName: (row.siteName as string | null) ?? null,
      accountName: (row.accountName as string | null) ?? null,
      ownerName: (row.ownerName as string | null) ?? null,
      statusLabel: ANALYTICS_REPURCHASE_KIND_LABELS[Number(row.kind)] ?? '复购归因',
      occurredAt: toTimestampMs(row.occurredAt),
      extraSummary: (row.extraSummary as string | null) ?? null,
      routeName: ANALYTICS_DRILLDOWN_ROUTE_NAMES.REPURCHASE,
      routeQuery: { id: toText(row.recordId) },
    }))
  }

  /** 站点范围过滤（返回 qb 便于链式续写）：非 null 范围强制注入 IN 条件（空数组短路为空集） */
  private withSiteScope<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    columnExpr: string,
    scope: AnalyticsScope,
  ): SelectQueryBuilder<T> {
    if (scope.siteIds === null)
      return qb
    if (scope.siteIds.length === 0) {
      qb.andWhere('1 = 0')
      return qb
    }
    return qb.andWhere(`${columnExpr} IN (:...scopeSiteIds)`).setParameters({ scopeSiteIds: scope.siteIds })
  }

  /** 负责人范围过滤（返回 qb 便于链式续写）：语义同站点范围（站点型数据范围不注入负责人约束） */
  private withOwnerScope<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    columnExpr: string,
    scope: AnalyticsScope,
  ): SelectQueryBuilder<T> {
    if (scope.ownerIds === null)
      return qb
    if (scope.ownerIds.length === 0) {
      qb.andWhere('1 = 0')
      return qb
    }
    return qb.andWhere(`${columnExpr} IN (:...scopeOwnerIds)`).setParameters({ scopeOwnerIds: scope.ownerIds })
  }

  /** 统一下钻分页包装：总数取窗口函数 COUNT(*) OVER()（单查询完成分页 + 计数） */
  private wrapDrilldownPage(
    rows: Record<string, unknown>[],
    mapRow: (row: Record<string, unknown>) => AnalyticsDrilldownRowVo,
  ): PageResult<AnalyticsDrilldownRowVo> {
    const total = rows.length > 0 ? toNumber(rows[0].totalCount) : 0
    return { list: rows.map(mapRow), total }
  }

  /** 判断用户是否具备成本毛利查看权限（order:cost:query 或 analytics:profit:query） */
  private async hasProfitAccess(userId: string): Promise<boolean> {
    const codes = await this.permissionService.getUserPermissionCodes(userId)
    return codes.includes(ANALYTICS_ORDER_COST_PERMISSION) || codes.includes(ANALYTICS_PERMISSION_CODES.PROFIT_QUERY)
  }

  /**
   * 求解看板数据范围（fail-closed）：
   * 前端传入的 siteIds/ownerIds 仅作过滤子集，服务端先与授权范围求交集；
   * 传入未授权站点直接拒绝（SITE_SCOPE_DENIED），绝不越权返回汇总值。
   */
  private async resolveScope(userId: string, dto: AnalyticsQueryDto): Promise<AnalyticsScope> {
    const ctx: DataScopeContext = await this.siteScopeService.getScopeContext(userId)
    if (!ctx.hasValidScope) {
      throw businessError(AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.message, {
        status: 403,
        code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED,
      })
    }

    const requestedSiteIds = dto.siteIds ?? dto['siteIds[]'] ?? null
    const allowedSites = ctx.isAllScope || ctx.allowedSiteIds === 'ALL' ? null : ctx.allowedSiteIds
    if (requestedSiteIds !== null && allowedSites !== null) {
      const allowedSet = new Set(allowedSites)
      if (requestedSiteIds.some(siteId => !allowedSet.has(siteId))) {
        throw businessError(AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.message, {
          status: 403,
          code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED,
        })
      }
    }
    const siteIds = requestedSiteIds ?? allowedSites

    let ownerIds: string[] | null = dto.ownerIds ?? dto['ownerIds[]'] ?? null
    if (!ctx.isAllScope && (ctx.effectiveScope === DATA_SCOPE_TEAM || ctx.effectiveScope === DATA_SCOPE_SELF)) {
      const teamIds = ctx.teamUserIds === 'ALL' ? [ctx.userId] : ctx.teamUserIds
      const teamSet = new Set(teamIds)
      ownerIds = ownerIds !== null ? ownerIds.filter(ownerId => teamSet.has(ownerId)) : teamIds
    }

    return { siteIds, ownerIds }
  }

  /** 站点维度授权为空：面板指标短路为空结果（不触发任何聚合查询） */
  private isSiteScopeEmpty(scope: AnalyticsScope): boolean {
    return scope.siteIds !== null && scope.siteIds.length === 0
  }

  /** 站点或负责人任一维度授权为空：涉及归属的指标短路为空结果 */
  private isScopeEmpty(scope: AnalyticsScope): boolean {
    if (this.isSiteScopeEmpty(scope))
      return true
    return scope.ownerIds !== null && scope.ownerIds.length === 0
  }

  /** 解析观察窗口：时区合法性、日期兜底（最近 30 天）、跨度上限与左闭右开 UTC 边界 */
  private resolveWindow(dto: AnalyticsQueryDto): AnalyticsWindow {
    const trimmedTimezone = dto.timezone?.trim()
    const timezone = trimmedTimezone !== undefined && trimmedTimezone !== ''
      ? trimmedTimezone
      : ANALYTICS_DEFAULT_TIMEZONE
    if (!isValidTimezone(timezone)) {
      throw businessError('统计时区不合法', {
        code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID,
      })
    }

    const endDate = dto.endDate ?? zonedToday(timezone)
    const startDate = dto.startDate ?? addDays(endDate, -(ANALYTICS_DEFAULT_WINDOW_DAYS - 1))
    if (startDate > endDate) {
      throw businessError('开始日期不能晚于结束日期', {
        code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID,
      })
    }
    if (countRangeDays(startDate, endDate) > ANALYTICS_MAX_QUERY_RANGE_DAYS) {
      throw businessError(`统计区间跨度不能超过 ${ANALYTICS_MAX_QUERY_RANGE_DAYS} 天`, {
        code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID,
      })
    }

    return {
      timezone,
      startDate,
      endDate,
      startAt: zonedDayStart(startDate, timezone),
      endAt: zonedDayStart(addDays(endDate, 1), timezone),
      dates: enumerateDates(startDate, endDate),
    }
  }
}
