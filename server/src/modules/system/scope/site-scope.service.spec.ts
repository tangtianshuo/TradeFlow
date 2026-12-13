import { describe, expect, it, jest } from '@jest/globals'

import type { DeptEntity } from '../entities/dept.entity'
import type { RoleEntity } from '../entities/role.entity'
import type { UserRoleEntity } from '../entities/user-role.entity'
import type { UserSiteScopeEntity } from '../entities/user-site-scope.entity'
import type { UserEntity } from '../entities/user.entity'
import { SystemErrorCode } from '../error-codes'
import {
  DATA_SCOPE_ALL,
  DATA_SCOPE_SELF,
  DATA_SCOPE_SITE,
  DATA_SCOPE_TEAM,
  SUPER_ADMIN_ROLE_CODE,
} from '../system.constants'
import { SiteScopeService } from './site-scope.service'

function makeService(options: {
  users?: (Partial<UserEntity> & { id: string })[]
  userRoles?: Partial<UserRoleEntity>[]
  roles?: (Partial<RoleEntity> & { id: string })[]
  depts?: (Partial<DeptEntity> & { id: string })[]
  siteScopes?: Partial<UserSiteScopeEntity>[]
} = {}) {
  const users = options.users ?? []
  const userRoles = options.userRoles ?? []
  const roles = options.roles ?? []
  const depts = options.depts ?? []
  const siteScopes = options.siteScopes ?? []

  const userRepository = {
    findOne: jest.fn(({ where }: { where: { id?: string } }) =>
      Promise.resolve(users.find(u => u.id === where.id) ?? null),
    ),
    find: jest.fn(({ where }: { where?: { deptId?: { value?: string[] } } } = {}) => {
      const deptIds = where?.deptId?.value
      if (!deptIds)
        return Promise.resolve(users)
      return Promise.resolve(users.filter(u => u.deptId && deptIds.includes(u.deptId)))
    }),
  }

  const userRoleRepository = {
    find: jest.fn(({ where }: { where: { userId: string } }) =>
      Promise.resolve(userRoles.filter(r => r.userId === where.userId)),
    ),
  }

  const roleRepository = {
    find: jest.fn(({ where }: { where?: { id?: { value?: string[] }, status?: boolean } } = {}) => {
      const ids = where?.id?.value
      return Promise.resolve(
        roles.filter((r) => {
          if (ids && !ids.includes(r.id))
            return false
          if (where?.status !== undefined && r.status !== where.status)
            return false
          return true
        }),
      )
    }),
  }

  const deptRepository = {
    find: jest.fn(() => Promise.resolve(depts)),
  }

  const userSiteScopeRepository = {
    find: jest.fn(({ where }: { where: { userId: string } }) =>
      Promise.resolve(siteScopes.filter(s => s.userId === where.userId)),
    ),
  }

  const service = new SiteScopeService(
    userRepository as never,
    userRoleRepository as never,
    roleRepository as never,
    deptRepository as never,
    userSiteScopeRepository as never,
  )

  return { service }
}

