/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 站点受理策略与双站投产就绪度联检服务（CrmIntakePolicyService）：四维投产亮灯检查、策略保存与 AI 外贸跟单专员一键初始化
 */
import { Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import type {
  BootstrapAiWorkerDto,
  BootstrapAiWorkerResultVo,
  SiteIntakePolicyUpsertDto,
  SiteIntakePolicyVo,
  SiteIntakeReadinessVo,
} from './dto/intake-policy.dto'
import { businessError } from '../../../common/exceptions/business-error'
import { CMS_SITE_STATUS } from '../../cms/cms.constants'
import { CmsSiteEntity } from '../../cms/entities/cms-site.entity'
import { UserEntity } from '../../system/entities/user.entity'
import { SystemErrorCode } from '../../system/error-codes'
import { SiteScopeService } from '../../system/scope/site-scope.service'
import {
  CrmAiTriagePortRegistry,
  CrmMailPortRegistry,
} from '../crm-ports.registry'
import { CrmSiteIntakePolicyEntity } from '../entities/crm-site-intake-policy.entity'
import { CrmErrorCode } from '../error-codes'

@Injectable()
export class CrmIntakePolicyService {
  constructor(
    @InjectRepository(CmsSiteEntity)
    private readonly siteRepo: Repository<CmsSiteEntity>,
    @InjectRepository(CrmSiteIntakePolicyEntity)
    private readonly policyRepo: Repository<CrmSiteIntakePolicyEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly siteScopeService: SiteScopeService,
    @Optional()
    private readonly mailPortRegistry?: CrmMailPortRegistry,
    @Optional()
    private readonly aiTriagePortRegistry?: CrmAiTriagePortRegistry,
  ) {}

  /** 获取当前用户可访问独立站的单人直通 + AI 预审策略及四维投产就绪度联检报告 */
  async listPolicies(userId: string): Promise<SiteIntakePolicyVo[]> {
    const sites = await this.loadAccessibleSites(userId)
    if (sites.length === 0)
      return []

    const policies = await this.policyRepo.find({
      where: { siteId: In(sites.map(s => s.id)) },
    })
    const policyBySiteId = new Map(policies.map(p => [p.siteId, p]))

    const ownerIds = [
      ...new Set(
        policies
          .map(p => p.directOwnerId)
          .filter((id): id is string => Boolean(id)),
      ),
    ]
    const owners = ownerIds.length > 0
      ? await this.userRepo.find({ where: { id: In(ownerIds) } })
      : []
    const ownerById = new Map(owners.map(u => [u.id, u]))

    const items: SiteIntakePolicyVo[] = []
    for (const site of sites) {
      const policy = policyBySiteId.get(site.id) ?? null
      const directOwner = policy?.directOwnerId
        ? (ownerById.get(policy.directOwnerId) ?? await this.userRepo.findOne({ where: { id: policy.directOwnerId } }))
        : null
      items.push(await this.buildPolicyVo(site, policy, directOwner, userId))
    }

    return items
  }

  /** 更新单站单人直通负责人、AI 跟单专员绑定与买家自动回执配置 */
  async upsertPolicy(
    siteId: string,
    dto: SiteIntakePolicyUpsertDto,
    userId: string,
  ): Promise<SiteIntakePolicyVo> {
    await this.siteScopeService.assertSiteAccess(userId, siteId)

    const site = await this.siteRepo.findOne({ where: { id: siteId } })
    if (!site) {
      throw businessError(CrmErrorCode.INQUIRY_SITE_INVALID.message, {
        code: CrmErrorCode.INQUIRY_SITE_INVALID,
      })
    }

    let existing = await this.policyRepo.findOne({ where: { siteId } })
    const effectiveOwnerId = dto.directOwnerId !== undefined
      ? (dto.directOwnerId ?? null)
      : (existing?.directOwnerId ?? null)
    const effectiveWorkerId = dto.aiWorkerId !== undefined
      ? (dto.aiWorkerId ?? null)
      : (existing?.aiWorkerId ?? null)

    // 校验直通默认负责人：必须为启用态真人账号且具备该站点访问权限
    let verifiedOwner: UserEntity | null = null
    if (dto.directAssignEnabled && !effectiveOwnerId) {
      throw businessError(CrmErrorCode.INTAKE_POLICY_OWNER_INVALID.message, {
        code: CrmErrorCode.INTAKE_POLICY_OWNER_INVALID,
      })
    }
    if (effectiveOwnerId) {
      verifiedOwner = await this.userRepo.findOne({ where: { id: effectiveOwnerId } })
      const canAccess = verifiedOwner?.status && !verifiedOwner.isAi
        ? await this.canUserAccessSite(effectiveOwnerId, siteId)
        : false
      if (!canAccess) {
        throw businessError(CrmErrorCode.INTAKE_POLICY_OWNER_INVALID.message, {
          code: CrmErrorCode.INTAKE_POLICY_OWNER_INVALID,
        })
      }
    }

    // 校验 AI 跟单专员：必须存在、处于启用态且归属当前直通负责人（或当前操作主理人）
    if (dto.aiTriageEnabled && !effectiveWorkerId) {
      throw businessError(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.message, {
        code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID,
      })
    }
    if (effectiveWorkerId) {
      const targetWorkerOwnerId = effectiveOwnerId ?? userId
      if (!this.aiTriagePortRegistry?.hasPort()) {
        throw businessError(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.message, {
          code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID,
        })
      }
      const aiCheck = await this.aiTriagePortRegistry.inspectAiReadiness({
        ownerUserId: targetWorkerOwnerId,
        workerId: effectiveWorkerId,
      })
      const workerValid = aiCheck.workerValid ?? Boolean(aiCheck.workerName)
      if (!workerValid) {
        throw businessError(CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID.message, {
          code: CrmErrorCode.INTAKE_POLICY_AI_WORKER_INVALID,
        })
      }
    }

    existing ??= this.policyRepo.create({
      siteId,
      directAssignEnabled: false,
      directOwnerId: null,
      aiTriageEnabled: false,
      aiWorkerId: null,
      autoQuoteDraftEnabled: true,
      autoReceiptEnabled: false,
      autoReceiptSenderIdentityId: null,
      autoReceiptTemplateI18n: {},
    })

    existing.directAssignEnabled = dto.directAssignEnabled
    existing.directOwnerId = effectiveOwnerId
    existing.aiTriageEnabled = dto.aiTriageEnabled
    existing.aiWorkerId = effectiveWorkerId
    if (dto.autoQuoteDraftEnabled !== undefined)
      existing.autoQuoteDraftEnabled = dto.autoQuoteDraftEnabled
    if (dto.autoReceiptEnabled !== undefined)
      existing.autoReceiptEnabled = dto.autoReceiptEnabled
    if (dto.autoReceiptSenderIdentityId !== undefined)
      existing.autoReceiptSenderIdentityId = dto.autoReceiptSenderIdentityId ?? null
    if (dto.autoReceiptTemplateI18n !== undefined)
      existing.autoReceiptTemplateI18n = dto.autoReceiptTemplateI18n ?? {}

    const saved = await this.policyRepo.save(existing)
    return this.buildPolicyVo(site, saved, verifiedOwner, userId)
  }

  /**
   * 为当前登录主理人一键幂等创建/补齐「AI 外贸跟单专员」员工卡与内置跟单技能，
   * 并按需一键绑定至指定站点或全部可访问站点策略。
   */
  async bootstrapAiWorker(
    dto: BootstrapAiWorkerDto,
    userId: string,
  ): Promise<BootstrapAiWorkerResultVo> {
    const owner = await this.userRepo.findOne({ where: { id: userId } })
    if (!owner?.status || owner.isAi) {
      throw businessError(CrmErrorCode.INTAKE_POLICY_OWNER_INVALID.message, {
        code: CrmErrorCode.INTAKE_POLICY_OWNER_INVALID,
      })
    }

    if (!this.aiTriagePortRegistry?.hasPort()) {
      throw businessError('AI 员工模块尚未注册就绪，无法初始化跟单专员')
    }

    const bootstrapped = await this.aiTriagePortRegistry.bootstrapSalesCopilotWorker(userId)

    let targetSiteIds: string[] = []
    if (dto.siteIds && dto.siteIds.length > 0) {
      const uniqueSiteIds = [...new Set(dto.siteIds)]
      for (const sid of uniqueSiteIds)
        await this.siteScopeService.assertSiteAccess(userId, sid)
      const foundSites = await this.siteRepo.find({ where: { id: In(uniqueSiteIds) } })
      targetSiteIds = foundSites.map(s => s.id)
    }
    else if (dto.bindAllSites === true) {
      const accessibleSites = await this.loadAccessibleSites(userId)
      targetSiteIds = accessibleSites.map(s => s.id)
    }

    for (const siteId of targetSiteIds) {
      const existing = await this.policyRepo.findOne({ where: { siteId } })
      const policy = existing ?? this.policyRepo.create({
        siteId,
        directAssignEnabled: false,
        directOwnerId: userId,
        aiTriageEnabled: true,
        aiWorkerId: bootstrapped.workerId,
        autoQuoteDraftEnabled: true,
        autoReceiptEnabled: false,
        autoReceiptSenderIdentityId: null,
        autoReceiptTemplateI18n: {},
      })

      policy.aiWorkerId = bootstrapped.workerId
      if (dto.enableAiTriage !== false)
        policy.aiTriageEnabled = true
      if (dto.enableDirectAssign === true) {
        policy.directOwnerId = userId
        policy.directAssignEnabled = true
      }
      else {
        policy.directOwnerId ??= userId
      }

      await this.policyRepo.save(policy)
    }

    return {
      workerId: bootstrapped.workerId,
      workerName: bootstrapped.workerName,
      skillId: bootstrapped.skillId,
      grantedPermissions: bootstrapped.grantedPermissions,
      boundSiteIds: targetSiteIds,
    }
  }

  private async loadAccessibleSites(userId: string): Promise<CmsSiteEntity[]> {
    const scope = await this.siteScopeService.getScopeContext(userId)
    if (!scope.hasValidScope) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }

    if (scope.allowedSiteIds !== 'ALL' && scope.allowedSiteIds.length === 0)
      return []

    const allSites = await this.siteRepo.find({
      ...(scope.allowedSiteIds !== 'ALL' ? { where: { id: In(scope.allowedSiteIds) } } : {}),
      order: { createTime: 'ASC' },
    })

    return allSites.filter(site => site.status !== CMS_SITE_STATUS.DISABLED)
  }

  private async canUserAccessSite(targetUserId: string, siteId: string): Promise<boolean> {
    if (typeof this.siteScopeService.canAccessSite === 'function')
      return this.siteScopeService.canAccessSite(targetUserId, siteId)

    try {
      await this.siteScopeService.assertSiteAccess(targetUserId, siteId)
      return true
    }
    catch {
      return false
    }
  }

  private async buildPolicyVo(
    site: CmsSiteEntity,
    policy: CrmSiteIntakePolicyEntity | null,
    directOwner: UserEntity | null,
    currentUserId: string,
  ): Promise<SiteIntakePolicyVo> {
    // ① 站点与公开表单状态
    const siteReady = site.status === CMS_SITE_STATUS.ACTIVE && Boolean(site.publishedReleaseId)
    const siteMessage = siteReady
      ? '独立站已启用且线上发布快照生效中'
      : site.status !== CMS_SITE_STATUS.ACTIVE
        ? '独立站尚未处于启用已发布状态（ACTIVE）'
        : '独立站缺少线上生效发布快照'

    // ② 单人直通承接人状态
    const directAssignEnabled = policy?.directAssignEnabled === true
    const directOwnerId = policy?.directOwnerId ?? null
    const ownerActiveHuman = Boolean(directOwner?.status && !directOwner.isAi)
    const ownerHasAccess = directOwnerId && ownerActiveHuman
      ? await this.canUserAccessSite(directOwnerId, site.id)
      : false
    const directOwnerReady = directAssignEnabled && Boolean(directOwnerId) && ownerActiveHuman && ownerHasAccess
    const directOwnerStatus: 'ready' | 'optional_off' | 'blocked' = !directAssignEnabled
      ? 'optional_off'
      : directOwnerReady
        ? 'ready'
        : 'blocked'
    const directOwnerMessage = !directAssignEnabled
      ? '未开启单人直通（新询盘按常规团队分单规则流转）'
      : directOwnerReady
        ? `新询盘直通归属「${directOwner?.nickname ?? directOwner?.username ?? '主理人'}」已接单`
        : '直通默认负责人未配置、已停用或缺少该站权限'

    // ③ 品牌邮箱收发链路状态
    const mailCheck = this.mailPortRegistry
      ? await this.mailPortRegistry.inspectSiteMailReadiness(site.id)
      : {
          ready: false,
          routeBound: false,
          mailboxHealthy: false,
          defaultSenderReady: false,
          senderEmail: null,
          reason: '邮件中心端口未装配',
        }
    const brandMailReady = mailCheck.ready
    const brandMailMessage = brandMailReady
      ? `品牌邮箱已就绪（默认发信：${mailCheck.senderEmail ?? '已验证'}）`
      : (mailCheck.reason ?? '站点品牌邮箱收发路由尚未就绪')

    // ④ AI 跟单专员装配状态
    const aiTriageEnabled = policy?.aiTriageEnabled === true
    const aiWorkerId = policy?.aiWorkerId ?? null
    const aiCheck = this.aiTriagePortRegistry
      ? await this.aiTriagePortRegistry.inspectAiReadiness({
          ownerUserId: directOwnerId ?? currentUserId,
          workerId: aiWorkerId,
        })
      : {
          providerReady: false,
          workerValid: false,
          workerReady: false,
          workerName: null,
          missingPermissions: [],
          reason: 'AI 员工端口未装配',
        }
    const aiWorkerReady = aiTriageEnabled && Boolean(aiWorkerId) && aiCheck.providerReady && aiCheck.workerReady
    const aiWorkerStatus: 'ready' | 'optional_off' | 'blocked' = !aiTriageEnabled
      ? 'optional_off'
      : aiWorkerReady
        ? 'ready'
        : 'blocked'
    const aiWorkerMessage = !aiTriageEnabled
      ? (aiCheck.workerName
          ? `已绑定「${aiCheck.workerName}」，尚未开启新询盘自动预审开关`
          : '未开启新询盘 AI 自动预审')
      : aiWorkerReady
        ? `已装配「${aiCheck.workerName ?? 'AI 外贸跟单专员'}」并就绪`
        : (aiCheck.reason ?? 'AI 跟单专员或大模型配置未就绪')

    const readiness: SiteIntakeReadinessVo = {
      siteReady,
      directOwnerReady,
      brandMailReady,
      aiWorkerReady,
      allReady: siteReady && directOwnerReady && brandMailReady && aiWorkerReady,
      pillars: {
        site: {
          ready: siteReady,
          status: siteReady ? 'ready' : 'blocked',
          message: siteMessage,
        },
        directOwner: {
          ready: directOwnerReady,
          status: directOwnerStatus,
          message: directOwnerMessage,
        },
        brandMail: {
          ready: brandMailReady,
          status: brandMailReady ? 'ready' : 'blocked',
          message: brandMailMessage,
          routeBound: mailCheck.routeBound,
          mailboxHealthy: mailCheck.mailboxHealthy,
          defaultSenderReady: mailCheck.defaultSenderReady,
          senderEmail: mailCheck.senderEmail ?? null,
        },
        aiWorker: {
          ready: aiWorkerReady,
          status: aiWorkerStatus,
          message: aiWorkerMessage,
          providerReady: aiCheck.providerReady,
          workerName: aiCheck.workerName ?? null,
          missingPermissions: aiCheck.missingPermissions,
        },
      },
    }

    return {
      siteId: site.id,
      siteCode: site.code,
      siteName: site.name,
      siteStatus: site.status,
      publishedReleaseId: site.publishedReleaseId,
      directAssignEnabled,
      directOwnerId,
      directOwnerName: directOwner ? (directOwner.nickname || directOwner.username) : null,
      aiTriageEnabled,
      aiWorkerId,
      aiWorkerName: aiCheck.workerName ?? null,
      autoQuoteDraftEnabled: policy?.autoQuoteDraftEnabled ?? true,
      autoReceiptEnabled: policy?.autoReceiptEnabled ?? false,
      autoReceiptSenderIdentityId: policy?.autoReceiptSenderIdentityId ?? null,
      autoReceiptTemplateI18n: policy?.autoReceiptTemplateI18n ?? {},
      readiness,
    }
  }
}
