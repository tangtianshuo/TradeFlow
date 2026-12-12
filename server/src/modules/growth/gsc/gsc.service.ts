/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: GSC 站点授权管理、同步入队、页面聚合指标查询与 SEO 优化待办处理服务
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'

import { CredentialsCryptoService } from '../../../common/crypto/credentials-crypto.service'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { OutboxService } from '../../../worker/outbox.service'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { CmsErrorCode } from '../../cms/error-codes'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import { GrowthGscConnectionEntity } from '../entities/growth-gsc-connection.entity'
import { GrowthGscPageMetricEntity } from '../entities/growth-gsc-page-metric.entity'
import { GrowthSeoTodoEntity } from '../entities/growth-seo-todo.entity'
import { GrowthErrorCode } from '../error-codes'
import {
  GROWTH_GSC_AUTH_TYPE,
  GROWTH_GSC_SYNC_STATUS,
  GROWTH_OUTBOX_TASKS,
  GROWTH_SEO_TODO_STATUS,
} from '../growth.constants'
import type {
  GscConnectionListQueryDto,
  GscConnectionUpsertDto,
  GscConnectionVo,
  GscMetricsPageDto,
  GscPageMetricVo,
  GscSyncEnqueueVo,
  GscSyncTriggerDto,
  SeoTodoPageDto,
  SeoTodoUpdateDto,
  SeoTodoVo,
} from './dto/gsc.dto'
import { addUtcDays, formatUtcDate } from './gsc-sync.handler'

@Injectable()
export class GrowthGscService {
  constructor(
    @InjectRepository(GrowthGscConnectionEntity)
    private readonly connectionRepository: Repository<GrowthGscConnectionEntity>,
    @InjectRepository(GrowthGscPageMetricEntity)
    private readonly metricRepository: Repository<GrowthGscPageMetricEntity>,
    @InjectRepository(GrowthSeoTodoEntity)
    private readonly todoRepository: Repository<GrowthSeoTodoEntity>,
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepository: Repository<CmsSiteEntity>,
    private readonly siteScopeService: SiteScopeService,
    private readonly credentialsCryptoService: CredentialsCryptoService,
    private readonly outboxService: OutboxService,
  ) {}

  /** 查询站点 GSC 授权连接列表（只写不回显明文凭据） */
  async listConnections(
    dto: GscConnectionListQueryDto,
    userId: string,
  ): Promise<GscConnectionVo[]> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return []

    const qb = this.connectionRepository
      .createQueryBuilder('conn')
      .orderBy('conn.createTime', 'DESC')

    if (dto.siteId) {
      qb.andWhere('conn.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('conn.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    const records = await qb.getMany()
    return records.map(item => this.toConnectionVo(item))
  }

  /** 配置或更新指定站点的 GSC 授权连接（凭据经 AES-256-GCM 加密落库） */
  async upsertConnection(
    siteId: string,
    dto: GscConnectionUpsertDto,
    userId: string,
  ): Promise<GscConnectionVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)

    const site = await this.siteRepository.findOne({ where: { id: siteId } })
    if (!site) {
      throw businessError(CmsErrorCode.SITE_NOT_EXISTS.message, {
        code: CmsErrorCode.SITE_NOT_EXISTS,
      })
    }

    const existing = await this.connectionRepository.findOne({ where: { siteId } })
    const rawCredentials = dto.credentials?.trim()

    if (!existing && !rawCredentials) {
      throw businessError('首次配置 GSC 连接时必须提供授权凭据', {
        code: GrowthErrorCode.GSC_SYNC_FAILED,
      })
    }

    if (existing) {
      existing.propertyUri = dto.propertyUri.trim()
      if (dto.authType !== undefined)
        existing.authType = dto.authType
      if (rawCredentials)
        existing.credentialsEncrypted = this.credentialsCryptoService.encrypt(rawCredentials)
      if (dto.isEnabled !== undefined)
        existing.isEnabled = dto.isEnabled

      const saved = await this.connectionRepository.save(existing)
      return this.toConnectionVo(saved)
    }

