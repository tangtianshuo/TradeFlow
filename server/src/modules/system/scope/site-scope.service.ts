/*
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 站点/团队/负责人数据范围判定服务（PL-02）：统一计算有效数据范围并严格执行 fail-closed 越权拦截
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { EntityManager, Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import { DeptEntity } from '../entities/dept.entity'
import { RoleEntity } from '../entities/role.entity'
import { UserRoleEntity } from '../entities/user-role.entity'
import { UserSiteScopeEntity } from '../entities/user-site-scope.entity'
import { UserEntity } from '../entities/user.entity'
import { SystemErrorCode } from '../error-codes'
import {
  DATA_SCOPE_ALL,
  DATA_SCOPE_SELF,
  DATA_SCOPE_SITE,
  DATA_SCOPE_TEAM,
  SUPER_ADMIN_ROLE_CODE,
} from '../system.constants'
import type { DataScope } from '../system.constants'

export interface DataScopeContext {
  userId: string
  isAllScope: boolean
  hasValidScope: boolean
  effectiveScope: DataScope
  allowedSiteIds: string[] | 'ALL'
  teamUserIds: string[] | 'ALL'
  hasExplicitSiteRestriction: boolean
}

export interface ScopedResource {
  siteId?: string | null
  ownerId?: string | null
  creatorId?: string | null
}

@Injectable()
export class SiteScopeService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(DeptEntity)
    private readonly deptRepository: Repository<DeptEntity>,
    @InjectRepository(UserSiteScopeEntity)
    private readonly userSiteScopeRepository: Repository<UserSiteScopeEntity>,
  ) {}

  /** 计算当前用户的实时数据范围上下文（无启用角色或异常配置一律 fail-closed） */
  async getScopeContext(userId: string, manager?: EntityManager): Promise<DataScopeContext> {
    // 在已有的事务连接上核验权限，避免持有订单锁时再从连接池申请连接。
    if (manager) {
      const transactional = new SiteScopeService(
        manager.getRepository(UserEntity),
        manager.getRepository(UserRoleEntity),
        manager.getRepository(RoleEntity),
        manager.getRepository(DeptEntity),
        manager.getRepository(UserSiteScopeEntity),
      )
      return transactional.getScopeContext(userId)
    }
    const user = await this.userRepository.findOne({ where: { id: userId } })
    if (!user?.status)
      return this.buildDeniedContext(userId)

    const userRoles = await this.userRoleRepository.find({ where: { userId } })
    if (userRoles.length === 0)
      return this.buildDeniedContext(userId)

    const roles = await this.roleRepository.find({
      where: { id: In(userRoles.map(relation => relation.roleId)), status: true },
    })
    if (roles.length === 0)
      return this.buildDeniedContext(userId)

    if (roles.some(role => role.code === SUPER_ADMIN_ROLE_CODE || role.dataScope === DATA_SCOPE_ALL)) {
      return {
        userId,
        isAllScope: true,
        hasValidScope: true,
        effectiveScope: DATA_SCOPE_ALL,
        allowedSiteIds: 'ALL',
        teamUserIds: 'ALL',
        hasExplicitSiteRestriction: false,
      }
    }

    const validScopes = roles
      .map(role => role.dataScope)
      .filter((scope): scope is DataScope =>
        scope === DATA_SCOPE_SITE || scope === DATA_SCOPE_TEAM || scope === DATA_SCOPE_SELF,
      )
    if (validScopes.length === 0)
      return this.buildDeniedContext(userId)

    const effectiveScope = Math.min(...validScopes) as DataScope
    const siteScopes = await this.userSiteScopeRepository.find({ where: { userId } })
    const allowedSiteIds = [...new Set(siteScopes.map(scope => scope.siteId))]
    const hasExplicitSiteRestriction = validScopes.includes(DATA_SCOPE_SITE) || allowedSiteIds.length > 0

    const teamUserIds = effectiveScope === DATA_SCOPE_TEAM
      ? await this.resolveTeamUserIds(userId, user.deptId)
      : [userId]

    return {
      userId,
      isAllScope: false,
      hasValidScope: true,
      effectiveScope,
      allowedSiteIds,
      teamUserIds,
      hasExplicitSiteRestriction,
    }
  }

  /** 判断用户是否有权访问指定站点（fail-closed） */
  async canAccessSite(userId: string, siteId: string): Promise<boolean> {
    if (!siteId)
      return false
    const ctx = await this.getScopeContext(userId)
    if (!ctx.hasValidScope)
      return false
    if (ctx.isAllScope || ctx.allowedSiteIds === 'ALL')
      return true
    return ctx.allowedSiteIds.includes(siteId)
  }

  /** 断言用户有权访问指定站点，无权时抛 403 SCOPE_SITE_FORBIDDEN */
  async assertSiteAccess(userId: string, siteId: string): Promise<void> {
    const allowed = await this.canAccessSite(userId, siteId)
    if (!allowed) {
      throw businessError(SystemErrorCode.SCOPE_SITE_FORBIDDEN.message, {
        status: 403,
        code: SystemErrorCode.SCOPE_SITE_FORBIDDEN,
      })
    }
  }

  /** 断言用户有权访问指定业务记录，越权时抛 403 SCOPE_RECORD_FORBIDDEN */
  async assertRecordAccess(userId: string, resource: ScopedResource, manager?: EntityManager): Promise<void> {
    const ctx = await this.getScopeContext(userId, manager)
    if (!ctx.hasValidScope)
      throw this.recordForbiddenError()

    if (ctx.isAllScope)
      return

    if (ctx.effectiveScope === DATA_SCOPE_SITE) {
      if (!resource.siteId || (ctx.allowedSiteIds !== 'ALL' && !ctx.allowedSiteIds.includes(resource.siteId)))
        throw this.recordForbiddenError()
      return
    }

    if (ctx.effectiveScope === DATA_SCOPE_TEAM) {
      const owner = resource.ownerId ?? resource.creatorId
      if (!owner || (ctx.teamUserIds !== 'ALL' && !ctx.teamUserIds.includes(owner)))
        throw this.recordForbiddenError()
      if (ctx.hasExplicitSiteRestriction && resource.siteId) {
        if (ctx.allowedSiteIds !== 'ALL' && !ctx.allowedSiteIds.includes(resource.siteId))
          throw this.recordForbiddenError()
      }
      return
    }

    if (ctx.effectiveScope === DATA_SCOPE_SELF) {
      const owner = resource.ownerId ?? resource.creatorId
      if (!owner || owner !== userId)
        throw this.recordForbiddenError()
      if (ctx.hasExplicitSiteRestriction && resource.siteId && ctx.allowedSiteIds !== 'ALL' && !ctx.allowedSiteIds.includes(resource.siteId))
        throw this.recordForbiddenError()
      return
    }

    throw this.recordForbiddenError()
  }

  /** 递归收集当前部门及全部子部门的成员 ID（含自身；未挂部门收敛为仅自身） */
  private async resolveTeamUserIds(userId: string, rootDeptId: string | null): Promise<string[]> {
    if (!rootDeptId)
      return [userId]

    const allDepts = await this.deptRepository.find()
    const childrenMap = new Map<string, string[]>()
    for (const dept of allDepts) {
      if (!dept.parentId)
        continue
      const children = childrenMap.get(dept.parentId) ?? []
      children.push(dept.id)
      childrenMap.set(dept.parentId, children)
    }

    const deptIds = new Set<string>()
    const queue: string[] = [rootDeptId]
    while (queue.length > 0) {
      const current = queue.shift()!
      if (deptIds.has(current))
        continue
      deptIds.add(current)
      const children = childrenMap.get(current)
      if (children)
        queue.push(...children)
    }

    const members = await this.userRepository.find({ where: { deptId: In([...deptIds]) } })
    return [...new Set([userId, ...members.map(member => member.id)])]
  }

  private buildDeniedContext(userId: string): DataScopeContext {
    return {
      userId,
      isAllScope: false,
      hasValidScope: false,
      effectiveScope: DATA_SCOPE_SELF,
      allowedSiteIds: [],
      teamUserIds: [],
      hasExplicitSiteRestriction: false,
    }
  }

  private recordForbiddenError() {
    return businessError(SystemErrorCode.SCOPE_RECORD_FORBIDDEN.message, {
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN,
    })
  }
}
