import { MigrationInterface, QueryRunner } from 'typeorm'

/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: ai_skills 增加随技能挂载的站内工具清单（阶段二·子阶段 B，MCP 工具桥）
 */
export class AddAiSkillTools1798000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ai_skills
      ADD COLUMN IF NOT EXISTS tools jsonb NOT NULL DEFAULT '[]'::jsonb
    `)
    await queryRunner.query(`
      COMMENT ON COLUMN ai_skills.tools IS '随技能挂载的站内工具名清单（仅声明不提权，白名单见工具目录）'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE ai_skills DROP COLUMN IF EXISTS tools')
  }
}
