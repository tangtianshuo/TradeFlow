/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 技能服务：技能 CRUD、员工装载分配（单员工上限 8 个）、指令注入查询与技能生成器（受控 LLM 起草，人工确认后落库）
 */
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In } from 'typeorm'
import type { Repository } from 'typeorm'

import { businessError } from '../../../common/exceptions/business-error'
import type { PageResult } from '../../../common/interfaces/page-result.interface'
import { AI_SKILL_TOOLS_MAX } from '../ai.constants'
import { AiSkillEntity } from '../entities/ai-skill.entity'
import { AiWorkerSkillEntity } from '../entities/ai-worker-skill.entity'
import { AiWorkerEntity } from '../entities/ai-worker.entity'
import { AiErrorCode } from '../error-codes'
import { AiToolRegistry } from '../executor/ai-tool.registry'
import { DeepseekClient } from '../executor/deepseek.client'

/** 单员工技能装载上限（防 system prompt 膨胀） */
const MAX_SKILLS_PER_WORKER = 8

/** 技能生成器的系统指令（受控产出结构化技能包草稿） */
const GENERATOR_SYSTEM_PROMPT = [
  '你是 AI 员工平台的技能设计器。根据用户描述的能力需求，产出一个「Prompt 型技能包」。',
  '严格输出 JSON：{"name": "小写下划线标识", "title": "中文标题(≤12字)", "description": "一句话描述(≤60字)", "instructions": "技能说明书（Markdown，200-500字，含步骤、数据查证要求、输出结构、禁止编造约束）"}。',
  'instructions 必须要求员工先用只读工具查证事实、标注待确认项、禁止编造数据。',
].join('\n')

export interface SkillDraft {
  name: string
  title: string
  description: string
  instructions: string
}

@Injectable()
export class AiSkillService {
  constructor(
    @InjectRepository(AiSkillEntity)
    private readonly skillRepository: Repository<AiSkillEntity>,
    @InjectRepository(AiWorkerSkillEntity)
    private readonly workerSkillRepository: Repository<AiWorkerSkillEntity>,
    @InjectRepository(AiWorkerEntity)
    private readonly workerRepository: Repository<AiWorkerEntity>,
    private readonly toolRegistry: AiToolRegistry,
    private readonly client: DeepseekClient,
  ) {}

  /** 分页查询技能 */
  async getPage(params: { pageNo: number, pageSize: number, keyword?: string }): Promise<PageResult<AiSkillEntity>> {
    const qb = this.skillRepository
      .createQueryBuilder('skill')
      .orderBy('skill.createTime', 'DESC')
    const keyword = params.keyword?.trim()
    if (keyword)
      qb.andWhere('(skill.title ILIKE :kw OR skill.name ILIKE :kw)', { kw: `%${keyword}%` })
    const [list, total] = await qb
      .skip((params.pageNo - 1) * params.pageSize)
      .take(params.pageSize)
      .getManyAndCount()
    return { list, total }
  }

  /** 技能详情（附装载员工数） */
  async getDetail(id: string): Promise<{ skill: AiSkillEntity, workerCount: number }> {
    const skill = await this.getExistsSkill(id)
    const count = await this.workerSkillRepository.count({ where: { skillId: skill.id } })
    return { skill, workerCount: count }
  }

  /** 随挂工具目录（技能编辑器选项与保存侧白名单的同一出处） */
  getToolCatalog() {
    return this.toolRegistry.catalog()
  }

  /** 创建技能（name 唯一；人工确认后落库） */
  async create(input: { name: string, title: string, description?: string, instructions: string, tools?: string[], source?: string }, operatorId: string): Promise<string> {
    const name = input.name.trim().toLowerCase()
    if (!/^[a-z][a-z0-9_]{1,59}$/.test(name)) {
      throw businessError('技能名必须为小写字母开头的下划线组合（2-60 位）', { code: AiErrorCode.MESSAGE_EMPTY })
    }
    const duplicate = await this.skillRepository.findOne({ where: { name } })
    if (duplicate) {
      throw businessError('技能名已存在', { code: AiErrorCode.MESSAGE_EMPTY })
    }
    const tools = this.normalizeTools(input.tools)
    const skill = await this.skillRepository.save(
      this.skillRepository.create({
        name,
        title: input.title.trim(),
        description: input.description?.trim() ?? '',
        instructions: input.instructions,
        tools,
        version: 1,
        source: input.source ?? 'generated',
        status: true,
        creator: operatorId,
      }),
    )
    return skill.id
  }

  /** 更新技能：已分配时版本递增（生效即时） */
  async update(id: string, input: { title?: string, description?: string, instructions?: string, tools?: string[], status?: boolean }): Promise<void> {
    const skill = await this.getExistsSkill(id)
    if (input.title !== undefined)
      skill.title = input.title.trim()
    if (input.description !== undefined)
      skill.description = input.description.trim()
    const instructionsChanged = input.instructions !== undefined && input.instructions !== skill.instructions
    if (input.instructions !== undefined)
      skill.instructions = input.instructions
    if (input.tools !== undefined)
      skill.tools = this.normalizeTools(input.tools)
    if (input.status !== undefined)
      skill.status = input.status
    if (instructionsChanged) {
      const assigned = await this.workerSkillRepository.count({ where: { skillId: skill.id } })
      if (assigned > 0)
        skill.version += 1
    }
    await this.skillRepository.save(skill)
  }

