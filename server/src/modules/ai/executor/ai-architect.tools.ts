/*
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 元级「AI 员工架构师（Grill 面试造人官）」受控工具集：
 *       1) inspect_ai_blueprint_catalog：盘点现网已有员工、已有技能包、可用工具目录及主人可委托授权点
 *       2) upsert_ai_skill_package：独立新增或迭代更新 Prompt 型技能包
 *       3) provision_ai_worker：经主人确认蓝图后，一站式生成配套技能包、创建新 AI 员工服务账号与角色、最小集授权并装载技能
 */
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import type { AiTool, AiToolCatalogEntry, ToolContext } from './ai-tool.registry'
import type { GrowthAiProviderEntity } from '../../growth/entities/growth-ai-provider.entity'
import { GROWTH_ENABLE_STATUS } from '../../growth/growth.constants'
import type { PermissionService } from '../../system/permission.service'
import { AI_SKILL_TOOLS_MAX } from '../ai.constants'
import type { AiSkillEntity } from '../entities/ai-skill.entity'
import type { AiWorkerSkillEntity } from '../entities/ai-worker-skill.entity'
import { AI_PERMISSION_CODES } from '../permissions'
import type { AiWorkerService } from '../worker/worker.service'

const MAX_SKILLS_PER_WORKER = 8
const SKILL_NAME_RE = /^[a-z][a-z0-9_]{1,59}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 默认不向普通业务员工递归转授的元级造人/权限管理高敏点（除非主人在入参中显式指定 allowMetaPermissions=true） */
const META_GUARDED_PERMISSIONS = new Set<string>([
  AI_PERMISSION_CODES.WORKER_SAVE,
  AI_PERMISSION_CODES.WORKER_DELETE,
  AI_PERMISSION_CODES.WORKER_GRANT,
  AI_PERMISSION_CODES.SKILL_MANAGE,
  AI_PERMISSION_CODES.CREDENTIAL_MANAGE,
])

export interface AiArchitectToolDeps {
  workers: AiWorkerService
  skillRepository?: Repository<AiSkillEntity>
  workerSkillRepository?: Repository<AiWorkerSkillEntity>
  providerRepository?: Repository<GrowthAiProviderEntity>
  permissionService?: PermissionService
  getCatalog: () => AiToolCatalogEntry[]
  toolPermissionMap: Record<string, string>
}

export const AI_ARCHITECT_TOOL_PERMISSIONS: Record<string, string> = {
  inspect_ai_blueprint_catalog: AI_PERMISSION_CODES.WORKER_QUERY,
  upsert_ai_skill_package: AI_PERMISSION_CODES.SKILL_MANAGE,
  provision_ai_worker: AI_PERMISSION_CODES.WORKER_SAVE,
}

function asStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function asStrArray(val: unknown): string[] {
  if (!Array.isArray(val))
    return []
  return [...new Set(val.map(item => asStr(item)).filter(Boolean))]
}

function ownerIdOf(ctx: ToolContext): string {
  const uid = ctx.scope?.userId
  if (!uid)
    throw new Error('缺少有效的主人数据范围上下文')
  return uid
}

interface NormalizedSkillSpec {
  name: string
  title: string
  description: string
  instructions: string
  tools: string[]
}

function parseAndValidateSkillSpec(
  raw: Record<string, unknown>,
  catalogNames: Set<string>,
): { spec?: NormalizedSkillSpec, error?: string } {
  const name = asStr(raw.name).toLowerCase()
  const title = asStr(raw.title)
  const description = asStr(raw.description).slice(0, 300)
  const instructions = asStr(raw.instructions)
  const tools = asStrArray(raw.tools)

  if (!SKILL_NAME_RE.test(name)) {
    return { error: `技能标识「${name || '(空)'}」不合法，必须为小写字母开头的英文/数字/下划线组合（2~60 位，如 inquiry_due_diligence）` }
  }
  if (!title) {
    return { error: `技能「${name}」缺少中文标题 title` }
  }
  if (instructions.length < 20) {
    return { error: `技能「${name}」说明书 instructions 过短（至少 20 字，建议包含作业步骤、查证规则与红线约束）` }
  }
  if (tools.length > AI_SKILL_TOOLS_MAX) {
    return { error: `技能「${name}」随挂工具超出上限（最多 ${AI_SKILL_TOOLS_MAX} 个，当前 ${tools.length} 个）` }
  }
  const unknownTools = tools.filter(t => !catalogNames.has(t))
  if (unknownTools.length > 0) {
    return { error: `技能「${name}」引用了不存在的工具：${unknownTools.join('、')}（请以 inspect_ai_blueprint_catalog 返回的 availableTools 为准）` }
  }

  return {
    spec: {
      name,
      title: title.slice(0, 80),
      description,
      instructions,
      tools,
    },
  }
}

