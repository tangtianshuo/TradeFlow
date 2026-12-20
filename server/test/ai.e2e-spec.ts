import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import { INestApplication, ValidationPipe } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import request from 'supertest'

import { AppModule } from '../src/app.module'
import { createDataSourceStub } from './support/data-source-stub'
import { AsyncTaskQueue } from '../src/common/async/async-task-queue'
import type { ApiResponse } from '../src/common/interfaces/api-response.interface'
import { AI_TASK_STATUS } from '../src/modules/ai/ai.constants'
import { AiApprovalEntity } from '../src/modules/ai/entities/ai-approval.entity'
import { AiCredentialEntity } from '../src/modules/ai/entities/ai-credential.entity'
import { AiSkillEntity } from '../src/modules/ai/entities/ai-skill.entity'
import { AiTaskEventEntity } from '../src/modules/ai/entities/ai-task-event.entity'
import { AiTaskEntity } from '../src/modules/ai/entities/ai-task.entity'
import { AiWorkerSkillEntity } from '../src/modules/ai/entities/ai-worker-skill.entity'
import { AiWorkerEntity } from '../src/modules/ai/entities/ai-worker.entity'
import { AiBudgetService } from '../src/modules/ai/executor/ai-budget.service'
import { AiTaskDispatchHandler } from '../src/modules/ai/executor/ai-task-dispatch.handler'
import { DeepseekClient } from '../src/modules/ai/executor/deepseek.client'
import { AiSandboxClient } from '../src/modules/ai/executor/sandbox/sandbox.client'
import { DeptEntity } from '../src/modules/system/entities/dept.entity'
import { LoginLogEntity } from '../src/modules/system/entities/login-log.entity'
import { OperateLogEntity } from '../src/modules/system/entities/operate-log.entity'
import { RolePermissionEntity } from '../src/modules/system/entities/role-permission.entity'
import { RoleEntity } from '../src/modules/system/entities/role.entity'
import { UserRoleEntity } from '../src/modules/system/entities/user-role.entity'
import { UserSiteScopeEntity } from '../src/modules/system/entities/user-site-scope.entity'
import { UserEntity } from '../src/modules/system/entities/user.entity'
import { PermissionRegistry } from '../src/modules/system/permissions'
import { OutboxTaskEntity } from '../src/worker/entities/outbox-task.entity'
import { OutboxService } from '../src/worker/outbox.service'

process.env.SIGNATURE_ENABLED = 'false'
process.env.JWT_SECRET = 'e2e-jwt-secret'
process.env.AI_MCP_TOKEN = 'e2e-mcp-token'

const PASSWORD_HASH = '$2a$10$8yeFDSyUDUfl4SwuLGEah.XGaPS4uQLJb53EwXiCqXjUyxFKFAkLC'
// 固定 id 必须为合法 v4 形态（version 位为 4），否则 DTO 的 @IsUUID() 会拒绝（见接入指南第 0 节）
const ADMIN_ID = '00000000-0000-4000-8000-000000000001'
const SUPER_ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000002'
const NOBODY_ID = '00000000-0000-4000-8000-000000000003'

/** 内存数据：超管 admin + 无角色普通用户 nobody（权限两极） */
const users: Record<string, unknown>[] = [
  { id: ADMIN_ID, username: 'admin', nickname: '系统管理员', password: PASSWORD_HASH, status: true, isAi: false },
  { id: NOBODY_ID, username: 'nobody', nickname: '无权限用户', password: PASSWORD_HASH, status: true, isAi: false },
]
const roles = [
  { id: SUPER_ADMIN_ROLE_ID, code: 'super_admin', name: '超级管理员', status: true },
]
const userRoles = [{ userId: ADMIN_ID, roleId: SUPER_ADMIN_ROLE_ID }]

