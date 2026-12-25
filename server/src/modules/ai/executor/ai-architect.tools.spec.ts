import { describe, expect, it, jest } from '@jest/globals'

import { buildAiArchitectTools } from './ai-architect.tools'
import { extractCardsFromToolResult } from './ai-card-extractor'
import { TOOL_PERMISSION_MAP } from './ai-tool.registry'
import type { ToolContext } from './ai-tool.registry'
import { CRM_PERMISSION_CODES } from '../../crm/permissions'
import { ORDER_PERMISSION_CODES } from '../../order/permissions'
import { DATA_SCOPE_SELF } from '../../system/system.constants'
import type { AiSkillEntity } from '../entities/ai-skill.entity'
import { AI_PERMISSION_CODES } from '../permissions'

const OWNER_ID = '00000000-0000-4000-8000-000000000001'
const ARCHITECT_WORKER_ID = '00000000-0000-4000-8000-000000009001'
const NEW_WORKER_ID = '00000000-0000-4000-8000-000000009002'

function buildTestHarness() {
  const skillStore: AiSkillEntity[] = []
  const workerSkillRows: { id: string, workerId: string, skillId: string, enabled: boolean }[] = []
  let createdWorkerPayload: Record<string, unknown> | null = null

  const ownerPerms = [
    AI_PERMISSION_CODES.WORKER_QUERY,
    AI_PERMISSION_CODES.WORKER_SAVE,
    AI_PERMISSION_CODES.WORKER_GRANT,
    AI_PERMISSION_CODES.SKILL_MANAGE,
    CRM_PERMISSION_CODES.INQUIRY_QUERY,
    CRM_PERMISSION_CODES.ACCOUNT_QUERY,
    ORDER_PERMISSION_CODES.ORDER_QUERY,
  ]

  const workers = {
    executionAccess: jest.fn(() => Promise.resolve({
      worker: { id: ARCHITECT_WORKER_ID, ownerUserId: OWNER_ID },
      codes: new Set([
        AI_PERMISSION_CODES.WORKER_QUERY,
        AI_PERMISSION_CODES.WORKER_SAVE,
        AI_PERMISSION_CODES.WORKER_GRANT,
        AI_PERMISSION_CODES.SKILL_MANAGE,
      ]),
    })),
    getPage: jest.fn(() => Promise.resolve({
      list: [
        {
          id: ARCHITECT_WORKER_ID,
          name: 'AI 员工架构师',
          username: 'ai_architect',
          roleDesc: 'Grill 面试造人官',
          ownerUserId: OWNER_ID,
          status: true,
          enableCodeExec: false,
          enableTaskOrchestration: false,
        },
      ],
      total: 1,
    })),
    create: jest.fn((dto: Record<string, unknown>) => {
      createdWorkerPayload = dto
      return Promise.resolve(NEW_WORKER_ID)
    }),
    update: jest.fn(() => Promise.resolve()),
    grant: jest.fn(() => Promise.resolve()),
    getDetail: jest.fn(() => Promise.resolve({
      id: NEW_WORKER_ID,
      name: typeof createdWorkerPayload?.name === 'string' ? createdWorkerPayload.name : '新员工',
      username: 'ai_inquiry_advisor',
      roleDesc: typeof createdWorkerPayload?.roleDesc === 'string' ? createdWorkerPayload.roleDesc : '',
      ownerUserId: OWNER_ID,
      enableCodeExec: Boolean(createdWorkerPayload?.enableCodeExec),
      enableTaskOrchestration: Boolean(createdWorkerPayload?.enableTaskOrchestration),
      monthlyBudget: (createdWorkerPayload?.monthlyBudget as number | null) ?? null,
      grantedCodes: (createdWorkerPayload?.permissionCodes as string[]) ?? [],
    })),
  }

  const skillRepository = {
    find: jest.fn(() => Promise.resolve([...skillStore])),
    findOne: jest.fn(({ where }: { where: { id?: string, name?: string } }) => {
      const hit = skillStore.find(s => (where.id ? s.id === where.id : s.name === where.name))
      return Promise.resolve(hit ?? null)
    }),
    create: jest.fn((input: Partial<AiSkillEntity>) => ({
      id: `00000000-0000-4000-8000-00000000910${skillStore.length + 1}`,
      ...input,
    } as AiSkillEntity)),
    save: jest.fn((entity: AiSkillEntity) => {
      const idx = skillStore.findIndex(s => s.id === entity.id)
      if (idx >= 0)
        skillStore[idx] = entity
      else
        skillStore.push(entity)
      return Promise.resolve(entity)
    }),
    count: jest.fn(() => Promise.resolve(skillStore.length)),
  }

  const workerSkillRepository = {
    find: jest.fn(({ where }: { where: { workerId: string } }) =>
      Promise.resolve(workerSkillRows.filter(r => r.workerId === where.workerId)),
    ),
    count: jest.fn(() => Promise.resolve(0)),
    softDelete: jest.fn(() => Promise.resolve()),
    update: jest.fn(() => Promise.resolve()),
    insert: jest.fn((rows: { workerId: string, skillId: string, enabled: boolean }[]) => {
      for (const r of rows) {
        workerSkillRows.push({ id: `ws-${workerSkillRows.length + 1}`, ...r })
      }
      return Promise.resolve()
    }),
  }

  const providerRepository = {
    find: jest.fn(() => Promise.resolve([
      { id: '00000000-0000-4000-8000-000000009201', name: 'DeepSeek-V4.1-Flash', modelName: 'deepseek-flash', isDefault: true },
    ])),
    findOne: jest.fn(() => Promise.resolve(
      { id: '00000000-0000-4000-8000-000000009201', name: 'DeepSeek-V4.1-Flash', modelName: 'deepseek-flash', isDefault: true },
    )),
  }

  const tools = buildAiArchitectTools({
    workers: workers as never,
    skillRepository: skillRepository as never,
    workerSkillRepository: workerSkillRepository as never,
    providerRepository: providerRepository as never,
    permissionService: {
      getUserPermissionCodes: () => Promise.resolve(ownerPerms),
    } as never,
    getCatalog: () => [
      { name: 'lookup_inquiries', description: '查询盘', permissionCode: CRM_PERMISSION_CODES.INQUIRY_QUERY },
      { name: 'lookup_customers', description: '查客户', permissionCode: CRM_PERMISSION_CODES.ACCOUNT_QUERY },
      { name: 'query_orders', description: '查订单', permissionCode: ORDER_PERMISSION_CODES.ORDER_QUERY },
    ],
    toolPermissionMap: TOOL_PERMISSION_MAP,
  })

  const ctx: ToolContext = {
    taskId: '',
    workerId: ARCHITECT_WORKER_ID,
    bizRef: null,
    scope: {
      hasValidScope: true,
      userId: OWNER_ID,
      effectiveScope: DATA_SCOPE_SELF,
      isAllScope: true,
      hasExplicitSiteRestriction: false,
      allowedSiteIds: 'ALL',
      teamUserIds: [],
    },
  }

  return { tools, ctx, workers, skillStore, workerSkillRows, getCreatedWorkerPayload: () => createdWorkerPayload }
}

