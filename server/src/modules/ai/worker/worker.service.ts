/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工卡服务：分页检索、创建（联动建 is_ai 服务账号与专属角色）、编辑、授权与软删
 *
 * 身份同化设计（docs/AI员工/AI员工整体方案设计.md 决策 1）：
 * 每个员工卡联动创建 system_users 服务账号（is_ai=true，禁止登录）与专属角色
 * （code=ai_worker:<username>），授权点经 system_role_permission 绑定，权限校验链零改动；
 * 授权必须为主人权限的子集（delegation），主人禁用则员工不可派单。
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import * as bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import type { EntityManager, Repository } from 'typeorm'
import { In } from 'typeorm'
import { DataSource } from 'typeorm'

import type {
  WorkerCreateDto,
  WorkerDetailVo,
  WorkerGrantDto,
  WorkerPageDto,
  WorkerUpdateDto,
  WorkerVo,
} from './dto/worker.dto'
import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { RolePermissionEntity } from '../../system/entities/role-permission.entity'
import { RoleEntity } from '../../system/entities/role.entity'
import { UserRoleEntity } from '../../system/entities/user-role.entity'
import { UserEntity } from '../../system/entities/user.entity'
import { PermissionService } from '../../system/permission.service'
import { PermissionRegistry } from '../../system/permissions'
import { DATA_SCOPE_SELF } from '../../system/system.constants'
import {
  AI_SERVICE_ROLE_CODE_PREFIX,
  AI_SERVICE_USERNAME_PREFIX,
} from '../ai.constants'
import { AI_TASK_STATUS } from '../ai.constants'
import { AiTaskEntity } from '../entities/ai-task.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'

const AI_SERVICE_PASSWORD_LENGTH = 32

@Injectable()
export class AiWorkerService {
  constructor(
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    @InjectRepository(AiTaskEntity)
    private readonly taskRepository: Repository<AiTaskEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(RolePermissionEntity)
    private readonly rolePermissionRepository: Repository<RolePermissionEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    private readonly permissionService: PermissionService,
    private readonly permissionRegistry: PermissionRegistry,
    private readonly dataSource: DataSource,
  ) {}

  /** 执行前重查本人、服务账号和专属角色，撤权即时生效 */
  async executionAccess(workerId: string) {
    const worker = await this.getExistsWorker(workerId)
    const [owner, service, role, binding] = await Promise.all([
      this.userRepository.findOne({ where: { id: worker.ownerUserId, status: true, isAi: false } }),
      this.userRepository.findOne({ where: { id: worker.userId, status: true, isAi: true } }),
      this.roleRepository.findOne({ where: { id: worker.roleId, status: true } }),
      this.userRoleRepository.findOne({ where: { userId: worker.userId, roleId: worker.roleId } }),
    ])
    if (!worker.status || !owner || !service || role?.code !== `${AI_SERVICE_ROLE_CODE_PREFIX}${service.username}` || !binding)
      throw businessError(AiErrorCode.WORKER_DISABLED.message, { code: AiErrorCode.WORKER_DISABLED })
    const codes = new Set(await this.permissionService.getUserPermissionCodes(worker.ownerUserId))
    const grants = await this.rolePermissionRepository.find({ where: { roleId: worker.roleId } })
    return { worker, codes: new Set(grants.map(row => row.permission).filter(code => codes.has(code))) }
  }

