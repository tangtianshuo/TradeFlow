/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 分单规则、按站工作日历与 SLA 策略服务：支持指定、游标轮转、公海分配及工时 SLA 计算
 */
import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { UserEntity } from '../../system/entities/user.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CRM_ASSIGNMENT_STATUS,
  CRM_ROUTING_MODE,
  type WorkCalendarConfig,
} from '../crm.constants'
import { CrmRoutingCursorEntity } from '../entities/crm-routing-cursor.entity'
import { CrmRoutingRuleEntity } from '../entities/crm-routing-rule.entity'
import { CrmSlaPolicyEntity } from '../entities/crm-sla-policy.entity'
import { CrmWorkCalendarEntity } from '../entities/crm-work-calendar.entity'
import { CrmErrorCode } from '../error-codes'
import type {
  RoutingRuleBatchUpsertDto,
  RoutingRuleVo,
  SiteSlaPolicyVo,
  SlaPolicyUpsertDto,
} from './dto/routing.dto'
import { calcSlaDeadline } from './sla.utils'

export interface RoutingResolveInput {
  siteId: string
  locale?: string | null
  countryCode?: string | null
  excludeUserId?: string | null
}

export interface RoutingResolveResult {
  assignmentStatus: number
  ownerId: string | null
  ruleId: string | null
  routingMode: number | null
  reason: string
}

export interface ComputedSlaDeadlines {
  acceptDeadlineAt: Date
  firstReplyDeadlineAt: Date
  calendar: WorkCalendarConfig
  policy: CrmSlaPolicyEntity | null
}

const DEFAULT_ACCEPT_TIMEOUT_MINUTES = 60
const DEFAULT_FIRST_REPLY_TIMEOUT_MINUTES = 240

@Injectable()
export class CrmRoutingService {
  constructor(
    @InjectRepository(CrmRoutingRuleEntity)
    private readonly ruleRepo: Repository<CrmRoutingRuleEntity>,
    @InjectRepository(CrmRoutingCursorEntity)
    private readonly cursorRepo: Repository<CrmRoutingCursorEntity>,
    @InjectRepository(CrmWorkCalendarEntity)
    private readonly calendarRepo: Repository<CrmWorkCalendarEntity>,
    @InjectRepository(CrmSlaPolicyEntity)
    private readonly slaPolicyRepo: Repository<CrmSlaPolicyEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly siteScopeService: SiteScopeService,
  ) {}

  /** 查询全部分单规则 */
  async listRoutingRules(): Promise<RoutingRuleVo[]> {
    const rules = await this.ruleRepo.find({
      order: { priority: 'ASC', createTime: 'ASC' },
    })
    return rules.map(rule => this.toRuleVo(rule))
  }

  /** 批量更新或替换分单规则配置 */
  async upsertRoutingRules(dto: RoutingRuleBatchUpsertDto): Promise<RoutingRuleVo[]> {
    return this.dataSource.transaction(async (manager) => {
      const txRuleRepo = manager.getRepository(CrmRoutingRuleEntity)
      const existing = await txRuleRepo.find()
      const existingById = new Map(existing.map(item => [item.id, item]))
      const keptIds = new Set<string>()
      const savedList: CrmRoutingRuleEntity[] = []

      for (const item of dto.rules) {
        if (
          (item.routingMode === CRM_ROUTING_MODE.ASSIGN_USER
            || item.routingMode === CRM_ROUTING_MODE.ROUND_ROBIN)
          && (!item.targetUserIds || item.targetUserIds.length === 0)
        ) {
          throw businessError(`分单规则「${item.name}」必须配置至少一个候选销售人员`, {
            code: CrmErrorCode.ROUTING_RULE_NOT_EXISTS,
          })
        }

        const matched = item.id ? existingById.get(item.id) : undefined
        if (item.id && !matched) {
          throw businessError(CrmErrorCode.ROUTING_RULE_NOT_EXISTS.message, {
            code: CrmErrorCode.ROUTING_RULE_NOT_EXISTS,
          })
        }

        const entity = matched ?? txRuleRepo.create()
        entity.name = item.name.trim()
        entity.priority = item.priority
        entity.siteIds = item.siteIds ?? []
        entity.locales = (item.locales ?? []).map(l => l.trim().toLowerCase()).filter(Boolean)
        entity.countries = (item.countries ?? []).map(c => c.trim().toUpperCase()).filter(Boolean)
        entity.routingMode = item.routingMode
        entity.targetUserIds = item.targetUserIds ?? []
        entity.isEnabled = item.isEnabled ?? true

        const saved = await txRuleRepo.save(entity)
        keptIds.add(saved.id)
        savedList.push(saved)
      }

      const toDeleteIds = existing.filter(item => !keptIds.has(item.id)).map(item => item.id)
      if (toDeleteIds.length > 0)
        await txRuleRepo.softDelete(toDeleteIds)

      savedList.sort((a, b) => a.priority - b.priority)
      return savedList.map(rule => this.toRuleVo(rule))
    })
  }

