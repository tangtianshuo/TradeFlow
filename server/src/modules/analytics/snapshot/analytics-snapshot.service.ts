/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 经营看板日聚合快照服务：手工触发指定日期区间的站级快照重算（先删后插幂等覆盖），
 * 聚合事实源与实时面板完全一致；定时任务处理器接入待 worker 模块统一登记
 */
import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import {
  CRM_OPPORTUNITY_STAGE,
  CRM_REPURCHASE_ATTRIBUTION_KIND,
  CRM_VALIDITY_STATUS,
} from '../../crm/crm.constants'
import { CrmInquiryEntity } from '../../crm/entities/crm-inquiry.entity'
import { CrmOpportunityEntity } from '../../crm/entities/crm-opportunity.entity'
import { CrmRepurchaseAttributionEntity } from '../../crm/entities/crm-repurchase-attribution.entity'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import type { DataScopeContext } from '../../system/scope/site-scope.service'
import {
  ANALYTICS_DEFAULT_TIMEZONE,
  ANALYTICS_MAX_REBUILD_RANGE_DAYS,
  ANALYTICS_SNAPSHOT_DEFAULT_CHANNEL,
  ANALYTICS_SNAPSHOT_OWNER_SENTINEL,
} from '../analytics.constants'
import { ANALYTICS_QUOTED_STAGES } from '../analytics.metrics'
import { addDays, countRangeDays, enumerateDates, toNumber, zonedDayStart } from '../analytics.utils'
import { AnalyticsSnapshotRebuildDto } from '../dashboard/dto/analytics.dto'
import type { AnalyticsSnapshotRebuildResultVo } from '../dashboard/dto/analytics.dto'
import { AnalyticsDailySnapshotEntity } from '../entities/analytics-daily-snapshot.entity'
import { AnalyticsErrorCode } from '../error-codes'

/** 时区日切表达式（PG timestamptz → 看板基准时区本地日期串） */
function zonedDayExpr(columnExpr: string): string {
  return `to_char(${columnExpr} AT TIME ZONE :tz, 'YYYY-MM-DD')`
}

/** 分组聚合原始行 */
interface SnapshotAggregationRow extends Record<string, unknown> {
  statDate: string
  siteId: string
}

@Injectable()
export class AnalyticsSnapshotService {
  private readonly logger = new Logger(AnalyticsSnapshotService.name)