  /** 分页查询员工卡 */
  async getPage(dto: WorkerPageDto): Promise<PageResult<WorkerVo>> {
    const qb = this.workerRepository
      .createQueryBuilder('worker')
      .orderBy('worker.createTime', 'DESC')

    const keyword = dto.keyword?.trim()
    if (keyword) {
      qb.andWhere('(worker.name ILIKE :kw OR worker.roleDesc ILIKE :kw)', { kw: `%${keyword}%` })
    }
    if (dto.status !== undefined)
      qb.andWhere('worker.status = :status', { status: dto.status })

    const [list, total] = await qb
      .skip((dto.pageNo - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount()
    const ownerNames = await this.loadOwnerNames(list.map(item => item.ownerUserId))

    return { list: list.map(item => this.toVo(item, ownerNames.get(item.ownerUserId) ?? null)), total }
  }

  /** 员工详情（附授权清单） */
  async getDetail(id: string): Promise<WorkerDetailVo> {
    const worker = await this.getExistsWorker(id)
    const owner = await this.userRepository.findOne({ where: { id: worker.ownerUserId } })
    const grants = await this.rolePermissionRepository.find({ where: { roleId: worker.roleId } })
    const serviceAccount = await this.userRepository.findOne({ where: { id: worker.userId } })
    return {
      ...this.toVo(worker, owner?.nickname ?? null),
      username: serviceAccount?.username ?? '',
      grantedCodes: grants.map(grant => grant.permission),
    }
  }

  /** 创建员工卡：同事务建服务账号 + 专属角色 + 授权绑定 + 员工卡 */
  async create(dto: WorkerCreateDto): Promise<string> {
    const name = dto.name.trim()
    await this.validateGrantWithinOwner(dto.ownerUserId, dto.permissionCodes)

    const owner = await this.userRepository.findOne({ where: { id: dto.ownerUserId } })
    if (!owner?.status || owner.isAi) {
      throw businessError(AiErrorCode.WORKER_OWNER_INVALID.message, { code: AiErrorCode.WORKER_OWNER_INVALID })
    }

    const username = await this.allocateUsername(name)
    // 口令随机不可知：AI 服务账号禁止走登录接口，散列仅占位
    const passwordHash = await bcrypt.hash(randomBytes(AI_SERVICE_PASSWORD_LENGTH).toString('hex'), 10)

    const workerId = await this.dataSource.transaction(async (manager) => {
      const user = await manager.getRepository(UserEntity).save(
        manager.getRepository(UserEntity).create({
          username,
          password: passwordHash,
          nickname: name,
          status: true,
          isAi: true,
        }),
      )
      const role = await manager.getRepository(RoleEntity).save(
        manager.getRepository(RoleEntity).create({
          name,
          code: `${AI_SERVICE_ROLE_CODE_PREFIX}${username}`,
          dataScope: DATA_SCOPE_SELF,
          sort: 900,
          status: true,
          remark: 'AI 员工专属角色（随员工卡自动维护，请勿手工分配）',
        }),
      )
      await manager.getRepository(UserRoleEntity).save(
        manager.getRepository(UserRoleEntity).create({ userId: user.id, roleId: role.id }),
      )
      await this.writeRolePermissions(manager, role.id, dto.permissionCodes)
      const worker = await manager.getRepository(AiWorkerEntity).save(
        manager.getRepository(AiWorkerEntity).create({
          name,
          roleDesc: dto.roleDesc?.trim() ?? '',
          avatar: dto.avatar?.trim() ?? null,
          ownerUserId: dto.ownerUserId,
          userId: user.id,
          roleId: role.id,
          modelProviderId: dto.modelProviderId ?? null,
          monthlyBudget: dto.monthlyBudget != null ? String(dto.monthlyBudget) : null,
          enableCodeExec: dto.enableCodeExec === true,
          enableTaskOrchestration: dto.enableTaskOrchestration === true,
          status: true,
        }),
      )
      return worker.id
    })
    return workerId
  }

  /** 编辑员工卡；停用联动停服务账号，启用联动恢复 */
  async update(id: string, dto: WorkerUpdateDto): Promise<void> {
    const worker = await this.getExistsWorker(id)
    const name = dto.name.trim()
    worker.name = name
    if (dto.roleDesc !== undefined)
      worker.roleDesc = dto.roleDesc.trim()
    if (dto.avatar !== undefined)
      worker.avatar = dto.avatar?.trim() ?? null
    if (dto.modelProviderId !== undefined)
      worker.modelProviderId = dto.modelProviderId ?? null
    if (dto.monthlyBudget !== undefined)
      worker.monthlyBudget = dto.monthlyBudget != null ? String(dto.monthlyBudget) : null
    if (dto.enableCodeExec !== undefined)
      worker.enableCodeExec = dto.enableCodeExec
    if (dto.enableTaskOrchestration !== undefined)
      worker.enableTaskOrchestration = dto.enableTaskOrchestration
    worker.status = dto.status
    await this.workerRepository.save(worker)

    // 展示名与服务账号启停联动（停用员工 = 停服务账号，已发令牌即时失效）
    const user = await this.userRepository.findOne({ where: { id: worker.userId } })
    if (user) {
      user.nickname = name
      user.status = dto.status
      await this.userRepository.save(user)
    }
    const role = await this.roleRepository.findOne({ where: { id: worker.roleId } })
    if (role) {
      role.name = name
      await this.roleRepository.save(role)
    }
  }

  /** 全量重绑授权点：必须为主人权限的子集 */
  async grant(id: string, dto: WorkerGrantDto): Promise<void> {
    const worker = await this.getExistsWorker(id)
    await this.validateGrantWithinOwner(worker.ownerUserId, dto.permissionCodes)
    await this.dataSource.transaction(manager => this.writeRolePermissions(manager, worker.roleId, dto.permissionCodes))
  }

  /** 软删员工卡：进行中任务拦截；服务账号停用（保留审计），角色软删 */
  async remove(id: string): Promise<void> {
    const worker = await this.getExistsWorker(id)
    const inProgress = await this.taskRepository.count({
      where: {
        workerId: worker.id,
        status: In([
          AI_TASK_STATUS.DRAFT,
          AI_TASK_STATUS.PLANNING,
          AI_TASK_STATUS.RUNNING,
          AI_TASK_STATUS.AWAITING_APPROVAL,
        ]),
      },
    })
    if (inProgress > 0) {
      throw businessError(AiErrorCode.WORKER_TASK_IN_PROGRESS.message, { code: AiErrorCode.WORKER_TASK_IN_PROGRESS })
    }

    const user = await this.userRepository.findOne({ where: { id: worker.userId } })
    if (user?.status) {
      user.status = false
      await this.userRepository.save(user)
    }
    const role = await this.roleRepository.findOne({ where: { id: worker.roleId } })
    if (role)
      await this.roleRepository.softRemove(role)
    await this.workerRepository.softRemove(worker)
  }

  /** 授权校验：权限串均已登记 + 为主人权限的子集 */
  private async validateGrantWithinOwner(ownerUserId: string, permissionCodes: string[]): Promise<void> {
    const unknown = permissionCodes.filter(code => !this.permissionRegistry.contains(code))
    if (unknown.length > 0) {
      throw businessError(`${AiErrorCode.WORKER_GRANT_EXCEED_OWNER.message}（未登记：${unknown.join('、')}）`, {
        code: AiErrorCode.WORKER_GRANT_EXCEED_OWNER,
      })
    }
    const ownerCodes = await this.permissionService.getUserPermissionCodes(ownerUserId)
    const ownerSet = new Set(ownerCodes)
    const exceeded = permissionCodes.filter(code => !ownerSet.has(code))
    if (exceeded.length > 0) {
      throw businessError(`${AiErrorCode.WORKER_GRANT_EXCEED_OWNER.message}（越权：${exceeded.join('、')}）`, {
        code: AiErrorCode.WORKER_GRANT_EXCEED_OWNER,
      })
    }
  }

  /** 差集重绑角色权限（事务内执行） */
  private async writeRolePermissions(manager: EntityManager, roleId: string, permissionCodes: string[]): Promise<void> {
    const repo = manager.getRepository(RolePermissionEntity)
    const existing = await repo.find({ where: { roleId } })
    const existingCodes = new Set(existing.map(relation => relation.permission))
    const targetCodes = new Set(permissionCodes)
    const toRemove = [...existingCodes].filter(code => !targetCodes.has(code))
    if (toRemove.length > 0)
      await repo.delete({ roleId, permission: In(toRemove) })
    const toAdd = [...targetCodes].filter(code => !existingCodes.has(code))
    if (toAdd.length > 0) {
      await repo.insert(toAdd.map(permission => ({ roleId, permission })))
    }
  }

  /** 分配服务账号用户名：ai_<slug>，冲突追加短随机段 */
  private async allocateUsername(name: string): Promise<string> {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 20) || 'worker'
    let username = `${AI_SERVICE_USERNAME_PREFIX}${slug}`
    // 排除软删历史占用：唯一索引为有效行内唯一
    let conflict = await this.userRepository.findOne({ where: { username } })
    while (conflict) {
      username = `${AI_SERVICE_USERNAME_PREFIX}${slug}${randomBytes(2).toString('hex')}`
      conflict = await this.userRepository.findOne({ where: { username } })
    }
    return username
  }

  /** 按主键查员工卡：不存在（含已软删）抛错 */
  private async getExistsWorker(id: string): Promise<AiWorkerEntity> {
    const worker = await this.workerRepository.findOne({ where: { id } })
    if (!worker) {
      throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })
    }
    return worker
  }

  /** 批量取主人昵称（列表展示） */
  private async loadOwnerNames(ownerIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ownerIds)]
    if (unique.length === 0)
      return new Map()
    const users = await this.userRepository.find({ where: { id: In(unique) } })
    return new Map(users.map(user => [user.id, user.nickname]))
  }

  /** 白名单出参映射 */
  private toVo(worker: AiWorkerEntity, ownerName: string | null): WorkerVo {
    return {
      id: worker.id,
      name: worker.name,
      roleDesc: worker.roleDesc,
      avatar: worker.avatar,
      ownerUserId: worker.ownerUserId,
      ownerName,
      username: '',
      modelProviderId: worker.modelProviderId,
      monthlyBudget: worker.monthlyBudget != null ? Number(worker.monthlyBudget) : null,
      status: worker.status,
      enableCodeExec: worker.enableCodeExec,
      enableTaskOrchestration: worker.enableTaskOrchestration,
      createTime: worker.createTime,
      updateTime: worker.updateTime,
    }
  }
}