async function upsertSkillRecord(
  skillRepo: Repository<AiSkillEntity>,
  workerSkillRepo: Repository<AiWorkerSkillEntity> | undefined,
  spec: NormalizedSkillSpec,
  operatorId: string,
): Promise<{ entity: AiSkillEntity, isNew: boolean }> {
  const existing = await skillRepo.findOne({ where: { name: spec.name } })
  if (existing) {
    const instructionsChanged = existing.instructions !== spec.instructions
    existing.title = spec.title
    existing.description = spec.description
    existing.instructions = spec.instructions
    existing.tools = spec.tools
    existing.status = true
    if (instructionsChanged && workerSkillRepo) {
      const assignedCount = await workerSkillRepo.count({ where: { skillId: existing.id } })
      if (assignedCount > 0)
        existing.version += 1
    }
    const saved = await skillRepo.save(existing)
    return { entity: saved, isNew: false }
  }

  const created = await skillRepo.save(
    skillRepo.create({
      name: spec.name,
      title: spec.title,
      description: spec.description,
      instructions: spec.instructions,
      tools: spec.tools,
      version: 1,
      source: 'generated',
      status: true,
      creator: operatorId,
    }),
  )
  return { entity: created, isNew: true }
}

async function bindSkillsToWorker(
  skillRepo: Repository<AiSkillEntity>,
  workerSkillRepo: Repository<AiWorkerSkillEntity>,
  workerId: string,
  skillIds: string[],
): Promise<void> {
  const uniqueIds = [...new Set(skillIds)]
  if (uniqueIds.length > MAX_SKILLS_PER_WORKER) {
    throw new Error(`单名 AI 员工最多装载 ${MAX_SKILLS_PER_WORKER} 个技能`)
  }
  const existing = await workerSkillRepo.find({ where: { workerId } })
  const removed = existing.filter(row => !uniqueIds.includes(row.skillId)).map(row => row.id)
  if (removed.length > 0)
    await workerSkillRepo.softDelete(removed)

  const disabled = existing.filter(row => !row.enabled && uniqueIds.includes(row.skillId))
  if (disabled.length > 0)
    await workerSkillRepo.update({ id: In(disabled.map(row => row.id)) }, { enabled: true })

  const missing = uniqueIds.filter(id => !existing.some(row => row.skillId === id))
  if (missing.length > 0) {
    const validCount = await skillRepo.count({ where: { id: In(missing), status: true } })
    if (validCount !== missing.length)
      throw new Error('部分待装载技能不存在或已停用')
    await workerSkillRepo.insert(missing.map(skillId => ({ workerId, skillId, enabled: true })))
  }
}

