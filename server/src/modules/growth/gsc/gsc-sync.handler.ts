/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 站点同步任务处理器（growth.gsc.sync）：拉取聚合指标、幂等 upsert、运行三条异常规则并去重创建待办
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import type { OutboxTaskEntity } from '../../../worker/entities/outbox-task.entity'
import type { OutboxTaskHandler, OutboxTaskOutcome } from '../../../worker/worker-handler.registry'
import { GrowthGscConnectionEntity } from '../entities/growth-gsc-connection.entity'
import { GrowthGscPageMetricEntity } from '../entities/growth-gsc-page-metric.entity'
import { GrowthSeoTodoEntity } from '../entities/growth-seo-todo.entity'
import {
  GROWTH_GSC_SYNC_STATUS,
  GROWTH_OUTBOX_TASKS,
  GROWTH_SEO_ISSUE_TYPE,
  GROWTH_SEO_SEVERITY,
  GROWTH_SEO_TODO_STATUS,
  GSC_LOW_CTR_LOOKBACK_DAYS,
  GSC_LOW_CTR_MIN_IMPRESSIONS,
  GSC_LOW_CTR_THRESHOLD,
  GSC_RANK_DROP_DELTA_THRESHOLD,
  GSC_RANK_DROP_WINDOW_DAYS,
} from '../growth.constants'
import { GSC_CLIENT } from './gsc-client.interface'
import type { GscClient, GscPageMetricRow } from './gsc-client.interface'

const DEFAULT_SYNC_LOOKBACK_DAYS = 7
const INDEX_ERROR_PATTERN = /(404|soft[\s_-]*404|server[\s_-]*error|5\d\d|not[\s_-]*found|blocked|error)/i

export interface GscSiteSyncResult {
  siteId: string
  connectionId: string
  upsertedMetrics: number
  todosCreated: number
  todosUpdated: number
  latestSyncDate: string | null
}

export interface GscBatchSyncResult {
  total: number
  succeeded: GscSiteSyncResult[]
  failed: { siteId: string, error: string }[]
}

export function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addUtcDays(dateStr: string, offsetDays: number): string {
  const base = new Date(`${dateStr}T00:00:00.000Z`)
  base.setUTCDate(base.getUTCDate() + offsetDays)
  return formatUtcDate(base)
}

@Injectable()
export class GrowthGscSyncHandler implements OutboxTaskHandler {
  private readonly logger = new Logger(GrowthGscSyncHandler.name)
  readonly taskType = GROWTH_OUTBOX_TASKS.GSC_SYNC

  constructor(
    @InjectRepository(GrowthGscConnectionEntity)
    private readonly connectionRepository: Repository<GrowthGscConnectionEntity>,
    @InjectRepository(GrowthGscPageMetricEntity)
    private readonly metricRepository: Repository<GrowthGscPageMetricEntity>,
    @InjectRepository(GrowthSeoTodoEntity)
    private readonly todoRepository: Repository<GrowthSeoTodoEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    @Inject(GSC_CLIENT)
    private readonly gscClient: GscClient,
  ) {}

  async handle(task: OutboxTaskEntity): Promise<OutboxTaskOutcome> {
    const siteId = typeof task.payload.siteId === 'string' ? task.payload.siteId.trim() : ''
    const startDate = typeof task.payload.startDate === 'string' ? task.payload.startDate : undefined
    const endDate = typeof task.payload.endDate === 'string' ? task.payload.endDate : undefined

    // 每日固定窗口定时任务（growth:gsc:cron:YYYYMMDD）不传单站 siteId，自动遍历所有启用站点同步
    if (!siteId) {
      const batchResult = await this.syncAllEnabledSites({ startDate, endDate })
      return {
        outcome: 'succeeded',
        result: {
          mode: 'cron_batch',
          total: batchResult.total,
          succeededCount: batchResult.succeeded.length,
          failedCount: batchResult.failed.length,
          skipped: batchResult.total === 0,
          ...(batchResult.failed.length > 0 ? { failed: batchResult.failed } : {}),
        },
      }
    }

    const syncResult = await this.syncSite(siteId, { startDate, endDate })
    if (!syncResult) {
      return {
        outcome: 'succeeded',
        result: { siteId, skipped: true, reason: 'GSC 连接不存在或已停用' },
      }
    }

    return {
      outcome: 'succeeded',
      result: { ...syncResult },
    }
  }