  /** 软删技能（联动移除装载关系） */
  async remove(id: string): Promise<void> {
    const skill = await this.getExistsSkill(id)
    await this.workerSkillRepository.delete({ skillId: skill.id })
    await this.skillRepository.softRemove(skill)
  }

  /** 全量重设员工的技能装载（上限校验） */
  async assign(workerId: string, skillIds: string[]): Promise<void> {
    if (skillIds.length > MAX_SKILLS_PER_WORKER) {
      throw businessError(`单员工技能上限 ${MAX_SKILLS_PER_WORKER} 个`, { code: AiErrorCode.MESSAGE_EMPTY })
    }
    const worker = await this.workerRepository.findOne({ where: { id: workerId } })
    if (!worker) {
      throw businessError(AiErrorCode.WORKER_NOT_EXISTS.message, { code: AiErrorCode.WORKER_NOT_EXISTS })
    }
    const skills = skillIds.length > 0
      ? await this.skillRepository.find({ where: { id: In(skillIds), status: true } })
      : []
    if (skills.length !== skillIds.length) {
      throw businessError('含不存在或已停用的技能', { code: AiErrorCode.MESSAGE_EMPTY })
    }

    const existing = await this.workerSkillRepository.find({ where: { workerId } })
    const existingMap = new Map(existing.map(row => [row.skillId, row]))
    // 软删旧关系重建（简单可靠；技能分配是低频操作）
    for (const row of existing) {
      await this.workerSkillRepository.softRemove(row)
    }
    for (const skillId of skillIds) {
      await this.workerSkillRepository.save(
        this.workerSkillRepository.create({ workerId, skillId, enabled: true }),
      )
    }
    void existingMap
  }

  /** 员工的启用技能说明书（agent-loop 注入 system prompt 用） */
  async getEnabledInstructions(workerId: string): Promise<string[]> {
    const relations = await this.workerSkillRepository.find({ where: { workerId, enabled: true } })
    if (relations.length === 0)
      return []
    const skills = await this.skillRepository.find({
      where: { id: In(relations.map(row => row.skillId)), status: true },
    })
    return skills.map(skill => `【技能：${skill.title}】\n${skill.instructions}`)
  }

  /** 员工启用技能的随挂工具提示（agent-loop 注入，帮助模型规划工具调用；仅声明不提权） */
  async getEnabledToolHints(workerId: string): Promise<string[]> {
    const relations = await this.workerSkillRepository.find({ where: { workerId, enabled: true } })
    if (relations.length === 0)
      return []
    const skills = await this.skillRepository.find({
      where: { id: In(relations.map(row => row.skillId)), status: true },
    })
    return skills
      .filter(skill => Array.isArray(skill.tools) && skill.tools.length > 0)
      .map(skill => `技能「${skill.title}」预计使用工具：${skill.tools.join('、')}`)
  }

  /** 随挂工具校验：去空白去重、上限钳制、白名单（工具目录）外拒绝（fail-fast 防静默失效） */
  private normalizeTools(tools?: string[]): string[] {
    if (tools === undefined)
      return []
    if (!Array.isArray(tools) || tools.some(item => typeof item !== 'string'))
      throw businessError('随挂工具必须为字符串数组', { code: AiErrorCode.MESSAGE_EMPTY })
    const cleaned = [...new Set(tools.map(item => item.trim()).filter(Boolean))]
    if (cleaned.length > AI_SKILL_TOOLS_MAX)
      throw businessError(`单技能随挂工具上限 ${AI_SKILL_TOOLS_MAX} 个`, { code: AiErrorCode.MESSAGE_EMPTY })
    const catalogNames = new Set(this.toolRegistry.catalog().map(entry => entry.name))
    const unknown = cleaned.filter(name => !catalogNames.has(name))
    if (unknown.length > 0)
      throw businessError(`未知工具：${unknown.join('、')}（以工具目录为准）`, { code: AiErrorCode.MESSAGE_EMPTY })
    return cleaned
  }

  /** 技能生成器：受控 LLM 起草（不落库，草稿经前端预览确认后走 create） */
  async generate(requirement: string): Promise<SkillDraft> {
    const modelConfig = await this.client.resolveModelConfig(null)
    const result = await this.client.chat(modelConfig, [
      { role: 'system', content: GENERATOR_SYSTEM_PROMPT },
      { role: 'user', content: requirement.slice(0, 1000) },
    ], [])

    const raw = result.content?.trim()
    if (!raw)
      throw businessError('生成器返回为空', { code: AiErrorCode.EXECUTOR_MODEL_FAILED })
    try {
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
      const parsed = JSON.parse(cleaned) as Partial<SkillDraft>
      if (!parsed.name || !parsed.title || !parsed.instructions) {
        throw new Error('缺少必填字段')
      }
      return {
        name: String(parsed.name).slice(0, 60),
        title: String(parsed.title).slice(0, 80),
        description: String(parsed.description ?? '').slice(0, 300),
        instructions: String(parsed.instructions),
      }
    }
    catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      throw businessError(`生成器输出不合法：${message}`, { code: AiErrorCode.EXECUTOR_MODEL_FAILED })
    }
  }

  /** 按主键查技能：不存在抛错 */
  private async getExistsSkill(id: string): Promise<AiSkillEntity> {
    const skill = await this.skillRepository.findOne({ where: { id } })
    if (!skill) {
      throw businessError('技能不存在', { code: AiErrorCode.MESSAGE_EMPTY })
    }
    return skill
  }
}