  constructor(
    @InjectRepository(AnalyticsDailySnapshotEntity)
    private readonly snapshotRepo: Repository<AnalyticsDailySnapshotEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(CrmInquiryEntity)
    private readonly inquiryRepo: Repository<CrmInquiryEntity>,
    @InjectRepository(CrmRepurchaseAttributionEntity)
    private readonly repurchaseRepo: Repository<CrmRepurchaseAttributionEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 手工触发指定日期区间日聚合快照重算（先删后插幂等覆盖，聚合口径与实时面板一致） */
  async rebuildRange(
    dto: AnalyticsSnapshotRebuildDto,
    userId: string,
  ): Promise<AnalyticsSnapshotRebuildResultVo> {
    if (dto.startDate > dto.endDate) {
      throw businessError('开始日期不能晚于结束日期', {
        code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID,
      })
    }
    if (countRangeDays(dto.startDate, dto.endDate) > ANALYTICS_MAX_REBUILD_RANGE_DAYS) {
      throw businessError(`快照重算区间跨度不能超过 ${ANALYTICS_MAX_REBUILD_RANGE_DAYS} 天`, {
        code: AnalyticsErrorCode.ANALYTICS_DATE_RANGE_INVALID,
      })
    }

    const siteList = await this.resolveRebuildSiteList(dto.siteIds ?? null, userId)
    if (siteList.length === 0) {
      return { rebuiltCount: 0, message: '授权站点范围为空，未重建任何快照' }
    }

    const timezone = ANALYTICS_DEFAULT_TIMEZONE
    const windowStart = zonedDayStart(dto.startDate, timezone)
    // 结束边界取「末日次日 0 点」，经时区换算避免 DST 切换日的固定 +24h 偏移
    const windowEnd = zonedDayStart(addDays(dto.endDate, 1), timezone)
    const validDates = new Set<string>()

    const [inquiryRows, attributionRows] = await Promise.all([
      this.inquiryRepo
        .createQueryBuilder('i')
        .leftJoin(CrmOpportunityEntity, 'opp', 'opp.id = i.opportunityId AND opp.deletedAt IS NULL')
        .select(zonedDayExpr('i.receivedAt'), 'statDate')
        .addSelect('i.siteId', 'siteId')
        .addSelect('COUNT(*)', 'inquiryTotal')
        .addSelect('COUNT(*) FILTER (WHERE i.validityStatus = :validStatus)', 'inquiryValid')
        .addSelect(
          'COUNT(*) FILTER (WHERE i.validityStatus = :validStatus AND opp.firstResponseAt IS NOT NULL)',
          'replied',
        )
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
        .andWhere('i.siteId IN (:...siteList)')
        .setParameters({
          validStatus: CRM_VALIDITY_STATUS.VALID,
          quotedStages: ANALYTICS_QUOTED_STAGES,
          wonStage: CRM_OPPORTUNITY_STAGE.WON,
          windowStart,
          windowEnd,
          tz: timezone,
          siteList,
        })
        .groupBy(zonedDayExpr('i.receivedAt'))
        .addGroupBy('i.siteId')
        .getRawMany<SnapshotAggregationRow>(),
      this.repurchaseRepo
        .createQueryBuilder('attr')
        .select(zonedDayExpr('attr.attributedAt'), 'statDate')
        .addSelect('attr.activeSiteId', 'siteId')
        .addSelect('COUNT(*) FILTER (WHERE attr.attributionKind = :directKind)', 'direct')
        .addSelect('COUNT(*) FILTER (WHERE attr.attributionKind IN (:...organicKinds))', 'organic')
        .where('attr.deletedAt IS NULL')
        .andWhere('attr.attributedAt >= :windowStart AND attr.attributedAt < :windowEnd')
        .andWhere('attr.activeSiteId IN (:...siteList)')
        .setParameters({
          directKind: CRM_REPURCHASE_ATTRIBUTION_KIND.DIRECT_RECOMMENDATION,
          organicKinds: [
            CRM_REPURCHASE_ATTRIBUTION_KIND.ORGANIC_WITH_REC_HISTORY,
            CRM_REPURCHASE_ATTRIBUTION_KIND.PURE_ORGANIC,
          ],
          windowStart,
          windowEnd,
          tz: timezone,
          siteList,
        })
        .groupBy(zonedDayExpr('attr.attributedAt'))
        .addGroupBy('attr.activeSiteId')
        .getRawMany<SnapshotAggregationRow>(),
    ])

    for (const date of enumerateDates(dto.startDate, dto.endDate))
      validDates.add(date)

    const rowsByKey = new Map<string, AnalyticsDailySnapshotEntity>()
    const ensureRow = (statDate: string, siteId: string): AnalyticsDailySnapshotEntity | null => {
      if (!validDates.has(statDate))
        return null
      const key = `${statDate}|${siteId}`
      let row = rowsByKey.get(key)
      if (!row) {
        row = this.snapshotRepo.create({
          statDate,
          siteId,
          ownerId: ANALYTICS_SNAPSHOT_OWNER_SENTINEL,
          sourceChannel: ANALYTICS_SNAPSHOT_DEFAULT_CHANNEL,
          inquiryTotalCount: 0,
          inquiryValidCount: 0,
          repliedCount: 0,
          quotedOppCount: 0,
          wonOrderCount: 0,
          orderBaseAmount: '0',
          deliveredBaseAmount: '0',
          receivedBaseAmount: '0',
          costBaseAmount: '0',
          repurchaseDirectCount: 0,
          repurchaseOrganicCount: 0,
          snapshotComputedAt: new Date(),
        })
        rowsByKey.set(key, row)
      }
      return row
    }

    for (const row of inquiryRows) {
      const target = ensureRow(row.statDate, row.siteId)
      if (!target)
        continue
      target.inquiryTotalCount = toNumber(row.inquiryTotal)
      target.inquiryValidCount = toNumber(row.inquiryValid)
      target.repliedCount = toNumber(row.replied)
      target.quotedOppCount = toNumber(row.quoted)
      target.wonOrderCount = toNumber(row.won)
    }

    for (const row of attributionRows) {
      const target = ensureRow(row.statDate, row.siteId)
      if (!target)
        continue
      target.repurchaseDirectCount = toNumber(row.direct)
      target.repurchaseOrganicCount = toNumber(row.organic)
    }

    const rows = [...rowsByKey.values()]
    const now = new Date()
    for (const row of rows)
      row.snapshotComputedAt = now

    await this.dataSource.transaction(async (manager: EntityManager) => {
      const txSnapshotRepo = manager.getRepository(AnalyticsDailySnapshotEntity)
      // 投影表重算为幂等覆盖：QueryBuilder delete 生成真实 DELETE（历史投影行无保留价值）
      await txSnapshotRepo
        .createQueryBuilder()
        .delete()
        .where('statDate >= :startDate AND statDate <= :endDate')
        .andWhere('siteId IN (:...siteList)')
        .setParameters({ startDate: dto.startDate, endDate: dto.endDate, siteList })
        .execute()

      if (rows.length > 0)
        await txSnapshotRepo.save(rows)
    })

    this.logger.log(
      `操作人 ${userId} 重算经营看板日聚合快照 ${dto.startDate} ~ ${dto.endDate}：覆盖 ${siteList.length} 个站点，落表 ${rows.length} 行`,
    )

    return {
      rebuiltCount: rows.length,
      message: `已重算 ${dto.startDate} ~ ${dto.endDate} 共 ${rows.length} 条站点日快照`,
    }
  }

  /** 求解重算站点清单（fail-closed）：传参站点必须落在授权范围内 */
  private async resolveRebuildSiteList(
    requestedSiteIds: string[] | null,
    userId: string,
  ): Promise<string[]> {
    const ctx: DataScopeContext = await this.siteScopeService.getScopeContext(userId)
    if (!ctx.hasValidScope) {
      throw businessError(AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED.message, {
        status: 403,
        code: AnalyticsErrorCode.ANALYTICS_SITE_SCOPE_DENIED,
      })
    }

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

    if (requestedSiteIds !== null && requestedSiteIds.length > 0)
      return [...new Set(requestedSiteIds)]
    if (allowedSites !== null)
      return [...allowedSites]

    const allSites = await this.siteRepo
      .createQueryBuilder('s')
      .select('s.id', 'id')
      .where('s.deletedAt IS NULL')
      .getRawMany<{ id: string }>()
    return allSites.map(site => site.id)
  }
}