describe('SiteScopeService 数据范围判定与 fail-closed 契约', () => {
  it('用户不存在或已停用时应 fail-closed 拒绝所有站点与记录（即使本人拥有该记录）', async () => {
    const { service } = makeService({
      users: [{ id: 'u1', status: false, deptId: 'd1' }],
      userRoles: [{ userId: 'u1', roleId: 'r1' }],
      roles: [{ id: 'r1', code: 'boss', dataScope: DATA_SCOPE_ALL, status: true }],
    })

    const ctx = await service.getScopeContext('u1')
    expect(ctx.hasValidScope).toBe(false)
    expect(ctx.allowedSiteIds).toEqual([])
    expect(ctx.teamUserIds).toEqual([])
    expect(await service.canAccessSite('u1', 'site-1')).toBe(false)
    await expect(service.assertSiteAccess('u1', 'site-1')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
    await expect(service.assertRecordAccess('u1', { ownerId: 'u1', siteId: 'site-1' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })

  it('无启用角色或 dataScope 越界时应 fail-closed', async () => {
    const noRoles = makeService({
      users: [{ id: 'u1', status: true, deptId: null }],
    })
    expect((await noRoles.service.getScopeContext('u1')).hasValidScope).toBe(false)
    await expect(noRoles.service.assertRecordAccess('u1', { ownerId: 'u1' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })

    const invalidScope = makeService({
      users: [{ id: 'u1', status: true, deptId: null }],
      userRoles: [{ userId: 'u1', roleId: 'r1' }],
      roles: [{ id: 'r1', code: 'weird', dataScope: 99, status: true }],
    })
    expect((await invalidScope.service.getScopeContext('u1')).hasValidScope).toBe(false)
    await expect(invalidScope.service.assertSiteAccess('u1', 'site-1')).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_SITE_FORBIDDEN.code,
    })
  })

  it('super_admin 或 dataScope=0 应返回全局放行上下文', async () => {
    const { service } = makeService({
      users: [{ id: 'u1', status: true, deptId: null }],
      userRoles: [{ userId: 'u1', roleId: 'r1' }],
      roles: [{ id: 'r1', code: SUPER_ADMIN_ROLE_CODE, dataScope: DATA_SCOPE_SELF, status: true }],
    })

    const ctx = await service.getScopeContext('u1')
    expect(ctx).toMatchObject({
      isAllScope: true,
      hasValidScope: true,
      effectiveScope: DATA_SCOPE_ALL,
      allowedSiteIds: 'ALL',
      teamUserIds: 'ALL',
    })
    expect(await service.canAccessSite('u1', 'any-site')).toBe(true)
    await expect(service.assertSiteAccess('u1', 'any-site')).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('u1', { siteId: null, ownerId: 'other' })).resolves.toBeUndefined()
  })

  it('多角色应取最宽权限（min(dataScope)），但停用角色被剔除', async () => {
    const { service } = makeService({
      users: [{ id: 'u1', status: true, deptId: 'd1' }],
      userRoles: [
        { userId: 'u1', roleId: 'r-disabled-all' },
        { userId: 'u1', roleId: 'r-site' },
        { userId: 'u1', roleId: 'r-self' },
      ],
      roles: [
        { id: 'r-disabled-all', code: 'boss', dataScope: DATA_SCOPE_ALL, status: false },
        { id: 'r-site', code: 'site_ops', dataScope: DATA_SCOPE_SITE, status: true },
        { id: 'r-self', code: 'sales_rep', dataScope: DATA_SCOPE_SELF, status: true },
      ],
      siteScopes: [{ userId: 'u1', siteId: 'site-a' }],
    })

    const ctx = await service.getScopeContext('u1')
    expect(ctx.effectiveScope).toBe(DATA_SCOPE_SITE)
    expect(ctx.allowedSiteIds).toEqual(['site-a'])
    expect(ctx.hasExplicitSiteRestriction).toBe(true)
  })

  it('按站点范围（dataScope=1）未分配站点时 allowedSiteIds 为空，禁止视为全部站点', async () => {
    const { service } = makeService({
      users: [{ id: 'u1', status: true, deptId: null }],
      userRoles: [{ userId: 'u1', roleId: 'r1' }],
      roles: [{ id: 'r1', code: 'site_ops', dataScope: DATA_SCOPE_SITE, status: true }],
    })

    const ctx = await service.getScopeContext('u1')
    expect(ctx.allowedSiteIds).toEqual([])
    expect(await service.canAccessSite('u1', 'site-1')).toBe(false)
    await expect(service.assertRecordAccess('u1', { siteId: null, ownerId: 'u1' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })

  it('按团队范围（dataScope=2）应递归收集子部门成员并防范部门树成环', async () => {
    const { service } = makeService({
      users: [
        { id: 'mgr', status: true, deptId: 'd-sales' },
        { id: 'rep1', status: true, deptId: 'd-team-a' },
        { id: 'rep2', status: true, deptId: 'd-team-a-sub' },
        { id: 'outsider', status: true, deptId: 'd-other' },
      ],
      userRoles: [{ userId: 'mgr', roleId: 'r-mgr' }],
      roles: [{ id: 'r-mgr', code: 'sales_manager', dataScope: DATA_SCOPE_TEAM, status: true }],
      depts: [
        { id: 'd-sales', parentId: 'd-other' },
        { id: 'd-team-a', parentId: 'd-sales' },
        // 构造子孙回指以验证防环安全
        { id: 'd-team-a-sub', parentId: 'd-team-a' },
        { id: 'd-other', parentId: null },
      ],
    })

    const ctx = await service.getScopeContext('mgr')
    expect(ctx.effectiveScope).toBe(DATA_SCOPE_TEAM)
    expect(new Set(ctx.teamUserIds)).toEqual(new Set(['mgr', 'rep1', 'rep2']))

    await expect(service.assertRecordAccess('mgr', { ownerId: 'rep2' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('mgr', { creatorId: 'rep1' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('mgr', { ownerId: 'outsider' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })

  it('按团队范围但未挂部门（deptId=null）时仅收敛为本人，绝不放大到全公司', async () => {
    const { service } = makeService({
      users: [
        { id: 'mgr', status: true, deptId: null },
        { id: 'other', status: true, deptId: null },
      ],
      userRoles: [{ userId: 'mgr', roleId: 'r-mgr' }],
      roles: [{ id: 'r-mgr', code: 'sales_manager', dataScope: DATA_SCOPE_TEAM, status: true }],
    })

    const ctx = await service.getScopeContext('mgr')
    expect(ctx.teamUserIds).toEqual(['mgr'])
    await expect(service.assertRecordAccess('mgr', { ownerId: 'other' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })

  it('按团队范围且配置了显式站点限制时，若记录带 siteId 则须同时满足站点边界', async () => {
    const { service } = makeService({
      users: [
        { id: 'mgr', status: true, deptId: 'd1' },
        { id: 'rep1', status: true, deptId: 'd1' },
      ],
      userRoles: [{ userId: 'mgr', roleId: 'r-mgr' }],
      roles: [{ id: 'r-mgr', code: 'sales_manager', dataScope: DATA_SCOPE_TEAM, status: true }],
      depts: [{ id: 'd1', parentId: null }],
      siteScopes: [{ userId: 'mgr', siteId: 'site-1' }],
    })

    await expect(service.assertRecordAccess('mgr', { ownerId: 'rep1', siteId: 'site-1' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('mgr', { ownerId: 'rep1', siteId: 'site-2' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })

  it('本人负责的记录仍受已配置的站点范围限制', async () => {
    const { service } = makeService({
      users: [{ id: 'rep', status: true }],
      userRoles: [{ userId: 'rep', roleId: 'r-rep' }],
      roles: [{ id: 'r-rep', code: 'sales_rep', dataScope: DATA_SCOPE_SELF, status: true }],
      siteScopes: [{ userId: 'rep', siteId: 'a' }],
    })
    await expect(service.assertRecordAccess('rep', { ownerId: 'rep', siteId: 'a' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('rep', { ownerId: 'rep', siteId: 'b' })).rejects.toMatchObject({ status: 403 })
  })

  it('仅本人范围（dataScope=3）仅放行本人负责或创建的记录', async () => {
    const { service } = makeService({
      users: [{ id: 'rep', status: true, deptId: 'd1' }],
      userRoles: [{ userId: 'rep', roleId: 'r-rep' }],
      roles: [{ id: 'r-rep', code: 'sales_rep', dataScope: DATA_SCOPE_SELF, status: true }],
    })

    await expect(service.assertRecordAccess('rep', { ownerId: 'rep' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('rep', { creatorId: 'rep' })).resolves.toBeUndefined()
    await expect(service.assertRecordAccess('rep', { ownerId: 'other' })).rejects.toMatchObject({
      status: 403,
      code: SystemErrorCode.SCOPE_RECORD_FORBIDDEN.code,
    })
  })
})
