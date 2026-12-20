import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { Repository } from 'typeorm'

import { AiSkillService } from './ai-skill.service'
import { AiSkillEntity } from '../entities/ai-skill.entity'
import { AiWorkerSkillEntity } from '../entities/ai-worker-skill.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import type { AiToolRegistry } from '../executor/ai-tool.registry'
import type { DeepseekClient } from '../executor/deepseek.client'

const WORKER_ID = '00000000-0000-4000-8000-000000007041'

const CATALOG = [
  { name: 'query_orders', description: '查询订单', permissionCode: 'order:order:query' },
  { name: 'lookup_customers', description: '查询客户', permissionCode: 'crm:account:query' },
]

describe('AiSkillService（随挂工具校验与提示查询）', () => {
  let service: AiSkillService
  let skills: AiSkillEntity[]
  let skillRepo: Repository<AiSkillEntity>
  let workerSkills: AiWorkerSkillEntity[]

  beforeEach(() => {
    skills = []
    workerSkills = []
    skillRepo = {
      findOne: jest.fn(({ where }: { where: { id?: string, name?: string } }) =>
        Promise.resolve(skills.find(skill =>
          (where.id === undefined || skill.id === where.id) && (where.name === undefined || skill.name === where.name)) ?? null)),
      find: jest.fn(({ where }: { where?: { id?: { value?: string[] }, status?: boolean } }) => {
        const ids = (where?.id)?.value
        return Promise.resolve(skills.filter(skill =>
          (!ids || ids.includes(skill.id)) && (where?.status === undefined || skill.status === where.status)))
      }),
      create: jest.fn((input: Partial<AiSkillEntity>) => Object.assign(new AiSkillEntity(), input)),
      save: jest.fn((skill: AiSkillEntity) => {
        if (!skill.id)
          skill.id = `skill-${skills.length + 1}`
        skills.push(skill)
        return Promise.resolve(skill)
      }),
    } as unknown as Repository<AiSkillEntity>
    const workerSkillRepo = {
      insert: (rows: AiWorkerSkillEntity[]) => workerSkills.push(...rows.map(row => Object.assign(row, { id: row.skillId }))),
      softDelete: (ids: string[]) => { workerSkills = workerSkills.filter(row => !ids.includes(row.id)) },
      find: jest.fn(() => Promise.resolve(workerSkills)),
      count: jest.fn(() => Promise.resolve(workerSkills.length)),
    } as unknown as Repository<AiWorkerSkillEntity>
    const workerRepo = { findOne: jest.fn(() => Promise.resolve(new AiWorkerEntity())) } as unknown as Repository<AiWorkerEntity>
    Object.assign(skillRepo, { count: ({ where }: { where: { id: { value: string[] } } }) => where.id.value.length })
    Object.assign(workerRepo, { manager: {
      transaction: (run: (manager: unknown) => unknown) => run({
        getRepository: (type: unknown) => type === AiWorkerEntity ? workerRepo : type === AiSkillEntity ? skillRepo : workerSkillRepo,
      }),
    } })
    const toolRegistry = {
      catalog: () => CATALOG,
    } as unknown as AiToolRegistry

    service = new AiSkillService(
      skillRepo,
      workerSkillRepo,
      workerRepo,
      toolRegistry,
      {} as DeepseekClient,
    )
  })

  it('追加不覆盖，重复不占名额，超过上限不破坏现有关系', async () => {
    await service.assign(WORKER_ID, ['A'])
    await service.assign(WORKER_ID, ['B'], true)
    await service.assign(WORKER_ID, ['B'], true)
    expect(workerSkills.map(row => row.skillId)).toEqual(['A', 'B'])
    await service.assign(WORKER_ID, ['C', 'D', 'E', 'F', 'G', 'H'], true)
    await expect(service.assign(WORKER_ID, ['I'], true)).rejects.toThrow('上限')
    expect(workerSkills).toHaveLength(8)
    await service.assign(WORKER_ID, ['A'])
    expect(workerSkills.map(row => row.skillId)).toEqual(['A'])
  })

  it('创建技能应去重去空白落库随挂工具', async () => {
    const id = await service.create(
      { name: 'follow_up', title: '跟单助手', instructions: '这是一段足够长的技能说明书内容用于通过最短长度校验。', tools: [' query_orders ', 'lookup_customers', 'query_orders'] },
      '00000000-0000-4000-8000-000000000001',
    )
    expect(id).toBe('skill-1')
    const saved = skills[0]
    expect(saved.tools).toEqual(['query_orders', 'lookup_customers'])
  })

  it('未声明随挂工具时落库为空数组', async () => {
    await service.create(
      { name: 'plain', title: '普通技能', instructions: '这是一段足够长的技能说明书内容用于通过最短长度校验。' },
      '00000000-0000-4000-8000-000000000001',
    )
    expect(skills[0].tools).toEqual([])
  })

  it('目录外工具名在保存侧拒绝（fail-fast）', async () => {
    await expect(service.create(
      { name: 'bad_tool', title: '坏工具', instructions: '这是一段足够长的技能说明书内容用于通过最短长度校验。', tools: ['not_exist_tool'] },
      '00000000-0000-4000-8000-000000000001',
    )).rejects.toThrow('未知工具')
  })

  it('超出随挂工具上限时拒绝（上限校验先于白名单）', async () => {
    await expect(service.create(
      { name: 'too_many', title: '超限', instructions: '这是一段足够长的技能说明书内容用于通过最短长度校验。', tools: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'] },
      '00000000-0000-4000-8000-000000000001',
    )).rejects.toThrow('上限')
  })

  it('更新技能可重设随挂工具', async () => {
    const skill = new AiSkillEntity()
    skill.id = 'skill-9'
    skill.name = 'existing'
    skill.title = '已有技能'
    skill.description = ''
    skill.instructions = '旧说明书'
    skill.tools = ['query_orders']
    skill.version = 1
    skill.status = true
    skills.push(skill)
    await service.update('skill-9', { tools: ['lookup_customers'] })
    expect(skill.tools).toEqual(['lookup_customers'])
    expect(skill.version).toBe(1)
  })

  it('员工启用技能的随挂工具提示按技能聚合', async () => {
    const skill = new AiSkillEntity()
    skill.id = 'skill-1'
    skill.name = 'follow_up'
    skill.title = '跟单助手'
    skill.instructions = '说明书'
    skill.tools = ['query_orders', 'lookup_customers']
    skill.status = true
    skills.push(skill)
    workerSkills.push({ workerId: WORKER_ID, skillId: 'skill-1', enabled: true } as AiWorkerSkillEntity)
    const hints = (await service.getEnabledSkills(WORKER_ID)).toolHints
    expect(hints).toEqual(['技能「跟单助手」预计使用工具：query_orders、lookup_customers'])
  })

  it('停用技能或未声明工具时不产生提示', async () => {
    const skill = new AiSkillEntity()
    skill.id = 'skill-2'
    skill.name = 'disabled'
    skill.title = '停用技能'
    skill.instructions = '说明书'
    skill.tools = []
    skill.status = false
    skills.push(skill)
    workerSkills.push({ workerId: WORKER_ID, skillId: 'skill-2', enabled: true } as AiWorkerSkillEntity)
    expect((await service.getEnabledSkills(WORKER_ID)).toolHints).toEqual([])
  })
})
