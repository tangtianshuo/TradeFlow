/*
 * 作者: Void
 * 创建: 2026-12-19
 *
 * 描述: 获客服务的全局加密配置和并发版本
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ProspectSettings1798800000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE growth_prospect_setting (
      name varchar(16) PRIMARY KEY,
      mode varchar(12) NOT NULL,
      encrypted_key text,
      revision integer NOT NULL,
      updated_by uuid NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (name IN ('hunter','tavily','importyeti','replyAi')),
      CHECK (mode IN ('inherit','off') OR (mode='custom' AND name <> 'replyAi') OR (mode='on' AND name='replyAi')),
      CHECK ((mode='custom') = (encrypted_key IS NOT NULL))
    )`)
  }

  async down(db: QueryRunner) {
    await db.query('DROP TABLE growth_prospect_setting')
  }
}