/** 内存仓储桩：findOne（等值）/ find（等值与 In）/ count / save（有 id 更新无 id 自增）/ create */
function makeMemoryRepository<T extends { id?: string, userId?: string, roleId?: string }>(rows: T[]) {
  return {
    findOne: (criteria: { where: Record<string, unknown> }) =>
      Promise.resolve(rows.find(row => Object.entries(criteria.where).every(([key, value]) => row[key as keyof T] === value)) ?? null),
    find: (criteria?: { where?: Record<string, unknown> }) => {
      const where = criteria?.where ?? {}
      return Promise.resolve(rows.filter(row => Object.entries(where).every(([key, cond]) => {
        // TypeORM In(...) 为 FindOperator 对象（value 为原型 getter），鸭子类型取出集合做包含判断
        const operator = cond as { value?: unknown } | undefined
        if (cond && typeof cond === 'object' && Array.isArray(operator?.value)) {
          return (operator.value as unknown[]).includes(row[key as keyof T])
        }
        return row[key as keyof T] === cond
      })))
    },
    count: () => Promise.resolve(rows.length),
    update: (where: Record<string, unknown>, patch: Partial<T>) => {
      const found = rows.filter(row => Object.entries(where).every(([key, value]) => row[key as keyof T] === value))
      for (const row of found)
        Object.assign(row, patch)
      return Promise.resolve({ affected: found.length })
    },
    save: (entity: T) => {
      const target = entity as { id?: string }
      if (!target.id) {
        target.id = randomUUID()
        Object.assign(target, { createTime: new Date() })
        rows.push(entity)
      }
      return Promise.resolve(entity)
    },
    // OutboxService.enqueue 幂等回读依赖
    findOneByOrFail: (criteria: { idempotencyKey?: string }) => {
      const found = rows.find(row =>
        Object.entries(criteria).every(([key, value]) => row[key as keyof T] === value))
      return found
        ? Promise.resolve(found)
        : Promise.reject(new Error('内存仓储桩未找到匹配记录'))
    },
    create: (entity: Partial<T>) => ({ ...(entity as object) }) as T,
    // insert 落内存数组（员工创建的专属角色授权 writeRolePermissions 走 insert 批量写入）
    insert: (entities: T | T[]) => {
      const list = Array.isArray(entities) ? entities : [entities]
      for (const entity of list) {
        const row = { ...(entity as object), id: (entity as { id?: string }).id ?? randomUUID(), createTime: new Date() }
        rows.push(row as unknown as T)
      }
      return Promise.resolve({})
    },
    delete: () => Promise.resolve({}),
    softRemove: (entity: T) => Promise.resolve(entity),
    // 简化 QB 桩：链式调用透传，忽略过滤条件（e2e 用例不依赖过滤语义），仅保证分页切片；
    // insert 链（OutboxService.enqueue 的幂等写入）直接落内存数组
    createQueryBuilder: () => {
      const state = { skip: 0, take: Number.MAX_SAFE_INTEGER, values: null as Record<string, unknown> | null }
      const qb = {} as Record<string, unknown>
      qb.orderBy = () => qb
      qb.andWhere = () => qb
      qb.where = () => qb
      qb.select = () => qb
      qb.innerJoin = () => qb
      qb.leftJoin = () => qb
      qb.addSelect = () => qb
      qb.skip = (n: number) => {
        state.skip = n
        return qb
      }
      qb.take = (n: number) => {
        state.take = n
        return qb
      }
      qb.getManyAndCount = () => Promise.resolve([rows.slice(state.skip, state.skip + state.take), rows.length])
      qb.getRawOne = () => Promise.resolve(null)
      qb.insert = () => qb
      qb.into = () => qb
      qb.values = (v: Record<string, unknown>) => {
        state.values = v
        return qb
      }
      qb.orIgnore = () => qb
      qb.execute = () => {
        if (state.values)
          rows.push({ ...state.values, id: randomUUID() } as T)
        return Promise.resolve({ identifiers: [{ id: randomUUID() }], generatedMaps: [], raw: [] })
      }
      return qb
    },
  }
}

function makeLoginLogRepository() {
  return { insert: () => Promise.resolve({}), find: () => Promise.resolve([]) }
}

