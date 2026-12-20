import { MigrationInterface, QueryRunner } from 'typeorm'

/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 长程任务编排（阶段二·子阶段 C）：ai_tasks 任务树列 + ai_workers 编排开关
 */
export class AddAiTaskOrchestration1798100000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ai_tasks
      ADD COLUMN IF NOT EXISTS parent_task_id uuid,
      ADD COLUMN IF NOT EXISTS plan_order smallint,
      ADD COLUMN IF NOT EXISTS orchestration boolean NOT NULL DEFAULT false
    `)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ai_tasks_parent ON ai_tasks (parent_task_id)
    `)
    await queryRunner.query(`
      COMMENT ON COLUMN ai_tasks.parent_task_id IS '父任务 id（长程编排子任务归属，null=顶层任务）'
    `)
    await queryRunner.query(`
      COMMENT ON COLUMN ai_tasks.plan_order IS '子任务在父计划中的执行序（串行派发依据）'
    `)
    await queryRunner.query(`
      COMMENT ON COLUMN ai_tasks.orchestration IS '是否启用任务编排（领取后分解为子任务树，全部终态后汇总收尾）'
    `)
    await queryRunner.query(`
      ALTER TABLE ai_workers
      ADD COLUMN IF NOT EXISTS enable_task_orchestration boolean NOT NULL DEFAULT false
    `)
    await queryRunner.query(`
      COMMENT ON COLUMN ai_workers.enable_task_orchestration IS '任务编排开关：开启后派单任务默认走分解→子任务→汇总编排链'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_ai_tasks_parent')
    await queryRunner.query(`
      ALTER TABLE ai_tasks
      DROP COLUMN IF EXISTS parent_task_id,
      DROP COLUMN IF EXISTS plan_order,
      DROP COLUMN IF EXISTS orchestration
    `)
    await queryRunner.query('ALTER TABLE ai_workers DROP COLUMN IF EXISTS enable_task_orchestration')
  }
}
