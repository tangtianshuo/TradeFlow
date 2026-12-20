import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { DataSource, EntityManager, Repository } from 'typeorm'

import { AiWorkerService } from './worker.service'
import { RolePermissionEntity } from '../../system/entities/role-permission.entity'
import { RoleEntity } from '../../system/entities/role.entity'
import { UserRoleEntity } from '../../system/entities/user-role.entity'
import { UserEntity } from '../../system/entities/user.entity'
import type { PermissionService } from '../../system/permission.service'
import type { PermissionRegistry } from '../../system/permissions'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'

const OWNER_ID = '00000000-0000-4000-8000-000000004001'
const WORKER_ID = '00000000-0000-4000-8000-000000004011'
const USER_ID = '00000000-0000-4000-8000-000000004012'
const ROLE_ID = '00000000-0000-4000-8000-000000004013'

function buildWorker(overrides: Partial<AiWorkerEntity> = {}): AiWorkerEntity {
  const worker = new AiWorkerEntity()
  worker.id = WORKER_ID
  worker.name = '询盘分诊员'
  worker.roleDesc = '处理新询盘起草回复'
  worker.ownerUserId = OWNER_ID
  worker.userId = USER_ID
  worker.roleId = ROLE_ID
  worker.modelProviderId = null
  worker.monthlyBudget = null
  worker.status = true
  Object.assign(worker, overrides)
  return worker
}