describe('AI 员工架构师（Grill 造人与技能生成工具集）', () => {
  it('inspect_ai_blueprint_catalog 应返回已有员工、可用工具与剔除元级高敏点后的可授予权限集', async () => {
    const { tools, ctx } = buildTestHarness()
    const inspectTool = tools.find(t => t.spec.name === 'inspect_ai_blueprint_catalog')!
    const output = await inspectTool.execute({}, ctx)

    expect((output.existingWorkers as unknown[]).length).toBe(1)
    expect((output.availableTools as { name: string }[]).map(t => t.name)).toEqual([
      'lookup_inquiries',
      'lookup_customers',
      'query_orders',
    ])
    const aiPerms = (output.ownerGrantablePermissions as Record<string, string[]>).ai ?? []
    expect(aiPerms).toContain(AI_PERMISSION_CODES.WORKER_QUERY)
    expect(aiPerms).not.toContain(AI_PERMISSION_CODES.WORKER_SAVE)
  })

  it('provision_ai_worker 未传 confirmProvision=true 时必须硬拦截，确认后自动生成技能、补齐工具权限并产出 worker_created 卡片', async () => {
    const { tools, ctx, workers, skillStore, workerSkillRows, getCreatedWorkerPayload } = buildTestHarness()
    const provisionTool = tools.find(t => t.spec.name === 'provision_ai_worker')!

    const blocked = await provisionTool.execute(
      {
        name: '外贸询盘背调顾问',
        roleDesc: '负责新询盘客户背调与历史订单核查',
        confirmProvision: false,
      },
      ctx,
    )
    expect(blocked).toMatchObject({ ok: false, error: expect.stringContaining('confirmProvision') })
    expect(workers.create).not.toHaveBeenCalled()

    const created = await provisionTool.execute(
      {
        name: '外贸询盘背调顾问',
        roleDesc: '负责新询盘客户背调与历史订单核查，起草双语专业回复草稿',
        // 故意在 permissionCodes 中塞入元级造人权限，且漏传 order:order:query，验证自动剔除高敏权限 + 自动补齐技能工具所需权限
        permissionCodes: [AI_PERMISSION_CODES.WORKER_SAVE, CRM_PERMISSION_CODES.INQUIRY_QUERY],
        newSkills: [
          {
            name: 'inquiry_due_diligence_sop',
            title: '询盘客户背调与报价起草',
            description: '串联询盘、客户档案与历史订单起草精准回复',
            instructions: '1. 先调用 lookup_inquiries 读取询盘详情；2. 调用 lookup_customers 与 query_orders 查清历史交易记录；3. 基于真实查证结果起草中英双语回复草稿，严禁编造价格与交期。',
            tools: ['lookup_inquiries', 'lookup_customers', 'query_orders'],
          },
        ],
        confirmProvision: true,
      },
      ctx,
    )

    expect(created).toMatchObject({
      ok: true,
      action: 'created',
      worker: {
        id: NEW_WORKER_ID,
        name: '外贸询盘背调顾问',
      },
    })
    expect(skillStore).toHaveLength(1)
    expect(skillStore[0]?.name).toBe('inquiry_due_diligence_sop')
    expect(workerSkillRows).toHaveLength(1)

    const payload = getCreatedWorkerPayload()!
    const granted = payload.permissionCodes as string[]
    expect(granted).toEqual(expect.arrayContaining([
      CRM_PERMISSION_CODES.INQUIRY_QUERY,
      CRM_PERMISSION_CODES.ACCOUNT_QUERY,
      ORDER_PERMISSION_CODES.ORDER_QUERY,
    ]))
    expect(granted).not.toContain(AI_PERMISSION_CODES.WORKER_SAVE)

    const cards = extractCardsFromToolResult('provision_ai_worker', created)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({
      kind: 'worker_created',
      action: 'created',
      worker: { id: NEW_WORKER_ID, name: '外贸询盘背调顾问' },
    })
  })
})
