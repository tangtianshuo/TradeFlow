import { describe, expect, it, jest } from '@jest/globals'

import type { RoleEntity } from '../entities/role.entity'
import { SystemErrorCode } from '../error-codes'
import { PermissionRegistry } from '../permissions'
import {
  DATA_SCOPE_ALL,
  DATA_SCOPE_SELF,
  DATA_SCOPE_SITE,
  ROLE_FINANCE_CODE,
  ROLE_FINANCE_ID,
  SUPER_ADMIN_ROLE_CODE,
  SUPER_ADMIN_ROLE_ID,
} from '../system.constants'
import { RoleService } from './role.service'

function makeService(roles: (Partial<RoleEntity> & { id: string, code: string })[] = []) {
  const saved: Partial<RoleEntity>[] = []
  const roleRepository = {
    findOne: jest.fn(({ where }: { where: { id?: string, code?: string } }) =>
      Promise.resolve(
        roles.find(r => (where.id ? r.id === where.id : r.code === where.code)) ?? null,
      ),
    ),
    create: jest.fn((data: Partial<RoleEntity>) => ({ ...data })),
    save: jest.fn((entity: Partial<RoleEntity>) => {
      saved.push(entity)
      return Promise.resolve({ ...entity, id: entity.id ?? 'new-role-id' })
    }),
    softRemove: jest.fn(() => Promise.resolve()),
    find: jest.fn(() => Promise.resolve(roles)),
    findAndCount: jest.fn(() => Promise.resolve([roles, roles.length])),
  }
  const rolePermissionRepository = {
    find: jest.fn(() => Promise.resolve([])),
    delete: jest.fn(() => Promise.resolve()),
    insert: jest.fn(() => Promise.resolve()),
  }
  const userRoleRepository = {
    delete: jest.fn(() => Promise.resolve()),
  }
  const service = new RoleService(
    roleRepository as never,
    rolePermissionRepository as never,
    userRoleRepository as never,
    new PermissionRegistry(),
  )
  return { service, saved, rolePermissionRepository }
}

describe('RoleService 数据范围与内置角色保护', () => {
  it('创建角色未指定 dataScope 时默认取最小权限 3（仅本人）', async () => {
    const { service, saved } = makeService()
    await service.create({ name: '自定义专员', code: 'custom-role' })
    expect(saved[0].dataScope).toBe(DATA_SCOPE_SELF)
  })

  it('创建角色禁止复用内置角色编码（含 P0 业务角色）', async () => {
    const { service } = makeService()
    await expect(service.create({ name: '伪造财务', code: ROLE_FINANCE_CODE })).rejects.toMatchObject({
      code: SystemErrorCode.ROLE_CODE_DUPLICATE.code,
    })
  })

  it('super_admin 禁止更新、删除与分配权限', async () => {
    const { service } = makeService([
      { id: SUPER_ADMIN_ROLE_ID, code: SUPER_ADMIN_ROLE_CODE, name: '超级管理员', dataScope: DATA_SCOPE_ALL, status: true },
    ])

    await expect(service.update({ id: SUPER_ADMIN_ROLE_ID, name: '改名', status: true })).rejects.toMatchObject({
      code: SystemErrorCode.ROLE_BUILTIN_FORBIDDEN.code,
    })
    await expect(service.remove(SUPER_ADMIN_ROLE_ID)).rejects.toMatchObject({
      code: SystemErrorCode.ROLE_BUILTIN_FORBIDDEN.code,
    })
    await expect(service.assignPermissions(SUPER_ADMIN_ROLE_ID, ['system:user:query'])).rejects.toMatchObject({
      code: SystemErrorCode.ROLE_BUILTIN_FORBIDDEN.code,
    })
  })

  it('P0 预置业务角色允许调整 dataScope 与分配权限，但禁止删除', async () => {
    const { service, saved, rolePermissionRepository } = makeService([
      { id: ROLE_FINANCE_ID, code: ROLE_FINANCE_CODE, name: '财务', dataScope: DATA_SCOPE_SITE, status: true },
    ])

    await service.update({ id: ROLE_FINANCE_ID, name: '财务', status: true, dataScope: DATA_SCOPE_ALL })
    expect(saved[0].dataScope).toBe(DATA_SCOPE_ALL)

    await service.assignPermissions(ROLE_FINANCE_ID, ['system:user:query'])
    expect(rolePermissionRepository.insert).toHaveBeenCalled()

    await expect(service.remove(ROLE_FINANCE_ID)).rejects.toMatchObject({
      code: SystemErrorCode.ROLE_BUILTIN_FORBIDDEN.code,
    })
  })
})
