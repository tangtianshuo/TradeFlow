/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 新增 Hunter 用量与候选加密快照及客户关联
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ProspectHunter1798400000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`ALTER TABLE growth_prospect
 ADD COLUMN hunter_domain text, ADD COLUMN hunter_snapshot text, ADD COLUMN searched_at timestamptz,
 ADD COLUMN crm_account_id uuid, ADD COLUMN crm_joined_at timestamptz;
 CREATE TABLE growth_prospect_hunter_job (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), creator uuid, updater uuid,
 create_time timestamptz NOT NULL DEFAULT now(), update_time timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 operator_id uuid NOT NULL, site_id uuid NOT NULL, prospect_id uuid NOT NULL, domain text NOT NULL,
 candidate_id uuid, state text NOT NULL, reserved integer NOT NULL, spent integer, message text NOT NULL DEFAULT '');
 CREATE INDEX ix_hunter_prospect ON growth_prospect_hunter_job(prospect_id, create_time);
 CREATE INDEX ix_hunter_budget ON growth_prospect_hunter_job(create_time)`)
  }

  async down(db: QueryRunner) {
    await db.query(`DROP TABLE growth_prospect_hunter_job;
 ALTER TABLE growth_prospect DROP COLUMN hunter_domain, DROP COLUMN hunter_snapshot, DROP COLUMN searched_at,
 DROP COLUMN crm_account_id, DROP COLUMN crm_joined_at`)
  }
}
