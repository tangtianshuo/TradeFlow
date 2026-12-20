/*
 * 作者: Void
 * 创建: 2026-12-18
 *
 * 描述: 建立开发信草稿及 CRM 待办会话关联
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class ProspectLetters1798500000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE growth_prospect_letter (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), creator uuid, updater uuid,
 create_time timestamptz NOT NULL DEFAULT now(), update_time timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 operator_id uuid NOT NULL, site_id uuid NOT NULL, prospect_id uuid NOT NULL, candidate_id uuid NOT NULL,
 account_id uuid NOT NULL, contact_id uuid NOT NULL, revision integer NOT NULL, encrypted text NOT NULL,
 follow_days integer NOT NULL DEFAULT 3, message_id uuid);
 CREATE UNIQUE INDEX uk_letter_editor ON growth_prospect_letter(operator_id,prospect_id,candidate_id);
 CREATE INDEX ix_letter_contact ON growth_prospect_letter(site_id,contact_id);
 ALTER TABLE crm_todo ADD COLUMN mail_thread_id uuid`)
  }

  async down(db: QueryRunner) {
    await db.query('ALTER TABLE crm_todo DROP COLUMN mail_thread_id; DROP TABLE growth_prospect_letter')
  }
}