  /**
   * 同步单个站点的 GSC 页面指标并运行三条异常检测规则生成待办。
   * 单站凭据解密或拉取失败时记录 connection.lastError 并置 syncStatus=ERROR。
   */
  async syncSite(
    siteId: string,
    options?: { startDate?: string, endDate?: string },
  ): Promise<GscSiteSyncResult | null> {
    const connection = await this.connectionRepository.findOne({ where: { siteId } })
    if (!connection?.isEnabled)
      return null

    const endDate = options?.endDate ?? formatUtcDate(new Date())
    const startDate = options?.startDate ?? addUtcDays(endDate, -(DEFAULT_SYNC_LOOKBACK_DAYS - 1))

    try {
      const credentialsPlain = this.credentialsCryptoService.decrypt(connection.credentialsEncrypted)
      const rows = await this.gscClient.fetchPageMetrics({
        propertyUri: connection.propertyUri,
        authType: connection.authType,
        credentialsPlain,
        startDate,
        endDate,
      })

      const normalizedRows = this.deduplicateRows(rows)

      const result = await this.dataSource.transaction(async (manager) => {
        const metricRepo = manager.getRepository(GrowthGscPageMetricEntity)
        const todoRepo = manager.getRepository(GrowthSeoTodoEntity)
        const connRepo = manager.getRepository(GrowthGscConnectionEntity)

        const upsertedMetrics = await this.upsertMetrics(
          metricRepo,
          siteId,
          connection.id,
          normalizedRows,
        )

        const lookbackStart = addUtcDays(endDate, -(GSC_LOW_CTR_LOOKBACK_DAYS - 1))
        const recentMetrics = await this.loadRecentMetrics(
          metricRepo,
          siteId,
          lookbackStart,
          endDate,
          normalizedRows,
        )

        const { created, updated } = await this.evaluateAndSyncTodos(
          todoRepo,
          siteId,
          connection.id,
          endDate,
          recentMetrics,
        )

        const latestSyncDate = normalizedRows.length > 0
          ? normalizedRows.reduce(
              (max, row) => (row.metricDate > max ? row.metricDate : max),
              normalizedRows[0].metricDate,
            )
          : connection.lastSyncDate

        connection.syncStatus = GROWTH_GSC_SYNC_STATUS.HEALTHY
        connection.lastSyncedAt = new Date()
        connection.lastSyncDate = latestSyncDate
        connection.lastError = null
        await connRepo.save(connection)

        return {
          siteId,
          connectionId: connection.id,
          upsertedMetrics,
          todosCreated: created,
          todosUpdated: updated,
          latestSyncDate,
        }
      })

      this.logger.log(
        `GSC 站点同步完成 [siteId=${siteId}, metrics=${result.upsertedMetrics}, todosCreated=${result.todosCreated}, todosUpdated=${result.todosUpdated}]`,
      )

      return result
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      connection.syncStatus = GROWTH_GSC_SYNC_STATUS.ERROR
      connection.lastError = message
      await this.connectionRepository.save(connection)

      this.logger.warn(`GSC 站点同步失败 [siteId=${siteId}]：${message}`)
      throw err
    }
  }