export function buildAiArchitectTools(deps: AiArchitectToolDeps): AiTool[] {
  return [
    // ==================== 1. 盘点平台能力目录与现网员工/技能库 ====================
    {
      spec: {
        name: 'inspect_ai_blueprint_catalog',
        description: '盘点平台当前已有的 AI 员工清单、可复用的技能包库、全部可用业务工具目录（含每个工具所需的权限点）、可用大模型配置以及当前主人可委托授予的权限集合。在通过 Grill 追问设计新 AI 员工或新技能前，必须先调用此工具查清真实能力边界。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '可选：按关键词过滤现有员工或技能' },
          },
        },
      },
      execute: async (args, ctx) => {
        const ownerUserId = ownerIdOf(ctx)
        const kw = asStr(args.keyword).toLowerCase()

        const ownerCodes = deps.permissionService
          ? await deps.permissionService.getUserPermissionCodes(ownerUserId)
          : []
        const ownerSet = new Set(ownerCodes)

        const workersPage = await deps.workers.getPage({ pageNo: 1, pageSize: 50, ...(kw ? { keyword: kw } : {}) })
        const ownedWorkers = workersPage.list.filter(w => w.ownerUserId === ownerUserId)

        const allSkills = deps.skillRepository
          ? await deps.skillRepository.find({ where: { status: true }, order: { createTime: 'DESC' } })
          : []
        const filteredSkills = kw
          ? allSkills.filter(s => s.name.toLowerCase().includes(kw) || s.title.toLowerCase().includes(kw) || s.description.toLowerCase().includes(kw))
          : allSkills

        const rawCatalog = deps.getCatalog()
        const availableTools = rawCatalog.filter(entry => ownerSet.size === 0 || ownerSet.has(entry.permissionCode))

        const providers = deps.providerRepository
          ? await deps.providerRepository.find({
              where: { status: GROWTH_ENABLE_STATUS.ENABLED },
              order: { isDefault: 'DESC', createTime: 'ASC' },
            })
          : []

        const permissionsByModule: Record<string, string[]> = {}
        for (const code of ownerCodes) {
          if (META_GUARDED_PERMISSIONS.has(code))
            continue
          const mod = code.split(':')[0] ?? 'other'
          permissionsByModule[mod] ??= []
          permissionsByModule[mod].push(code)
        }

        return {
          existingWorkers: ownedWorkers.map(w => ({
            id: w.id,
            name: w.name,
            username: w.username,
            roleDesc: w.roleDesc,
            status: w.status,
            enableCodeExec: w.enableCodeExec,
            enableTaskOrchestration: w.enableTaskOrchestration,
          })),
          existingSkills: filteredSkills.map(s => ({
            id: s.id,
            name: s.name,
            title: s.title,
            description: s.description,
            tools: s.tools,
            version: s.version,
          })),
          availableTools,
          specialCapabilities: [
            {
              flag: 'enableCodeExec',
              description: '开启隔离代码沙箱（run_script：支持 bash / node 数据清洗与统计计算；每次执行前脚本全文须经主人人工审批）',
            },
            {
              flag: 'enableTaskOrchestration',
              description: '开启长程子任务树分解（适合跨多阶段复杂长任务自动拆分为 ≤8 个串行子任务并汇总结论；普通高频单任务员工建议保持 false 以加快响应）',
            },
          ],
          availableModelProviders: providers.map(p => ({
            id: p.id,
            name: p.name,
            modelName: p.modelName,
            isDefault: p.isDefault,
          })),
          ownerGrantablePermissions: permissionsByModule,
        }
      },
    },

    // ==================== 2. 独立创建或更新单个 AI 技能包 ====================
    {
      spec: {
        name: 'upsert_ai_skill_package',
        description: '单独创建或更新一个 AI 员工技能包（Prompt 型 SOP 说明书 + 随挂工具白名单）。必须在与主人确认技能内容后传 confirmSave=true 调用。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '技能唯一英文标识（小写字母开头的英文/数字/下划线组合，如 inquiry_triage_sop）' },
            title: { type: 'string', description: '技能中文标题（≤ 20 字）' },
            description: { type: 'string', description: '一句话技能用途说明（≤ 100 字）' },
            instructions: { type: 'string', description: '完整 Markdown 技能说明书（建议 200~600 字，包含标准步骤、查证要求、输出格式、严禁编造与越界红线）' },
            tools: {
              type: 'array',
              items: { type: 'string' },
              description: '该技能预计配合使用的内置工具名数组（最多 8 个，必须在 availableTools 目录内）',
            },
            confirmSave: { type: 'boolean', description: '确认已向主人展示技能方案并获得明确同意（必须为 true）' },
          },
          required: ['name', 'title', 'instructions', 'confirmSave'],
        },
      },
      execute: async (args, ctx) => {
        if (args.confirmSave !== true) {
          return { ok: false, error: '尚未确认保存（请先与主人对齐方案，获得明确确认后再传 confirmSave=true）' }
        }
        if (!deps.skillRepository) {
          return { ok: false, error: '技能仓储未装配' }
        }

        const ownerUserId = ownerIdOf(ctx)
        const catalogNames = new Set(deps.getCatalog().map(entry => entry.name))
        const parsed = parseAndValidateSkillSpec(args, catalogNames)
        if (!parsed.spec) {
          return { ok: false, error: parsed.error ?? '技能参数校验未通过' }
        }

        const { entity, isNew } = await upsertSkillRecord(
          deps.skillRepository,
          deps.workerSkillRepository,
          parsed.spec,
          ownerUserId,
        )

        return {
          ok: true,
          action: isNew ? 'created' : 'updated',
          skill: {
            id: entity.id,
            name: entity.name,
            title: entity.title,
            description: entity.description,
            tools: entity.tools,
            version: entity.version,
          },
        }
      },
    },

    // ==================== 3. 一站式铸造新 AI 员工并自动生成/装载专属技能 ====================
    {
      spec: {
        name: 'provision_ai_worker',
        description: '【造人核心动作】在通过 Grill 面试问清需求并展示《AI 员工与技能铸造蓝图》获得主人明确确认后，一站式创建（或更新同名）AI 员工：自动落库配套新技能包 newSkills、联动建立 is_ai 服务账号与专属角色、自动补齐技能工具所需权限点并装载全部技能。未获主人明确确认前严禁调用！',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: '新 AI 员工名称（如：外贸询盘背调与报价顾问）' },
            roleDesc: { type: 'string', description: '注入给该员工的职责定位、人设风格与工作边界说明（≤ 300 字）' },
            modelProviderId: { type: 'string', description: '可选：绑定的模型配置 UUID（留空则自动使用平台默认启用模型，如 deepseek-flash）' },
            monthlyBudget: { type: 'number', description: '可选：月度预算上限（元；留空表示不限）' },
            enableCodeExec: { type: 'boolean', description: '可选：是否开启隔离代码沙箱能力（默认 false；脚本执行仍需逐次人工审批）' },
            enableTaskOrchestration: { type: 'boolean', description: '可选：是否开启长程任务子任务树编排（默认 false）' },
            permissionCodes: {
              type: 'array',
              items: { type: 'string' },
              description: '授予该员工的权限点数组（系统也会自动补齐所装载技能 tools 对应的必需权限点，并校验不超出主人权限）',
            },
            newSkills: {
              type: 'array',
              description: '为该员工量身生成的专属技能包数组（建议 1~4 个高内聚技能）',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: '技能唯一英文标识（小写下划线，如 inquiry_background_check）' },
                  title: { type: 'string', description: '技能中文标题' },
                  description: { type: 'string', description: '一句话说明' },
                  instructions: { type: 'string', description: '完整 Markdown SOP 技能说明书（含步骤、工具查证要求、输出模板、红线禁令）' },
                  tools: {
                    type: 'array',
                    items: { type: 'string' },
                    description: '随挂工具名列表（≤ 8 个）',
                  },
                },
                required: ['name', 'title', 'instructions'],
              },
            },
            reuseSkillNamesOrIds: {
              type: 'array',
              items: { type: 'string' },
              description: '可选：同时复用的平台既有技能 name 或 UUID 数组',
            },
            allowMetaPermissions: {
              type: 'boolean',
              description: '可选：默认 false 自动剔除造人/删人/凭据管理等元级高敏权限，防止业务员工递归造人；仅当主人明确要求再造一名架构师时传 true',
            },
            updateIfExists: {
              type: 'boolean',
              description: '可选：若已存在同名员工是否直接更新其人设、权限与技能（默认 true 保证幂等可调优）',
            },
            confirmProvision: {
              type: 'boolean',
              description: '确认已完成 Grill 需求对齐并收到主人明确的“确认创建”指令（必须为 true）',
            },
          },
          required: ['name', 'roleDesc', 'confirmProvision'],
        },
      },
      execute: async (args, ctx) => {
        if (args.confirmProvision !== true) {
          return {
            ok: false,
            error: '未确认铸造（confirmProvision 必须为 true；请先完成 Grill 追问并向主人展示蓝图获得确认）',
          }
        }
        if (!deps.skillRepository || !deps.workerSkillRepository) {
          return { ok: false, error: '技能仓储未装配，无法装载员工技能' }
        }

        // 二次核验执行造人操作的架构师自身具备授权与技能管理权限
        const liveArchitect = await deps.workers.executionAccess(ctx.workerId)
        if (!liveArchitect.codes.has(AI_PERMISSION_CODES.WORKER_GRANT) || !liveArchitect.codes.has(AI_PERMISSION_CODES.SKILL_MANAGE)) {
          return {
            ok: false,
            error: '当前架构师员工缺少 ai:worker:grant 或 ai:skill:manage 授权，无法完成新员工赋权与技能装载',
          }
        }

        const ownerUserId = ownerIdOf(ctx)
        const workerName = asStr(args.name).slice(0, 60)
        const roleDesc = asStr(args.roleDesc).slice(0, 300)
        if (!workerName)
          return { ok: false, error: '新员工名称 name 不能为空' }

        const catalogEntries = deps.getCatalog()
        const catalogNames = new Set(catalogEntries.map(entry => entry.name))

        // 1. 校验全部拟新建技能（全量通过后再落库，避免留下半成品）
        const rawNewSkills = Array.isArray(args.newSkills) ? args.newSkills : []
        if (rawNewSkills.length > MAX_SKILLS_PER_WORKER) {
          return { ok: false, error: `单名员工最多装载 ${MAX_SKILLS_PER_WORKER} 个技能` }
        }
        const validatedSpecs: NormalizedSkillSpec[] = []
        for (const item of rawNewSkills) {
          if (!item || typeof item !== 'object' || Array.isArray(item))
            return { ok: false, error: 'newSkills 元素必须为对象' }
          const res = parseAndValidateSkillSpec(item as Record<string, unknown>, catalogNames)
          if (!res.spec)
            return { ok: false, error: res.error ?? '技能规格不合法' }
          validatedSpecs.push(res.spec)
        }

        // 2. 解析拟复用的既有技能
        const reuseKeys = asStrArray(args.reuseSkillNamesOrIds)
        const reusedEntities: AiSkillEntity[] = []
        for (const key of reuseKeys) {
          const hit = UUID_RE.test(key)
            ? await deps.skillRepository.findOne({ where: { id: key, status: true } })
            : await deps.skillRepository.findOne({ where: { name: key.toLowerCase(), status: true } })
          if (!hit)
            return { ok: false, error: `未找到要复用的既有技能：${key}` }
          reusedEntities.push(hit)
        }

        if (validatedSpecs.length + reusedEntities.length > MAX_SKILLS_PER_WORKER) {
          return {
            ok: false,
            error: `新建技能（${validatedSpecs.length}）与复用技能（${reusedEntities.length}）合计超过上限 ${MAX_SKILLS_PER_WORKER} 个`,
          }
        }

        // 3. 校验模型配置（若指定）
        const rawProviderId = asStr(args.modelProviderId)
        let resolvedProviderId: string | null = null
        let resolvedModelName = '默认启用模型'
        if (deps.providerRepository) {
          if (rawProviderId && UUID_RE.test(rawProviderId)) {
            const p = await deps.providerRepository.findOne({
              where: { id: rawProviderId, status: GROWTH_ENABLE_STATUS.ENABLED },
            })
            if (!p)
              return { ok: false, error: `指定的模型配置不存在或未启用：${rawProviderId}` }
            resolvedProviderId = p.id
            resolvedModelName = `${p.name} (${p.modelName})`
          }
          else {
            const def = await deps.providerRepository.findOne({
              where: { isDefault: true, status: GROWTH_ENABLE_STATUS.ENABLED },
            })
            if (def) {
              resolvedProviderId = def.id
              resolvedModelName = `${def.name} (${def.modelName})`
            }
          }
        }

        // 4. 自动合并技能随挂工具所需的权限码 + 过滤在主人真实权限集之内
        const ownerCodes = deps.permissionService
          ? await deps.permissionService.getUserPermissionCodes(ownerUserId)
          : []
        const ownerSet = new Set(ownerCodes)

        const requestedPerms = new Set<string>(asStrArray(args.permissionCodes))
        for (const spec of validatedSpecs) {
          for (const toolName of spec.tools) {
            const reqCode = deps.toolPermissionMap[toolName]
            if (reqCode)
              requestedPerms.add(reqCode)
          }
        }
        for (const existingSkill of reusedEntities) {
          for (const toolName of (existingSkill.tools ?? [])) {
            const reqCode = deps.toolPermissionMap[toolName]
            if (reqCode)
              requestedPerms.add(reqCode)
          }
        }

        const allowMeta = args.allowMetaPermissions === true
        const finalPermissions = [...requestedPerms].filter((code) => {
          if (!allowMeta && META_GUARDED_PERMISSIONS.has(code))
            return false
          return ownerSet.size === 0 || ownerSet.has(code)
        })

        // 5. 落库/更新技能包
        const mountedSkillsSummary: {
          id: string
          name: string
          title: string
          description: string
          tools: string[]
          isNew: boolean
        }[] = []

        for (const spec of validatedSpecs) {
          const { entity, isNew } = await upsertSkillRecord(
            deps.skillRepository,
            deps.workerSkillRepository,
            spec,
            ownerUserId,
          )
          mountedSkillsSummary.push({
            id: entity.id,
            name: entity.name,
            title: entity.title,
            description: entity.description,
            tools: entity.tools,
            isNew,
          })
        }

        for (const reused of reusedEntities) {
          if (!mountedSkillsSummary.some(s => s.id === reused.id)) {
            mountedSkillsSummary.push({
              id: reused.id,
              name: reused.name,
              title: reused.title,
              description: reused.description,
              tools: reused.tools,
              isNew: false,
            })
          }
        }

        // 6. 创建或更新同名员工卡（防止误把当前架构师自己覆盖！）
        const existingPage = await deps.workers.getPage({ pageNo: 1, pageSize: 50, keyword: workerName })
        const sameNameWorker = args.updateIfExists !== false
          ? existingPage.list.find(
              w => w.ownerUserId === ownerUserId
                && w.name.toLowerCase() === workerName.toLowerCase()
                && w.id !== ctx.workerId,
            )
          : undefined

        const monthlyBudget = typeof args.monthlyBudget === 'number' && args.monthlyBudget > 0
          ? Number(args.monthlyBudget.toFixed(2))
          : null
        const enableCodeExec = args.enableCodeExec === true
        const enableTaskOrchestration = args.enableTaskOrchestration === true

        let targetWorkerId: string
        let action: 'created' | 'updated'
        if (sameNameWorker) {
          targetWorkerId = sameNameWorker.id
          action = 'updated'
          await deps.workers.update(targetWorkerId, {
            name: workerName,
            roleDesc,
            modelProviderId: resolvedProviderId,
            monthlyBudget,
            status: true,
            enableCodeExec,
            enableTaskOrchestration,
          })
          await deps.workers.grant(targetWorkerId, { permissionCodes: finalPermissions })
        }
        else {
          action = 'created'
          targetWorkerId = await deps.workers.create({
            name: workerName,
            roleDesc,
            ownerUserId,
            modelProviderId: resolvedProviderId,
            monthlyBudget,
            enableCodeExec,
            enableTaskOrchestration,
            permissionCodes: finalPermissions,
          })
        }

        // 7. 装载全部技能
        await bindSkillsToWorker(
          deps.skillRepository,
          deps.workerSkillRepository,
          targetWorkerId,
          mountedSkillsSummary.map(s => s.id),
        )

        const detail = await deps.workers.getDetail(targetWorkerId)
        return {
          ok: true,
          action,
          worker: {
            id: detail.id,
            name: detail.name,
            username: detail.username,
            roleDesc: detail.roleDesc,
            modelName: resolvedModelName,
            monthlyBudget: detail.monthlyBudget,
            enableCodeExec: detail.enableCodeExec,
            enableTaskOrchestration: detail.enableTaskOrchestration,
            grantedPermissionCount: detail.grantedCodes.length,
            grantedCodes: detail.grantedCodes,
          },
          skills: mountedSkillsSummary,
        }
      },
    },
  ]
}