describe('AI 员工模块 (e2e)', () => {
  let app: INestApplication
  let server: Server
  let adminToken: string
  let nobodyToken: string
  const workerRows: AiWorkerEntity[] = []
  const taskRows: AiTaskEntity[] = []
  const eventRows: AiTaskEventEntity[] = []
  const approvalRows: AiApprovalEntity[] = []
  const credentialRows: AiCredentialEntity[] = []
  const operateLogs: unknown[] = []
  const outboxRows: OutboxTaskEntity[] = []
  let chatCalls = 0
  /** 脚本审批闭环用例的模型工具调用注入点：置位后下一次 chat 返回该调用（用例末尾自动复位） */
  let scriptedToolCall: { name: string, arguments: string } | null = null
  /** 编排闭环用例注入点：分解输出（JSON 数组文本）与汇总输出（结论文本），各消费一次 */
  let scriptedPlan: string | null = null
  let scriptedSummary: string | null = null

  beforeAll(async () => {
    const aiWorkerRepo = makeMemoryRepository(workerRows)
    const baseAiTaskRepo = makeMemoryRepository(taskRows)
    // 编排分解在事务内落子任务并入队派发（阶段二·子阶段 C）：manager 桩按实体分流
    const aiTaskRepo = {
      ...baseAiTaskRepo,
      manager: {
        transaction: async <T>(work: (m: { getRepository: (entity: unknown) => unknown }) => Promise<T>): Promise<T> =>
          work({
            getRepository: () => baseAiTaskRepo,
          }),
      },
    }
    const aiEventRepo = makeMemoryRepository(eventRows)
    const aiApprovalRepo = makeMemoryRepository(approvalRows)
    const aiCredentialRepo = makeMemoryRepository(credentialRows)
    const userRepo = makeMemoryRepository(users as never)
    const roleRepo = makeMemoryRepository(roles as never)
    const rolePermissionRepo = makeMemoryRepository([] as RolePermissionEntity[])
    const userRoleRepo = makeMemoryRepository(userRoles as never)
    // 事务桩映射：员工卡建号（worker.service）与派单入队（task.service）的同事务写入
    const outboxRepo = makeMemoryRepository(outboxRows)

    const txRepos = new Map<abstract new (...args: never[]) => unknown, object>([
      [UserEntity, userRepo],
      [RoleEntity, roleRepo],
      [RolePermissionEntity, rolePermissionRepo],
      [UserRoleEntity, userRoleRepo],
      [AiWorkerEntity, aiWorkerRepo],
      [AiTaskEntity, aiTaskRepo],
      [AiApprovalEntity, aiApprovalRepo],
      [AiTaskEventEntity, aiEventRepo],
      [OutboxTaskEntity, outboxRepo],
    ])

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDataSourceToken())
      .useValue(createDataSourceStub(txRepos))
      // system 登录与权限链路桩（与 auth.e2e 同构）
      .overrideProvider(getRepositoryToken(UserEntity))
      .useValue(userRepo)
      .overrideProvider(getRepositoryToken(RoleEntity))
      .useValue(roleRepo)
      .overrideProvider(getRepositoryToken(UserRoleEntity))
      .useValue(userRoleRepo)
      .overrideProvider(getRepositoryToken(RolePermissionEntity))
      .useValue(rolePermissionRepo)
      .overrideProvider(getRepositoryToken(LoginLogEntity))
      .useValue(makeLoginLogRepository())
      .overrideProvider(getRepositoryToken(OperateLogEntity))
      .useValue({
        insert: (entity: unknown) => {
          operateLogs.push(entity)
          return Promise.resolve({})
        },
        findAndCount: () => Promise.resolve([[], 0]),
        delete: () => Promise.resolve({}),
      })
      .overrideProvider(getRepositoryToken(DeptEntity))
      .useValue({ find: () => Promise.resolve([]) })
      .overrideProvider(getRepositoryToken(UserSiteScopeEntity))
      .useValue({ find: () => Promise.resolve([]) })
      // ai 模块实体内存桩
      .overrideProvider(getRepositoryToken(AiWorkerEntity))
      .useValue(aiWorkerRepo)
      .overrideProvider(getRepositoryToken(AiTaskEntity))
      .useValue(aiTaskRepo)
      .overrideProvider(getRepositoryToken(AiTaskEventEntity))
      .useValue(aiEventRepo)
      .overrideProvider(getRepositoryToken(AiApprovalEntity))
      .useValue(aiApprovalRepo)
      .overrideProvider(getRepositoryToken(AiCredentialEntity))
      .useValue(aiCredentialRepo)
      .overrideProvider(getRepositoryToken(AiSkillEntity))
      .useValue(makeMemoryRepository([] as never))
      .overrideProvider(getRepositoryToken(AiWorkerSkillEntity))
      .useValue(makeMemoryRepository([] as never))
      // 模型出口打桩：默认返回一次 report_result 工具调用（不外呼 DeepSeek API）；
      // scriptedToolCall 置位时先消费一次该工具调用（脚本审批闭环用例）
      .overrideProvider(AiBudgetService)
      .useValue({ run: (_worker: unknown, call: () => unknown) => call() })
      .overrideProvider(DeepseekClient)
      .useValue({
        resolveModelConfig: () => Promise.resolve({ baseUrl: 'https://stub.local', apiKey: 'stub', model: 'deepseek-stub' }),
        chat: () => {
          chatCalls += 1
          if (scriptedPlan) {
            const content = scriptedPlan
            scriptedPlan = null
            return Promise.resolve({
              content,
              toolCalls: [],
              finishReason: 'stop',
              usage: { promptTokens: 30, completionTokens: 25 },
            })
          }
          if (scriptedSummary) {
            const content = scriptedSummary
            scriptedSummary = null
            return Promise.resolve({
              content,
              toolCalls: [],
              finishReason: 'stop',
              usage: { promptTokens: 35, completionTokens: 45 },
            })
          }
          if (scriptedToolCall) {
            const call = scriptedToolCall
            scriptedToolCall = null
            return Promise.resolve({
              content: null,
              toolCalls: [{ id: `call-e2e-${chatCalls}`, name: call.name, arguments: call.arguments }],
              finishReason: 'tool_calls',
              usage: { promptTokens: 40, completionTokens: 20 },
            })
          }
          return Promise.resolve({
            content: null,
            toolCalls: [{
              id: `call-e2e-${chatCalls}`,
              name: 'report_result',
              arguments: JSON.stringify({ summary: '已阅读询盘，回复草稿如下：Dear sir…' }),
            }],
            finishReason: 'tool_calls',
            usage: { promptTokens: 120, completionTokens: 60 },
          })
        },
      })
      // Outbox 入队打桩：带/不带事务统一落内存数组（唤醒链的编排派发不经事务入队）
      .overrideProvider(OutboxService)
      .useValue({
        enqueue: (input: { idempotencyKey: string, payload: Record<string, unknown> }) => {
          outboxRows.push({
            id: `outbox-${outboxRows.length + 1}`,
            taskType: input.idempotencyKey,
            idempotencyKey: input.idempotencyKey,
            payload: input.payload,
            status: 0,
            attempts: 0,
          } as never)
          return Promise.resolve({ id: `outbox-${outboxRows.length}` })
        },
      })
      // 代码沙箱打桩：不外呼 sidecar（真机沙箱验收另行在本地 compose 完成）
      .overrideProvider(AiSandboxClient)
      .useValue({
        enabled: true,
        timeoutMs: 5000,
        execute: () => Promise.resolve({ exitCode: 0, stdout: 'sandbox-ok', stderr: '', durationMs: 3, truncated: false }),
      })
      .compile()

    app = moduleFixture.createNestApplication({ rawBody: true })
    app.setGlobalPrefix('api')
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    await app.init()
    server = app.getHttpServer() as Server
  })

  afterAll(async () => {
    await app.close()
  })

  it('未登录访问 AI 员工接口应返回 401', async () => {
    const res = await request(server).get('/api/ai/workers').expect(401)
    const body = res.body as ApiResponse
    expect(body.code).toBe(401)
  })

  it('权限注册表应包含 ai 模块权限点（动态断言，不硬编码总数）', () => {
    const aiCodes = app.get(PermissionRegistry).allCodes().filter(code => code.startsWith('ai:'))
    expect(aiCodes).toContain('ai:worker:query')
    expect(aiCodes).toContain('ai:approval:handle')
    expect(aiCodes).toContain('ai:chat:query')
    expect(aiCodes).toContain('ai:chat:send')
    expect(aiCodes).toContain('ai:skill:manage')
    expect(aiCodes).toHaveLength(13)
  })

  it('admin 登录后分页查询员工卡应返回统一包装结构', async () => {
    const login = await request(server)
      .post('/api/system/auth/login')
      .send({ username: 'admin', password: 'admin123' })
      .expect(200)
    adminToken = (login.body as ApiResponse<{ token: string }>).data!.token

    const res = await request(server)
      .get('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const body = res.body as ApiResponse<{ list: unknown[], total: number }>
    expect(body.code).toBe(0)
    expect(body.data).toMatchObject({ list: [], total: 0 })
  })

  it('无权限用户访问员工卡接口应返回 403', async () => {
    const login = await request(server)
      .post('/api/system/auth/login')
      .send({ username: 'nobody', password: 'admin123' })
      .expect(200)
    nobodyToken = (login.body as ApiResponse<{ token: string }>).data!.token

    const res = await request(server)
      .get('/api/ai/workers')
      .set('Authorization', `Bearer ${nobodyToken}`)
      .expect(403)
    expect((res.body as ApiResponse).code).toBe(403)
  })

  it('创建员工卡应联动服务账号与专属角色（主人权限子集校验通过）', async () => {
    const res = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '询盘分诊员',
        roleDesc: '处理新询盘并起草报价回复',
        ownerUserId: ADMIN_ID,
        permissionCodes: ['ai:task:query'],
      })
      .expect(200)
    const body = res.body as ApiResponse<string>
    expect(body.code).toBe(0)
    const workerId = body.data!
    const worker = workerRows.find(row => row.id === workerId)
    expect(worker).toBeTruthy()
    // 服务账号与专属角色已建立（身份同化）：专属角色 code = ai_worker:<username>
    expect(roles.some(role => String(role.code).startsWith('ai_worker:ai_'))).toBe(true)
    await app.get(AsyncTaskQueue).drain()
    expect(operateLogs.length).toBeGreaterThan(0)
  })

  it('授权越出主人范围应返回业务错误（delegation 契约）', async () => {
    // admin 为超管拥有全集，改用未登记权限串触发越权分支
    const res = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '越权员工',
        ownerUserId: ADMIN_ID,
        permissionCodes: ['fake:domain:action'],
      })
      .expect(400)
    expect((res.body as ApiResponse).code).not.toBe(0)
  })

  it('派单后执行（打桩模型）应产出待审批任务，批准后任务完成', async () => {
    const workerId = workerRows[0].id
    const created = await request(server)
      .post('/api/ai/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ workerId, title: '起草询盘回复', goal: '阅读询盘内容并起草报价回复', requireApproval: true })
      .expect(200)
    const taskId = (created.body as ApiResponse<string>).data!

    // 直驱 Outbox 处理器（worker 进程轮询不在 e2e 进程内）
    const handler = app.get(AiTaskDispatchHandler)
    const outcome = await handler.handle({
      payload: { taskId, action: 'run' },
    } as never)
    expect(outcome.outcome).toBe('succeeded')

    const detail = await request(server)
      .get(`/api/ai/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const taskDetail = (detail.body as ApiResponse<{ status: number, events: unknown[], approvals: { id: string }[], lastError: string | null }>).data!
    expect(taskDetail.lastError ?? null).toBeNull()
    expect(taskDetail.status).toBe(AI_TASK_STATUS.AWAITING_APPROVAL)
    expect(taskDetail.events.length).toBeGreaterThan(0)
    expect(taskDetail.approvals).toHaveLength(1)

    const pending = await request(server)
      .get('/api/ai/approvals')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const pendingList = (pending.body as ApiResponse<{ list: { id: string, status: number }[] }>).data!.list
    expect(pendingList).toHaveLength(1)

    const approvalId = pendingList[0].id
    await request(server)
      .post(`/api/ai/approvals/${approvalId}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'approve' })
      .expect(200)

    const after = await request(server)
      .get(`/api/ai/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const afterDetail = (after.body as ApiResponse<{ status: number, resultSummary: string | null }>).data!
    expect(afterDetail.status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(afterDetail.resultSummary).toContain('回复草稿')
  })

  it('代码脚本审批闭环：首次调用送审冻结任务，批准后转回执行中并入队恢复派发', async () => {
    // 开启代码执行能力的员工（关闭开关的员工清单中无 run_script，由单测覆盖）
    const createdWorker = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '数据加工员', ownerUserId: ADMIN_ID, enableCodeExec: true, permissionCodes: [] })
      .expect(200)
    const scriptWorkerId = (createdWorker.body as ApiResponse<string>).data!

    scriptedToolCall = {
      name: 'run_script',
      arguments: JSON.stringify({ script: 'echo "total=42"', language: 'bash', purpose: '汇总订单金额' }),
    }
    const created = await request(server)
      .post('/api/ai/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ workerId: scriptWorkerId, title: '汇总本月订单', goal: '用脚本汇总订单金额', requireApproval: true })
      .expect(200)
    const taskId = (created.body as ApiResponse<string>).data!

    const handler = app.get(AiTaskDispatchHandler)
    const outcome = await handler.handle({ payload: { taskId, action: 'run' } } as never)
    expect(outcome.outcome).toBe('succeeded')

    const detail = await request(server)
      .get(`/api/ai/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const taskDetail = (detail.body as ApiResponse<{ status: number, approvals: { id: string }[] }>).data!
    expect(taskDetail.status).toBe(AI_TASK_STATUS.AWAITING_APPROVAL)
    expect(taskDetail.approvals).toHaveLength(1)

    const pending = await request(server)
      .get('/api/ai/approvals')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const scriptApproval = (pending.body as ApiResponse<{ list: { id: string, taskId: string, actionSnapshot: Record<string, unknown> }[] }>).data!.list
      .find(item => item.taskId === taskId)!
    expect(scriptApproval.actionSnapshot).toMatchObject({
      kind: 'code_execution',
      script: 'echo "total=42"',
      language: 'bash',
      purpose: '汇总订单金额',
    })

    await request(server)
      .post(`/api/ai/approvals/${scriptApproval.id}/handle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'approve' })
      .expect(200)

    const after = await request(server)
      .get(`/api/ai/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
    const afterDetail = (after.body as ApiResponse<{ status: number }>).data!
    expect(afterDetail.status).toBe(AI_TASK_STATUS.RUNNING)

    // 批准侧已入队恢复派发（ai.task.dispatch + action=resume）
    const resumed = outboxRows.find(row => (row.payload as { action?: string }).action === 'resume')
    expect(resumed).toBeTruthy()
  })

  it('凭据录入后分页出参不得包含密文（不回显契约）', async () => {
    const workerId = workerRows[0].id
    const created = await request(server)
      .post('/api/ai/credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ workerId, platform: 'alibaba_intl', payload: { username: 'seller', password: 'p@ss' } })
      .expect(200)

    const page = await request(server)
      .get('/api/ai/credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .query({ workerId })
      .expect(200)
    const list = (page.body as ApiResponse<{ list: Record<string, unknown>[] }>).data!.list
    expect((created.body as ApiResponse<string>).code).toBe(0)
    expect(list).toHaveLength(1)
    expect(Object.keys(list[0])).not.toContain('encryptedPayload')
    expect(JSON.stringify(page.body)).not.toContain('p@ss')
  })

  it('长程编排闭环：父任务分解 → 子任务串行执行 → 全终态唤醒汇总 → 父任务完成', async () => {
    const createdWorker = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '编排调研员', ownerUserId: ADMIN_ID, permissionCodes: ['order:order:query'], enableTaskOrchestration: true })
      .expect(200)
    const orchestratorWorkerId = (createdWorker.body as ApiResponse<string>).data!

    scriptedPlan = JSON.stringify([
      { title: '子任务一：查询订单', goal: '查询订单概要并记录' },
      { title: '子任务二：整理结论素材', goal: '基于已知信息整理素材' },
    ])
    const created = await request(server)
      .post('/api/ai/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ workerId: orchestratorWorkerId, title: '竞品调研汇总', goal: '调研并出报告', requireApproval: false })
      .expect(200)
    const parentId = (created.body as ApiResponse<string>).data!

    // 父任务领取分解：挂起 RUNNING，子任务落库并派发首个
    const handler = app.get(AiTaskDispatchHandler)
    const parentOutcome = await handler.handle({ payload: { taskId: parentId, action: 'run' } } as never)
    expect(parentOutcome.outcome).toBe('succeeded')
    const parentRow = taskRows.find(row => row.id === parentId)!
    expect(parentRow.status).toBe(AI_TASK_STATUS.RUNNING)
    const childRows = taskRows.filter(row => row.parentTaskId === parentId)
    expect(childRows).toHaveLength(2)
    expect(childRows.map(row => row.planOrder)).toEqual([1, 2])
    expect(childRows.every(row => row.status === AI_TASK_STATUS.DRAFT && row.requireApproval === false)).toBe(true)

    // 子任务一执行完成 → 唤醒链派发子任务二
    const firstRun = outboxRows.find(row => (row.payload as { taskId?: string }).taskId === childRows[0].id)
    expect(firstRun).toBeTruthy()
    await handler.handle(firstRun as never)
    expect(childRows[0].status).toBe(AI_TASK_STATUS.COMPLETED)
    const secondRun = outboxRows.find(row => (row.payload as { taskId?: string }).taskId === childRows[1].id)
    expect(secondRun).toBeTruthy()

    // 子任务二执行完成 → 全部终态 → 唤醒链入队父任务汇总
    await handler.handle(secondRun as never)
    expect(childRows[1].status).toBe(AI_TASK_STATUS.COMPLETED)
    const orchestrateRow = outboxRows.find(row => (row.payload as { action?: string }).action === 'orchestrate')
    expect(orchestrateRow).toBeTruthy()
    expect((orchestrateRow!.payload as { taskId?: string }).taskId).toBe(parentId)

    // 父任务汇总收尾
    scriptedSummary = '综合两个子任务结果：调研完成，报告结论已汇总。'
    await handler.handle(orchestrateRow as never)
    expect(parentRow.status).toBe(AI_TASK_STATUS.COMPLETED)
    expect(parentRow.resultSummary).toContain('报告结论已汇总')
  })

  it('MCP 工具桥：initialize 握手协商协议版本并宣告 serverInfo（响应为裸 JSON-RPC 体）', async () => {
    const res = await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer e2e-mcp-token')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
      .expect(200)
    expect(res.body).toMatchObject({ jsonrpc: '2.0', id: 1 })
    expect((res.body as { result: Record<string, unknown> }).result.serverInfo).toEqual({ name: 'tradeflow-ai-mcp', version: '0.2.0' })
  })

  it('MCP 工具桥：令牌错误返回 401', async () => {
    await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer wrong-token')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
      .expect(401)
  })

  it('MCP 工具桥：tools/list 缺员工身份请求头返回 -32602', async () => {
    const res = await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer e2e-mcp-token')
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      .expect(400)
    expect((res.body as { error: { code: number } }).error.code).toBe(-32602)
  })

  it('MCP 工具桥：tools/list 按员工实时授权裁剪（代码执行未开启则无 run_script）', async () => {
    const createdWorker = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'MCP 接入员',
        ownerUserId: ADMIN_ID,
        permissionCodes: ['order:order:query', 'crm:account:query', 'crm:inquiry:query', 'pim:product:query', 'growth:prospect:query'],
      })
      .expect(200)
    const workerId = (createdWorker.body as ApiResponse<string>).data!

    const res = await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer e2e-mcp-token')
      .set('X-AI-Worker-Id', workerId)
      .send({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
      .expect(200)
    const names = ((res.body as { result: { tools: { name: string }[] } }).result.tools).map(tool => tool.name)
    expect(names).toEqual(expect.arrayContaining(['query_orders', 'lookup_customers', 'lookup_inquiries', 'search_products', 'lookup_prospects', 'report_result']))
    expect(names).not.toContain('run_script')
  })

  it('MCP 工具桥：tools/call 执行工具回 structuredContent，未知工具回 isError（查询工具执行链路由单测与真机覆盖）', async () => {
    const createdWorker = await request(server)
      .post('/api/ai/workers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'MCP 调用员', ownerUserId: ADMIN_ID, permissionCodes: ['order:order:query'] })
      .expect(200)
    const workerId = (createdWorker.body as ApiResponse<string>).data!

    const ok = await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer e2e-mcp-token')
      .set('X-AI-Worker-Id', workerId)
      .send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'report_result', arguments: { summary: 'MCP 通道结论' } } })
      .expect(200)
    const call = (ok.body as { result: { structuredContent: { reported: boolean }, isError?: boolean } }).result
    expect(call.isError).toBeFalsy()
    expect(call.structuredContent.reported).toBe(true)

    const bad = await request(server)
      .post('/api/ai/mcp')
      .set('Authorization', 'Bearer e2e-mcp-token')
      .set('X-AI-Worker-Id', workerId)
      .send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'lookup_customers', arguments: {} } })
      .expect(200)
    expect(((bad.body as { result: { isError: boolean, content: { text: string }[] } }).result).isError).toBe(true)
  })
})
