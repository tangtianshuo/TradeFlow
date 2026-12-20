/*
 * 作者: Void
 * 创建: 2026-12-17
 *
 * 描述: 创建获客任务、企业池及来源证据表
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CreateProspects1798300000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    const base = `id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), creator uuid, create_time timestamptz NOT NULL DEFAULT now(),
 updater uuid, update_time timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz`
    await db.query(`CREATE TABLE growth_prospect_run (${base}, site_id uuid NOT NULL, operator_id uuid NOT NULL,
 source text NOT NULL, input jsonb NOT NULL, product text NOT NULL, state text NOT NULL, error text NOT NULL DEFAULT '',
 reserved integer NOT NULL, spent integer, rows integer NOT NULL DEFAULT 0, found integer NOT NULL DEFAULT 0,
 added integer NOT NULL DEFAULT 0, available integer);
 CREATE INDEX ix_prospect_run_site ON growth_prospect_run(site_id,create_time);
 CREATE INDEX ix_prospect_budget ON growth_prospect_run(source,create_time);
 CREATE TABLE growth_prospect (${base}, site_id uuid NOT NULL, identity text NOT NULL, name text NOT NULL,
 market text NOT NULL, status text NOT NULL DEFAULT 'pending', note text NOT NULL DEFAULT '', last_seen timestamptz NOT NULL);
 CREATE UNIQUE INDEX uk_prospect_identity ON growth_prospect(site_id,identity);
 CREATE INDEX ix_prospect_site ON growth_prospect(site_id,status);
 CREATE TABLE growth_prospect_evidence (${base}, run_id uuid NOT NULL, prospect_id uuid NOT NULL, source text NOT NULL, signal jsonb NOT NULL);
 CREATE INDEX ix_prospect_evidence_run ON growth_prospect_evidence(run_id,prospect_id);
 CREATE INDEX ix_prospect_evidence_company ON growth_prospect_evidence(prospect_id,create_time)`)
  }

  async down(db: QueryRunner) {
    await db.query('DROP TABLE growth_prospect_evidence, growth_prospect, growth_prospect_run')
  }
}
