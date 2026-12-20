/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 员工卡实体：员工身份、主人绑定、模型配置与月度预算（数据模型见 docs/AI员工/AI员工整体方案设计.md §6）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'

@Entity('ai_workers')
// 服务账号唯一：一个用户至多承载一张员工卡
@Index('uk_ai_workers_user', ['userId'], { where: 'deleted_at IS NULL' })
@Index('idx_ai_workers_owner', ['ownerUserId'])
export class AiWorkerEntity extends BaseEntity {
  /** 员工名称（展示名，如 询盘分诊员） */
  @Column({ type: 'varchar', length: 60 })
  name: string

  /** 职责描述（注入 agent system prompt 的人设与边界） */
  @Column({ type: 'varchar', length: 300, default: '' })
  roleDesc: string

  /** 头像存储键（可空） */
  @Column({ type: 'varchar', length: 300, nullable: true })
  avatar: string | null

  /** 主人用户 id（权限上限来源；主人禁用则员工一并停用） */
  @Column({ type: 'uuid' })
  ownerUserId: string

  /** 服务账号用户 id（system_users，is_ai=true，审计归属与阶段二令牌主体） */
  @Column({ type: 'uuid' })
  userId: string

  /** 专属角色 id（system_roles，code=ai_worker:<id>，经 role_permission 绑定授权点） */
  @Column({ type: 'uuid' })
  roleId: string

  /** 模型配置 id（growth_ai_provider；空 = 使用默认启用模型） */
  @Column({ type: 'uuid', nullable: true })
  modelProviderId: string | null

  /** 月度预算（元；空或 0 = 不限），超限熔断 */
  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  monthlyBudget: string | null

  /** 启用状态：false 时不可派单，进行中任务照常收尾 */
  @Column({ type: 'boolean', default: true })
  status: boolean

  /** 代码执行能力开关：true 时 run_script 工具可见（脚本执行仍须逐次审批） */
  @Column({ type: 'boolean', default: false })
  enableCodeExec: boolean

  /** 任务编排开关：开启后派单任务默认走分解 → 子任务 → 汇总编排链（阶段二·子阶段 C） */
  @Column({ type: 'boolean', default: false })
  enableTaskOrchestration: boolean
}