    const entity = this.connectionRepository.create({
      siteId,
      propertyUri: dto.propertyUri.trim(),
      authType: dto.authType ?? GROWTH_GSC_AUTH_TYPE.OAUTH_REFRESH_TOKEN,
      credentialsEncrypted: this.credentialsCryptoService.encrypt(rawCredentials!),
      syncStatus: GROWTH_GSC_SYNC_STATUS.PENDING,
      lastSyncedAt: null,
      lastSyncDate: null,
      lastError: null,
      isEnabled: dto.isEnabled ?? true,
    })

    const saved = await this.connectionRepository.save(entity)
    return this.toConnectionVo(saved)
  }

  /** 手动触发一次 GSC 页面聚合同步任务（入队 Outbox growth.gsc.sync） */
  async triggerSync(
    siteId: string,
    dto: GscSyncTriggerDto,
    userId: string,
  ): Promise<GscSyncEnqueueVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)

    const connection = await this.connectionRepository.findOne({ where: { siteId } })
    if (!connection) {
      throw businessError(GrowthErrorCode.GSC_CONNECTION_NOT_EXISTS.message, {
        code: GrowthErrorCode.GSC_CONNECTION_NOT_EXISTS,
      })
    }

    if (!connection.isEnabled) {
      throw businessError('该站点 GSC 连接已停用，请先启用后再触发同步', {
        code: GrowthErrorCode.GSC_SYNC_FAILED,
      })
    }

    const todayStr = formatUtcDate(new Date())
    const endDate = dto.endDate?.slice(0, 10) ?? todayStr
    const startDate = dto.startDate?.slice(0, 10) ?? addUtcDays(endDate, -6)
    const idempotencyKey = `growth:gsc:sync:${siteId}:${todayStr}`

    const enqueued = await this.outboxService.enqueue({
      taskType: GROWTH_OUTBOX_TASKS.GSC_SYNC,
      idempotencyKey,
      connectionKey: `gsc:${siteId}`,
      isOutbound: false,
      payload: {
        siteId,
        connectionId: connection.id,
        startDate,
        endDate,
      },
    })

    return {
      taskId: enqueued.task.id,
      siteId,
      connectionId: connection.id,
      idempotencyKey,
      deduplicated: enqueued.deduplicated,
    }
  }

  /** 分页查询 GSC 页面聚合指标（严格独立于推广归因口径） */
  async getMetricsPage(
    dto: GscMetricsPageDto,
    userId: string,
  ): Promise<PageResult<GscPageMetricVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.metricRepository
      .createQueryBuilder('metric')
      .orderBy('metric.metricDate', 'DESC')
      .addOrderBy('metric.impressions', 'DESC')

    if (dto.siteId) {
      qb.andWhere('metric.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('metric.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.startDate)
      qb.andWhere('metric.metricDate >= :startDate', { startDate: dto.startDate.slice(0, 10) })
    if (dto.endDate)
      qb.andWhere('metric.metricDate <= :endDate', { endDate: dto.endDate.slice(0, 10) })

    const pageUrlKw = dto.pageUrl?.trim()
    if (pageUrlKw)
      qb.andWhere('metric.pageUrl ILIKE :pageUrlKw', { pageUrlKw: `%${pageUrlKw}%` })

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toMetricVo(item)),
      total,
    }
  }

  /** 分页查询 SEO 优化待办 */
  async getTodoPage(dto: SeoTodoPageDto, userId: string): Promise<PageResult<SeoTodoVo>> {
    const allowedSiteIds = await this.resolveAllowedSiteIds(userId, dto.siteId)
    if (allowedSiteIds !== 'ALL' && allowedSiteIds.length === 0)
      return { list: [], total: 0 }

    const qb = this.todoRepository
      .createQueryBuilder('todo')
      .orderBy('todo.severity', 'ASC')
      .addOrderBy('todo.createTime', 'DESC')

    if (dto.siteId) {
      qb.andWhere('todo.siteId = :siteId', { siteId: dto.siteId })
    }
    else if (allowedSiteIds !== 'ALL') {
      qb.andWhere('todo.siteId IN (:...siteIds)', { siteIds: allowedSiteIds })
    }

    if (dto.status !== undefined)
      qb.andWhere('todo.status = :status', { status: dto.status })
    if (dto.issueType !== undefined)
      qb.andWhere('todo.issueType = :issueType', { issueType: dto.issueType })
    if (dto.severity !== undefined)
      qb.andWhere('todo.severity = :severity', { severity: dto.severity })
    if (dto.assigneeId)
      qb.andWhere('todo.assigneeId = :assigneeId', { assigneeId: dto.assigneeId })

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(todo.pageUrl ILIKE :kw OR todo.summary ILIKE :kw)', {
        kw: `%${keyword}%`,
      })
    }

    const [records, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()

    return {
      list: records.map(item => this.toTodoVo(item)),
      total,
    }
  }

  /** 更新 SEO 优化待办（分派/完成/忽略） */
  async updateTodo(id: string, dto: SeoTodoUpdateDto, userId: string): Promise<SeoTodoVo> {
    const todo = await this.todoRepository.findOne({ where: { id } })
    if (!todo) {
      throw businessError(GrowthErrorCode.SEO_TODO_NOT_EXISTS.message, {
        code: GrowthErrorCode.SEO_TODO_NOT_EXISTS,
      })
    }

    await this.siteScopeService.assertSiteAccess(userId, todo.siteId)

    if (dto.assigneeId !== undefined)
      todo.assigneeId = dto.assigneeId
    if (dto.summary !== undefined)
      todo.summary = dto.summary.trim()

    if (dto.status !== undefined) {
      todo.status = dto.status
      if (
        dto.status === GROWTH_SEO_TODO_STATUS.DONE
        || dto.status === GROWTH_SEO_TODO_STATUS.IGNORED
      ) {
        todo.resolvedAt = new Date()
      }
      else {
        todo.resolvedAt = null
      }
    }

    const saved = await this.todoRepository.save(todo)
    return this.toTodoVo(saved)
  }

  private async resolveAllowedSiteIds(
    userId: string,
    requestedSiteId?: string,
  ): Promise<string[] | 'ALL'> {
    if (requestedSiteId) {
      await this.siteScopeService.assertSiteAccess(userId, requestedSiteId)
      return [requestedSiteId]
    }
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
    return scope.isAllScope ? 'ALL' : scope.allowedSiteIds
  }

  private toConnectionVo(entity: GrowthGscConnectionEntity): GscConnectionVo {
    return {
      id: entity.id,
      siteId: entity.siteId,
      propertyUri: entity.propertyUri,
      authType: entity.authType,
      hasCredentials: Boolean(entity.credentialsEncrypted),
      syncStatus: entity.syncStatus,
      lastSyncedAt: entity.lastSyncedAt,
      lastSyncDate: entity.lastSyncDate,
      lastError: entity.lastError,
      isEnabled: entity.isEnabled,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }

  private toMetricVo(entity: GrowthGscPageMetricEntity): GscPageMetricVo {
    return {
      id: entity.id,
      siteId: entity.siteId,
      connectionId: entity.connectionId,
      metricDate: entity.metricDate,
      pageUrl: entity.pageUrl,
      impressions: entity.impressions,
      clicks: entity.clicks,
      ctr: Number(entity.ctr),
      avgPosition: Number(entity.avgPosition),
      indexStatus: entity.indexStatus,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }

  private toTodoVo(entity: GrowthSeoTodoEntity): SeoTodoVo {
    return {
      id: entity.id,
      siteId: entity.siteId,
      connectionId: entity.connectionId,
      pageUrl: entity.pageUrl,
      issueType: entity.issueType,
      severity: entity.severity,
      summary: entity.summary,
      metricsSnapshot: entity.metricsSnapshot ?? {},
      assigneeId: entity.assigneeId,
      status: entity.status,
      resolvedAt: entity.resolvedAt,
      createTime: entity.createTime,
      updateTime: entity.updateTime,
    }
  }
}