  /** 按站点数据范围查询工作日历与 SLA 策略 */
  async listSlaPolicies(userId: string): Promise<SiteSlaPolicyVo[]> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    const policies = await this.slaPolicyRepo.find({ order: { createTime: 'ASC' } })
    const calendars = await this.calendarRepo.find({ order: { createTime: 'ASC' } })
    const calendarBySite = new Map(calendars.map(c => [c.siteId, c]))
    const policyBySite = new Map(policies.map(p => [p.siteId, p]))

    const allSiteIds = [...new Set([...policyBySite.keys(), ...calendarBySite.keys()])]
    const visibleSiteIds = scope.isAllScope || scope.allowedSiteIds === 'ALL'
      ? allSiteIds
      : allSiteIds.filter(id => scope.allowedSiteIds.includes(id))

    return visibleSiteIds.map(siteId =>
      this.toSiteSlaPolicyVo(
        siteId,
        calendarBySite.get(siteId) ?? null,
        policyBySite.get(siteId) ?? null,
      ),
    )
  }

  /** 按站点新增或更新工作日历与 SLA 策略 */
  async upsertSlaPolicy(
    siteId: string,
    dto: SlaPolicyUpsertDto,
    userId: string,
  ): Promise<SiteSlaPolicyVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)
    this.validateSlaConfig(dto)

    return this.dataSource.transaction(async (manager) => {
      const txCalRepo = manager.getRepository(CrmWorkCalendarEntity)
      const txPolicyRepo = manager.getRepository(CrmSlaPolicyEntity)

      let calendar = await txCalRepo.findOne({ where: { siteId } })
      calendar ??= txCalRepo.create({ siteId })
      calendar.timezone = dto.timezone.trim()
      calendar.workDays = [...new Set(dto.workDays)].sort((a, b) => a - b)
      calendar.workShifts = dto.workShifts.map(s => ({ start: s.start.trim(), end: s.end.trim() }))
      calendar.holidays = (dto.holidays ?? []).map(h => h.trim()).filter(Boolean)
      const savedCalendar = await txCalRepo.save(calendar)

      let policy = await txPolicyRepo.findOne({ where: { siteId } })
      policy ??= txPolicyRepo.create({ siteId })
      policy.acceptTimeoutMinutes = dto.acceptTimeoutMinutes
      policy.firstReplyTimeoutMinutes = dto.firstReplyTimeoutMinutes
      policy.warnBeforeMinutes = dto.warnBeforeMinutes ?? 15
      policy.autoReassignOnAcceptTimeout = dto.autoReassignOnAcceptTimeout ?? false
      policy.escalateUserId = dto.escalateUserId ?? null
      policy.isEnabled = dto.isEnabled ?? true
      const savedPolicy = await txPolicyRepo.save(policy)

      return this.toSiteSlaPolicyVo(siteId, savedCalendar, savedPolicy)
    })
  }

  /**
   * 按优先级评估分单规则并推进轮转游标：
   * - 无规则命中或候选成员均已停用 -> DISPUTED(3)
   * - PUBLIC_POOL -> UNASSIGNED(0)
   * - ASSIGN_USER / ROUND_ROBIN -> PENDING_ACCEPT(1)
   */
  async resolveRouting(
    input: RoutingResolveInput,
    manager?: EntityManager,
  ): Promise<RoutingResolveResult> {
    const txRuleRepo = manager ? manager.getRepository(CrmRoutingRuleEntity) : this.ruleRepo
    const txCursorRepo = manager ? manager.getRepository(CrmRoutingCursorEntity) : this.cursorRepo
    const txUserRepo = manager ? manager.getRepository(UserEntity) : this.userRepo

    const rules = await txRuleRepo.find({
      where: { isEnabled: true },
      order: { priority: 'ASC', createTime: 'ASC' },
    })

    const normalizedLocale = input.locale?.trim().toLowerCase() ?? ''
    const normalizedCountry = input.countryCode?.trim().toUpperCase() ?? ''

    const matchedRule = rules.find((rule) => {
      const siteOk = !rule.siteIds?.length || rule.siteIds.includes(input.siteId)
      const localeOk = !rule.locales?.length
        || (Boolean(normalizedLocale) && rule.locales.map(l => l.toLowerCase()).includes(normalizedLocale))
      const countryOk = !rule.countries?.length
        || (Boolean(normalizedCountry) && rule.countries.map(c => c.toUpperCase()).includes(normalizedCountry))
      return siteOk && localeOk && countryOk
    })

    if (!matchedRule) {
      return {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.DISPUTED,
        ownerId: null,
        ruleId: null,
        routingMode: null,
        reason: '未命中可用分单规则，转交主管待裁决队列',
      }
    }

    if (matchedRule.routingMode === CRM_ROUTING_MODE.PUBLIC_POOL) {
      return {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.UNASSIGNED,
        ownerId: null,
        ruleId: matchedRule.id,
        routingMode: matchedRule.routingMode,
        reason: `命中分单规则「${matchedRule.name}」，进入公海待认领`,
      }
    }

    const candidateIds = (matchedRule.targetUserIds ?? []).filter(
      id => id !== input.excludeUserId,
    )
    if (candidateIds.length === 0) {
      return {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.DISPUTED,
        ownerId: null,
        ruleId: matchedRule.id,
        routingMode: matchedRule.routingMode,
        reason: `规则「${matchedRule.name}」无可用候选成员，转交主管待裁决`,
      }
    }

    const activeUsers = await txUserRepo.find({
      where: { id: In(candidateIds), status: true },
    })
    const activeIdSet = new Set(activeUsers.map(user => user.id))
    const activeOrderedIds = candidateIds.filter(id => activeIdSet.has(id))

    if (activeOrderedIds.length === 0) {
      return {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.DISPUTED,
        ownerId: null,
        ruleId: matchedRule.id,
        routingMode: matchedRule.routingMode,
        reason: `规则「${matchedRule.name}」候选销售均已停用，转交主管待裁决`,
      }
    }

    if (matchedRule.routingMode === CRM_ROUTING_MODE.ASSIGN_USER) {
      return {
        assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
        ownerId: activeOrderedIds[0],
        ruleId: matchedRule.id,
        routingMode: matchedRule.routingMode,
        reason: `命中指定分单规则「${matchedRule.name}」`,
      }
    }

    // 轮转模式：基于 crm_routing_cursor 顺序推进
    let cursor = await txCursorRepo.findOne({ where: { ruleId: matchedRule.id } })
    const prevIndex = cursor?.lastIndex ?? -1
    const nextIndex = (prevIndex + 1) % activeOrderedIds.length
    const chosenUserId = activeOrderedIds[nextIndex]

    if (!cursor) {
      cursor = txCursorRepo.create({
        ruleId: matchedRule.id,
        lastIndex: nextIndex,
        lastUserId: chosenUserId,
      })
    }
    else {
      cursor.lastIndex = nextIndex
      cursor.lastUserId = chosenUserId
    }
    await txCursorRepo.save(cursor)

    return {
      assignmentStatus: CRM_ASSIGNMENT_STATUS.PENDING_ACCEPT,
      ownerId: chosenUserId,
      ruleId: matchedRule.id,
      routingMode: matchedRule.routingMode,
      reason: `命中轮转分单规则「${matchedRule.name}」`,
    }
  }

  /** 根据站点工作日历与 SLA 策略计算接单与首复截止时刻 */
  async computeDeadlines(
    siteId: string,
    baseAt: Date,
    manager?: EntityManager,
  ): Promise<ComputedSlaDeadlines> {
    const txCalRepo = manager ? manager.getRepository(CrmWorkCalendarEntity) : this.calendarRepo
    const txPolicyRepo = manager ? manager.getRepository(CrmSlaPolicyEntity) : this.slaPolicyRepo

    const [calendarEntity, policyEntity] = await Promise.all([
      txCalRepo.findOne({ where: { siteId } }),
      txPolicyRepo.findOne({ where: { siteId } }),
    ])

    const calendar: WorkCalendarConfig = calendarEntity
      ? {
          timezone: calendarEntity.timezone,
          workDays: calendarEntity.workDays,
          workShifts: calendarEntity.workShifts,
          holidays: calendarEntity.holidays,
        }
      : {
          timezone: 'UTC',
          workDays: [1, 2, 3, 4, 5],
          workShifts: [{ start: '09:00', end: '18:00' }],
          holidays: [],
        }

    const acceptMinutes = policyEntity?.isEnabled
      ? policyEntity.acceptTimeoutMinutes
      : DEFAULT_ACCEPT_TIMEOUT_MINUTES
    const firstReplyMinutes = policyEntity?.isEnabled
      ? policyEntity.firstReplyTimeoutMinutes
      : DEFAULT_FIRST_REPLY_TIMEOUT_MINUTES

    return {
      acceptDeadlineAt: calcSlaDeadline(baseAt, acceptMinutes, calendar),
      firstReplyDeadlineAt: calcSlaDeadline(baseAt, firstReplyMinutes, calendar),
      calendar,
      policy: policyEntity ?? null,
    }
  }

  private validateSlaConfig(dto: SlaPolicyUpsertDto): void {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: dto.timezone.trim() }).format(new Date())
    }
    catch {
      throw businessError(`不支持的时区标识：${dto.timezone}`, {
        code: CrmErrorCode.SLA_POLICY_INVALID,
      })
    }

    for (const shift of dto.workShifts) {
      const [sh, sm] = shift.start.split(':').map(Number)
      const [eh, em] = shift.end.split(':').map(Number)
      if (eh * 60 + em <= sh * 60 + sm) {
        throw businessError(`工作时段结束时刻必须晚于开始时刻：${shift.start}-${shift.end}`, {
          code: CrmErrorCode.SLA_POLICY_INVALID,
        })
      }
    }
  }

  private toRuleVo(rule: CrmRoutingRuleEntity): RoutingRuleVo {
    return {
      id: rule.id,
      name: rule.name,
      priority: rule.priority,
      siteIds: rule.siteIds ?? [],
      locales: rule.locales ?? [],
      countries: rule.countries ?? [],
      routingMode: rule.routingMode,
      targetUserIds: rule.targetUserIds ?? [],
      isEnabled: rule.isEnabled,
      createTime: rule.createTime,
      updateTime: rule.updateTime,
    }
  }

  private toSiteSlaPolicyVo(
    siteId: string,
    calendar: CrmWorkCalendarEntity | null,
    policy: CrmSlaPolicyEntity | null,
  ): SiteSlaPolicyVo {
    return {
      siteId,
      timezone: calendar?.timezone ?? 'UTC',
      workDays: calendar?.workDays ?? [1, 2, 3, 4, 5],
      workShifts: calendar?.workShifts ?? [{ start: '09:00', end: '18:00' }],
      holidays: calendar?.holidays ?? [],
      acceptTimeoutMinutes: policy?.acceptTimeoutMinutes ?? DEFAULT_ACCEPT_TIMEOUT_MINUTES,
      firstReplyTimeoutMinutes: policy?.firstReplyTimeoutMinutes ?? DEFAULT_FIRST_REPLY_TIMEOUT_MINUTES,
      warnBeforeMinutes: policy?.warnBeforeMinutes ?? 15,
      autoReassignOnAcceptTimeout: policy?.autoReassignOnAcceptTimeout ?? false,
      escalateUserId: policy?.escalateUserId ?? null,
      isEnabled: policy?.isEnabled ?? true,
    }
  }
}