  /**
   * 批量同步所有启用站点，严格单站失败隔离：某站授权过期或超限不会阻塞其他站点同步。
   */
  async syncAllEnabledSites(options?: {
    startDate?: string
    endDate?: string
  }): Promise<GscBatchSyncResult> {
    const connections = await this.connectionRepository.find({
      where: { isEnabled: true },
    })

    const succeeded: GscSiteSyncResult[] = []
    const failed: { siteId: string, error: string }[] = []

    for (const connection of connections) {
      try {
        const res = await this.syncSite(connection.siteId, options)
        if (res)
          succeeded.push(res)
      }
      catch (err: unknown) {
        failed.push({
          siteId: connection.siteId,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    return {
      total: connections.length,
      succeeded,
      failed,
    }
  }

  private deduplicateRows(rows: GscPageMetricRow[]): GscPageMetricRow[] {
    const map = new Map<string, GscPageMetricRow>()
    for (const row of rows) {
      const pageUrl = row.pageUrl.trim().slice(0, 500)
      const metricDate = row.metricDate.trim().slice(0, 10)
      if (!pageUrl || !metricDate)
        continue
      const key = `${metricDate}::${pageUrl}`
      map.set(key, {
        ...row,
        pageUrl,
        metricDate,
      })
    }
    return [...map.values()]
  }

  private async upsertMetrics(
    metricRepo: Repository<GrowthGscPageMetricEntity>,
    siteId: string,
    connectionId: string,
    rows: GscPageMetricRow[],
  ): Promise<number> {
    if (rows.length === 0)
      return 0

    const dates = [...new Set(rows.map(r => r.metricDate))]
    const existing = await metricRepo.find({
      where: { siteId, metricDate: In(dates) },
    })
    const existingByKey = new Map(existing.map(m => [`${m.metricDate}::${m.pageUrl}`, m]))

    const toSave: GrowthGscPageMetricEntity[] = []
    for (const row of rows) {
      const key = `${row.metricDate}::${row.pageUrl}`
      const target = existingByKey.get(key)
      const ctrStr = Number(row.ctr).toFixed(6)
      const posStr = Number(row.avgPosition).toFixed(2)

      if (target) {
        target.connectionId = connectionId
        target.impressions = Math.max(0, Math.round(row.impressions))
        target.clicks = Math.max(0, Math.round(row.clicks))
        target.ctr = ctrStr
        target.avgPosition = posStr
        target.indexStatus = row.indexStatus ?? target.indexStatus ?? null
        toSave.push(target)
      }
      else {
        toSave.push(
          metricRepo.create({
            siteId,
            connectionId,
            metricDate: row.metricDate,
            pageUrl: row.pageUrl,
            impressions: Math.max(0, Math.round(row.impressions)),
            clicks: Math.max(0, Math.round(row.clicks)),
            ctr: ctrStr,
            avgPosition: posStr,
            indexStatus: row.indexStatus ?? null,
          }),
        )
      }
    }

    await metricRepo.save(toSave)
    return toSave.length
  }

  private async loadRecentMetrics(
    metricRepo: Repository<GrowthGscPageMetricEntity>,
    siteId: string,
    startDate: string,
    endDate: string,
    fallbackRows: GscPageMetricRow[],
  ): Promise<GrowthGscPageMetricEntity[]> {
    const dbMetrics = await metricRepo
      .createQueryBuilder('metric')
      .where('metric.siteId = :siteId', { siteId })
      .andWhere('metric.metricDate >= :startDate', { startDate })
      .andWhere('metric.metricDate <= :endDate', { endDate })
      .getMany()

    if (dbMetrics.length > 0)
      return dbMetrics

    return fallbackRows
      .filter(r => r.metricDate >= startDate && r.metricDate <= endDate)
      .map(r => ({
        siteId,
        metricDate: r.metricDate,
        pageUrl: r.pageUrl,
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: Number(r.ctr).toFixed(6),
        avgPosition: Number(r.avgPosition).toFixed(2),
        indexStatus: r.indexStatus ?? null,
      }) as GrowthGscPageMetricEntity)
  }

  private async evaluateAndSyncTodos(
    todoRepo: Repository<GrowthSeoTodoEntity>,
    siteId: string,
    connectionId: string,
    anchorDate: string,
    metrics: GrowthGscPageMetricEntity[],
  ): Promise<{ created: number, updated: number }> {
    if (metrics.length === 0)
      return { created: 0, updated: 0 }

    const recentStart = addUtcDays(anchorDate, -(GSC_RANK_DROP_WINDOW_DAYS - 1))
    const prevEnd = addUtcDays(recentStart, -1)
    const prevStart = addUtcDays(prevEnd, -(GSC_RANK_DROP_WINDOW_DAYS - 1))

    const byPage = new Map<string, GrowthGscPageMetricEntity[]>()
    for (const metric of metrics) {
      const list = byPage.get(metric.pageUrl) ?? []
      list.push(metric)
      byPage.set(metric.pageUrl, list)
    }

    const candidates: {
      pageUrl: string
      issueType: number
      severity: number
      summary: string
      metricsSnapshot: Record<string, unknown>
    }[] = []

    for (const [pageUrl, pageMetrics] of byPage.entries()) {
      const totalImpressions = pageMetrics.reduce((sum, item) => sum + Number(item.impressions), 0)
      const totalClicks = pageMetrics.reduce((sum, item) => sum + Number(item.clicks), 0)
      const aggCtr = totalImpressions > 0 ? totalClicks / totalImpressions : 0

      // 规则 1：高展现低 CTR（近 14 天累计展现 >= 500 且 CTR < 1.5%）
      if (totalImpressions >= GSC_LOW_CTR_MIN_IMPRESSIONS && aggCtr < GSC_LOW_CTR_THRESHOLD) {
        candidates.push({
          pageUrl,
          issueType: GROWTH_SEO_ISSUE_TYPE.LOW_CTR,
          severity: GROWTH_SEO_SEVERITY.MEDIUM,
          summary: `近 14 天展现 ${totalImpressions} 次，点击率 ${(aggCtr * 100).toFixed(2)}% 低于 1.5%，建议优化 Title/Meta 提升点击率`,
          metricsSnapshot: {
            windowDays: GSC_LOW_CTR_LOOKBACK_DAYS,
            impressions: totalImpressions,
            clicks: totalClicks,
            ctr: Number(aggCtr.toFixed(6)),
            evaluatedAt: anchorDate,
          },
        })
      }

      // 规则 2：排名明显下滑（近 7 天平均排名较前 7 天恶化 >= 5 位）
      const recentWindow = pageMetrics.filter(
        m => m.metricDate >= recentStart && m.metricDate <= anchorDate,
      )
      const prevWindow = pageMetrics.filter(
        m => m.metricDate >= prevStart && m.metricDate <= prevEnd,
      )
      if (recentWindow.length > 0 && prevWindow.length > 0) {
        const recentAvg = this.calcWeightedAvgPosition(recentWindow)
        const prevAvg = this.calcWeightedAvgPosition(prevWindow)
        const delta = recentAvg - prevAvg
        if (delta >= GSC_RANK_DROP_DELTA_THRESHOLD) {
          candidates.push({
            pageUrl,
            issueType: GROWTH_SEO_ISSUE_TYPE.RANK_DROP,
            severity: delta >= 10 ? GROWTH_SEO_SEVERITY.HIGH : GROWTH_SEO_SEVERITY.MEDIUM,
            summary: `近 7 天平均排名 ${recentAvg.toFixed(1)} 较前 7 天 ${prevAvg.toFixed(1)} 下滑 ${delta.toFixed(1)} 位，建议核查页面内容与竞争变化`,
            metricsSnapshot: {
              recentAvgPosition: Number(recentAvg.toFixed(2)),
              prevAvgPosition: Number(prevAvg.toFixed(2)),
              positionDelta: Number(delta.toFixed(2)),
              evaluatedAt: anchorDate,
            },
          })
        }
      }

      // 规则 3：索引异常（404 / Soft 404 / 服务器异常）
      const sortedLatest = [...pageMetrics].sort((a, b) =>
        b.metricDate.localeCompare(a.metricDate),
      )
      const latestWithError = sortedLatest.find(
        m => m.indexStatus && INDEX_ERROR_PATTERN.test(m.indexStatus),
      )
      if (latestWithError) {
        candidates.push({
          pageUrl,
          issueType: GROWTH_SEO_ISSUE_TYPE.INDEX_ERROR,
          severity: GROWTH_SEO_SEVERITY.HIGH,
          summary: `GSC 检测页面索引异常（${latestWithError.indexStatus}），请排查页面路由或发布状态`,
          metricsSnapshot: {
            indexStatus: latestWithError.indexStatus,
            metricDate: latestWithError.metricDate,
            evaluatedAt: anchorDate,
          },
        })
      }
    }

    if (candidates.length === 0)
      return { created: 0, updated: 0 }

    const openTodos = await todoRepo.find({
      where: {
        siteId,
        status: In([GROWTH_SEO_TODO_STATUS.OPEN, GROWTH_SEO_TODO_STATUS.IN_PROGRESS]),
      },
    })
    const openMap = new Map(openTodos.map(t => [`${t.pageUrl}::${t.issueType}`, t]))

    const toSave: GrowthSeoTodoEntity[] = []
    let created = 0
    let updated = 0

    for (const candidate of candidates) {
      const key = `${candidate.pageUrl}::${candidate.issueType}`
      const existing = openMap.get(key)
      if (existing) {
        existing.connectionId = connectionId
        existing.severity = candidate.severity
        existing.summary = candidate.summary
        existing.metricsSnapshot = candidate.metricsSnapshot
        toSave.push(existing)
        updated += 1
      }
      else {
        const todo = todoRepo.create({
          siteId,
          connectionId,
          pageUrl: candidate.pageUrl,
          issueType: candidate.issueType,
          severity: candidate.severity,
          summary: candidate.summary,
          metricsSnapshot: candidate.metricsSnapshot,
          assigneeId: null,
          status: GROWTH_SEO_TODO_STATUS.OPEN,
          resolvedAt: null,
        })
        openMap.set(key, todo)
        toSave.push(todo)
        created += 1
      }
    }

    await todoRepo.save(toSave)
    return { created, updated }
  }

  private calcWeightedAvgPosition(records: GrowthGscPageMetricEntity[]): number {
    const totalImpressions = records.reduce((sum, r) => sum + Number(r.impressions), 0)
    if (totalImpressions > 0) {
      const weightedSum = records.reduce(
        (sum, r) => sum + Number(r.avgPosition) * Number(r.impressions),
        0,
      )
      return weightedSum / totalImpressions
    }
    const sumPos = records.reduce((sum, r) => sum + Number(r.avgPosition), 0)
    return sumPos / records.length
  }
}
