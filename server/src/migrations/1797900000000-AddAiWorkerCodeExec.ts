import type { MigrationInterface, QueryRunner } from 'typeorm'

/** ai_workers 增加代码执行能力开关列（阶段二·子阶段 A，默认关闭） */
export class AddAiWorkerCodeExec1797900000000 implements MigrationInterface {
  name = 'AddAiWorkerCodeExec1797900000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_workers" ADD COLUMN IF NOT EXISTS "enable_code_exec" boolean NOT NULL DEFAULT false`,
    )
    await queryRunner.query(
      `COMMENT ON COLUMN "ai_workers"."enable_code_exec" IS '代码执行能力开关：true 时 run_script 工具可见（脚本执行仍须逐次审批）'`,
    )
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ai_workers" DROP COLUMN IF EXISTS "enable_code_exec"`)
  }
}
