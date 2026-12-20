/*
 * 作者: Void
 * 创建: 2026-12-16
 *
 * 描述: AI 任务单实体：目标、状态机、触发源与用量统计（状态迁移表见 ai.constants）
 */
import { Column, Entity, Index } from 'typeorm'

import { BaseEntity } from '../../../common/orm/base.entity'
import { AI_TASK_STATUS, AI_TASK_TRIGGER } from '../ai.constants'

@Entity('ai_tasks')
@Index('idx_ai_tasks_worker_status', ['workerId', 'status'])
@Index('idx_ai_tasks_create_time', ['createTime'])
export class AiTaskEntity extends BaseEntity {
  /** 承接员工 id */
  @Column({ type: 'uuid' })
  workerId: string

  /** 任务标题（列表展示） */
  @Column({ type: 'varchar', length: 200 })
  title: string

  /** 任务目标（注入 agent loop 的主指令） */
  @Column({ type: 'text' })
  goal: string

  /** 当前状态（AI_TASK_STATUS） */
  @Column({ type: 'smallint', default: AI_TASK_STATUS.DRAFT })
  status: number

  /** 触发源（AI_TASK_TRIGGER） */
  @Column({ type: 'smallint', default: AI_TASK_TRIGGER.MANUAL })
  triggerType: number

  /** 来源业务标识（如 inquiry:<id> / order:<id>，事件驱动留痕） */
  @Column({ type: 'varchar', length: 160, nullable: true })
  bizRef: string | null

  /** 来源会话 id（会话派单回填；手动派单为空） */
  @Column({ type: 'uuid', nullable: true })
  conversationId: string | null

  /** 产出是否需主人审批采纳（true 时完成执行后进入待审批） */
  @Column({ type: 'boolean', default: false })
  requireApproval: boolean

  /** 结果摘要（task.report 工具产出或最终答复） */
  @Column({ type: 'text', nullable: true })
  resultSummary: string | null

  /** 累计输入 token */
  @Column({ type: 'int', default: 0 })
  tokenInput: number

  /** 累计输出 token */
  @Column({ type: 'int', default: 0 })
  tokenOutput: number

  /** 已执行步数（熔断计数） */
  @Column({ type: 'int', default: 0 })
  stepCount: number

  /** 预估花费（元，按模型返回 usage 估算） */
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true })
  costEstimate: string | null

  /** 终态时间（完成 / 失败 / 取消） */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null

  /** 失败原因（终态为 failed 时记录） */
  @Column({ type: 'text', nullable: true })
  lastError: string | null

  /** 父任务 id（长程编排子任务归属，null = 顶层任务） */
  @Column({ type: 'uuid', nullable: true })
  parentTaskId: string | null

  /** 子任务在父计划中的执行序（串行派发依据） */
  @Column({ type: 'smallint', nullable: true })
  planOrder: number | null

  /** 是否启用任务编排（领取后分解为子任务树，全部终态后汇总收尾） */
  @Column({ type: 'boolean', default: false })
  orchestration: boolean
}