describe('AiWorkerService（授权同化与生命周期）', () => {
  let service: AiWorkerService
  let savedUser: Partial<UserEntity> | null
  let createdRole: Partial<RoleEntity> | null
  let inProgressCount: number
  let ownerEnabled: boolean
  let serviceAccount: Partial<UserEntity> | null
  let rolePermissionInsert: jest.Mock<() => Promise<unknown>>

  beforeEach(() => {
    savedUser = null
    createdRole = null
    inProgressCount = 0
    ownerEnabled = true
    serviceAccount = null
    rolePermissionInsert = jest.fn(() => Promise.resolve({}))

    const workerRepo = {
      findOne: jest.fn(() => Promise.resolve(buildWorker())),
      save: jest.fn((entity: AiWorkerEntity) => Promise.resolve(entity)),
      softRemove: jest.fn((entity: AiWorkerEntity) => Promise.resolve(entity)),
    } as unknown as Repository<AiWorkerEntity>
    const taskRepo = {
      count: jest.fn(() => Promise.resolve(inProgressCount)),
    } as unknown as Repository<AiTaskEntity>
    const userRepo = {
      findOne: jest.fn((criteria: { where: { id: string } }) => {
        if (criteria.where.id === OWNER_ID) {
          return Promise.resolve({
            id: OWNER_ID, username: 'owner', nickname: '主人', status: ownerEnabled, isAi: false,
          } as UserEntity)
        }
        if (criteria.where.id === USER_ID) {
          return Promise.resolve({ id: USER_ID, username: 'ai_x', nickname: '询盘分诊员', status: true } as UserEntity)
        }
        return Promise.resolve(null)
      }),
      find: jest.fn(() => Promise.resolve([] as UserEntity[])),
      save: jest.fn((entity: Partial<UserEntity>) => {
        savedUser = entity
        return Promise.resolve(entity as UserEntity)
      }),
    } as unknown as Repository<UserEntity>
    const roleRepo = {
      findOne: jest.fn(() => Promise.resolve(null)),
      save: jest.fn((entity: Partial<RoleEntity>) => {
        createdRole = entity
        return Promise.resolve(entity as RoleEntity)
      }),
      softRemove: jest.fn((entity: Partial<RoleEntity>) => Promise.resolve(entity as RoleEntity)),
    } as unknown as Repository<RoleEntity>
    const rolePermissionRepo = {
      find: jest.fn(() => Promise.resolve([] as RolePermissionEntity[])),
      insert: rolePermissionInsert,
      delete: jest.fn(() => Promise.resolve({})),
    } as unknown as Repository<RolePermissionEntity>
    const userRoleRepo = {
      save: jest.fn((entity: Partial<UserRoleEntity>) => Promise.resolve(entity as UserRoleEntity)),
    } as unknown as Repository<UserRoleEntity>

    // 事务桩：捕获建号事务内写入的服务账号与角色
    const transactionRepos = new Map<unknown, object>([
      [UserEntity, {
        save: jest.fn((entity: Partial<UserEntity>) => {
          serviceAccount = entity
          return Promise.resolve({ ...entity, id: USER_ID })
        }),
        create: (entity: Partial<UserEntity>) => ({ ...entity }) as UserEntity,
      }],
      [RoleEntity, {
        save: jest.fn((entity: Partial<RoleEntity>) => {
          createdRole = entity
          return Promise.resolve({ ...entity, id: ROLE_ID })
        }),
        create: (entity: Partial<RoleEntity>) => ({ ...entity }) as RoleEntity,
      }],
      [RolePermissionEntity, {
        insert: rolePermissionInsert,
        find: jest.fn(() => Promise.resolve([] as RolePermissionEntity[])),
        delete: jest.fn(() => Promise.resolve({})),
      }],
      [UserRoleEntity, {
        save: jest.fn((entity: Partial<UserRoleEntity>) => Promise.resolve(entity)),
        create: (entity: Partial<UserRoleEntity>) => ({ ...entity }) as UserRoleEntity,
      }],
      [AiWorkerEntity, {
        save: jest.fn((entity: Partial<AiWorkerEntity>) => Promise.resolve({ ...entity, id: WORKER_ID })),
        create: (entity: Partial<AiWorkerEntity>) => ({ ...entity }) as AiWorkerEntity,
      }],
    ])
    const dataSource = {
      transaction: async <T>(work: (manager: EntityManager) => Promise<T>): Promise<T> =>
        work({
          getRepository: (target: unknown) => {
            const repo = transactionRepos.get(target)
            if (!repo)
              throw new Error(`事务桩未注册该实体的仓储：${String((target as { name?: string })?.name ?? target)}`)
            return repo
          },
        } as unknown as EntityManager),
    } as unknown as DataSource

    const permissionService = {
      getUserPermissionCodes: jest.fn(() => Promise.resolve(['ai:worker:query', 'ai:task:query'])),
    } as unknown as PermissionService
    const permissionRegistry = {
      contains: jest.fn((code: string) => code.startsWith('ai:')),
    } as unknown as PermissionRegistry

    service = new AiWorkerService(
      workerRepo,
      taskRepo,
      userRepo,
      roleRepo,
      rolePermissionRepo,
      userRoleRepo,
      permissionService,
      permissionRegistry,
      dataSource,
    )
  })

  it('授权含主人没有的权限点时应拒绝（delegation 上限）', async () => {
    await expect(service.grant(WORKER_ID, { permissionCodes: ['ai:task:create'] })).rejects.toMatchObject({
      code: AiErrorCode.WORKER_GRANT_EXCEED_OWNER.code,
    })
  })

  it('授权含未登记权限串时应拒绝（写入侧登记校验）', async () => {
    await expect(service.grant(WORKER_ID, { permissionCodes: ['fake:domain:action'] })).rejects.toMatchObject({
      code: AiErrorCode.WORKER_GRANT_EXCEED_OWNER.code,
    })
  })

  it('创建员工应联动建 is_ai 服务账号、专属角色与授权绑定', async () => {
    const id = await service.create({
      name: '跟单员',
      ownerUserId: OWNER_ID,
      permissionCodes: ['ai:worker:query'],
    })
    expect(id).toBeTruthy()
    expect(serviceAccount?.isAi).toBe(true)
    expect(serviceAccount?.username).toMatch(/^ai_/)
    expect(createdRole?.code).toMatch(/^ai_worker:/)
    expect(rolePermissionInsert).toHaveBeenCalled()
  })

  it('存在进行中任务时应拒绝删除', async () => {
    inProgressCount = 1
    await expect(service.remove(WORKER_ID)).rejects.toMatchObject({
      code: AiErrorCode.WORKER_TASK_IN_PROGRESS.code,
    })
  })

  it('停用员工应联动停用服务账号（令牌即时失效语义）', async () => {
    await service.update(WORKER_ID, { name: '询盘分诊员', status: false })
    expect(savedUser?.status).toBe(false)
  })

  it('主人已停用时应拒绝创建员工卡', async () => {
    ownerEnabled = false
    await expect(service.create({
      name: '跟单员',
      ownerUserId: OWNER_ID,
      permissionCodes: ['ai:worker:query'],
    })).rejects.toMatchObject({ code: AiErrorCode.WORKER_OWNER_INVALID.code })
  })
})
